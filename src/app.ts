// Rutas HTTP: parte pública (formulario y copia del cliente) y panel del estudio con sesión.
import type { IncomingMessage, ServerResponse } from 'node:http';
import { baseUrl } from './config.js';
import type { Config } from './config.js';
import type { KeyRing } from './crypto/keys.js';
import type { Alerter } from './ops/alerts.js';
import { noAlerts } from './ops/alerts.js';
import type { Logger } from './ops/log.js';
import { errorInfo, jsonLogger, safePath } from './ops/log.js';
import { consentPdf, createConsent, PdfIntegrityError, PUBLIC_LINK_DAYS, publicLinkExpired, updateAnnex, verifyPdf } from './domain/consents.js';
import { SERVICES, isServiceKey } from './domain/content.js';
import { changePassword, completeReset, requestReset, RESET_SENT, userForReset } from './domain/passwords.js';
import { COPY_LINK_DAYS, COPY_TOKEN_RE, copyLinkExpired, hashCopyToken, sendCopy } from './domain/copy.js';
import { BIRTHDAY_JOB, birthdayEmail, sendBirthday } from './domain/email.js';
import type { Mailer } from './domain/email.js';
import { qrSvg } from './domain/qr.js';
import { unsubscribe, verifyUnsubscribeToken } from './domain/unsubscribe.js';
import type { AccessAction, Client, Studio, StudioUser } from './domain/types.js';
import { authenticate, can, createEmployee, LOGIN_ERROR } from './domain/users.js';
import type { Permission } from './domain/users.js';
import { daysToBirthday, madridDate, norm, str, todayIso } from './domain/util.js';
import { HSTS, HttpError, clientIp, html, json, parseCookies, readForm, redirect, requestUrl, send, sendPdf, serveStatic } from './http/http.js';
import type { FormBody } from './http/http.js';
import { csrfToken, CSRF_FIELD, sameOrigin, validCsrf, withCsrf } from './http/csrf.js';
import { limitKey, RULES } from './http/rate-limit.js';
import type { RateLimiter, Verdict } from './http/rate-limit.js';
import type { DbSessions } from './http/sessions.js';
import type { PdfStorage, Store } from './storage/store.js';
import * as panel from './views/panel.js';
import type { ClientsById, Flash, NavKey, PanelView } from './views/panel.js';
import * as pub from './views/public.js';

export interface AppDeps {
  config: Config;
  store: Store;
  pdfs: PdfStorage;
  /** Claves (DATA_KEYS): aquí solo firman los enlaces de baja (AF-14). */
  keys: KeyRing;
  mailer: Mailer;
  sessions: DbSessions;
  limiter: RateLimiter;
  /** Registro JSON sin datos personales (AF-31). Por defecto, a la salida estándar. */
  log?: Logger;
  /** Avisos al equipo (AF-31): errores 500 y fallos de envío. */
  alerts?: Alerter;
  /** Correos de las cuentas de la demo, para la pista de la pantalla de acceso (solo con DEMO_DATA). */
  demoEmails?: string[];
  /** Recibe las tareas que no hacen esperar al cliente (envío de la copia). Las pruebas las esperan. */
  background?: (task: Promise<unknown>) => void;
}

const TOO_MANY = 'Demasiados intentos. Espera unos minutos y vuelve a probar.';

function csrfFailed(res: ServerResponse): void {
  html(res, pub.notice('Formulario caducado', 'La sesión ha cambiado o el formulario no es válido. Vuelve atrás, recarga la página y repítelo.'), 403);
}

// Mensajes cortos tras una acción (?msg=clave)
const FLASH: Record<string, Flash> = {
  anexo: { type: 'ok', text: 'Anexo guardado y PDF regenerado.' },
  ajustes: { type: 'ok', text: 'Ajustes guardados.' },
  cumple_cfg: { type: 'ok', text: 'Configuración de cumpleaños guardada.' },
  cumple_ok: { type: 'ok', text: 'Felicitación enviada. La tienes en «Correos enviados».' },
  copia_ok: { type: 'ok', text: 'Copia enviada al cliente con un enlace nuevo. Los enlaces anteriores ya no sirven.' },
  contrasena: { type: 'ok', text: 'Contraseña cambiada. Se han cerrado tus sesiones en otros dispositivos.' },
  copia_error: { type: 'bad', text: 'No se ha podido enviar la copia. Revisa el motivo en «Copia al cliente» y vuelve a intentarlo.' },
  usuario: { type: 'ok', text: 'Empleado dado de alta. Ya puede entrar con su correo.' },
  baja: { type: 'ok', text: 'Acceso retirado.' },
  promo_baja: { type: 'ok', text: 'Baja de las promociones registrada. No recibirá más correos comerciales.' },
  alta: { type: 'ok', text: 'Acceso reactivado.' },
};

// Permiso que exige cada sección del panel (las que no aparecen, como el resumen, son para todos).
const SECTION_PERMISSION: Array<[RegExp, Permission]> = [
  [/^\/panel\/consentimientos(\/|$)/, 'consentimientos'],
  [/^\/panel\/clientes\/\w+\/cumpleanos$/, 'correos'],
  [/^\/panel\/clientes(\/|$)/, 'clientes'],
  [/^\/panel\/qr$/, 'qr'],
  [/^\/panel\/cumpleanos(\/|$)/, 'cumpleanos'],
  [/^\/panel\/correos(\/|$)/, 'correos'],
  [/^\/panel\/ajustes$/, 'ajustes'],
  [/^\/panel\/usuarios(\/|$)/, 'usuarios'],
];

export function permissionFor(path: string): Permission | null {
  return SECTION_PERMISSION.find(([re]) => re.test(path))?.[1] ?? null;
}

type Handler = (req: IncomingMessage, res: ServerResponse) => Promise<void>;

/** Páginas públicas que admiten HEAD. Las copias y el panel no: dejan constancia de cada acceso. */
const HEAD_PATHS = /^\/(health|static\/.+|s\/[\w-]+)?$/;

export function createApp(deps: AppDeps): Handler {
  const { config, store, sessions, limiter } = deps;
  const ipOf = (req: IncomingMessage): string => clientIp(req, config.trustProxy);
  const tooMany = (res: ServerResponse, v: Verdict, page: string, asJson = false): void => {
    res.setHeader('Retry-After', String(v.retryAfter));
    return asJson ? json(res, { error: TOO_MANY }, 429) : html(res, page, 429);
  };
  const log = deps.log ?? jsonLogger();
  const alerts = deps.alerts ?? noAlerts;
  const background = deps.background ?? ((task: Promise<unknown>) => { void task; });
  const mailDeps = { store, mailer: deps.mailer, baseUrl: baseUrl(config), keys: deps.keys, alerts };

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = requestUrl(req);
    const p = url.pathname.replace(/\/+$/, '') || '/';
    // HEAD responde como GET pero sin cuerpo (Node lo omite solo): lo usan los vigilantes externos.
    const method = req.method === 'HEAD' && HEAD_PATHS.test(p) ? 'GET' : req.method ?? 'GET';
    let r: RegExpExecArray | null;
    if (config.production) res.setHeader('Strict-Transport-Security', HSTS);

    if (method === 'GET' && p.startsWith('/static/')) return serveStatic(req, res, config.publicDir, p.slice(8));
    if (method === 'GET' && p === '/health') {
      // Para la vigilancia externa (AF-31): 200 si la app y la base responden; 503 si la base no.
      try {
        await store.ping();
        return json(res, { ok: true });
      } catch (err) {
        log({ level: 'error', event: 'health_sin_base', ...errorInfo(err) });
        return json(res, { ok: false, error: 'base de datos' }, 503);
      }
    }

    // Baja de las promociones (AF-14). Va antes de la comprobación de origen: el POST de «un clic» lo manda el
    // programa de correo (RFC 8058) desde sus servidores. No necesita CSRF: el propio token firmado es el permiso.
    if ((method === 'GET' || method === 'POST') && (r = /^\/baja\/([\w.-]+)$/.exec(p))) {
      const ids = verifyUnsubscribeToken(deps.keys, r[1] as string);
      const client = ids ? await store.clientById(ids.studioId, ids.clientId) : null;
      const studio = client ? await store.studioById(client.studioId) : null;
      if (!client || !studio) return html(res, pub.notice('Enlace no válido', 'Este enlace de baja no es correcto. Si quieres dejar de recibir promociones, responde al correo con la palabra BAJA.'), 404);
      if (method === 'GET') return html(res, pub.unsubscribePage(studio, { action: p, done: !client.marketing }));
      const body = await readForm(req);
      const source = body['List-Unsubscribe'] === 'One-Click' ? 'cabecera' : 'enlace';
      await unsubscribe(store, client, source, { ip: ipOf(req) });
      return html(res, pub.unsubscribePage(studio, { action: p, done: true }));
    }

    // Ningún POST desde otra web (CSRF): ni el formulario público ni el panel.
    if (method === 'POST' && !sameOrigin(req)) return html(res, pub.notice('Petición rechazada', 'Este formulario solo se puede enviar desde la propia web.'), 403);

    // --- Público
    if (method === 'GET' && p === '/') return html(res, pub.landing(await store.listStudios(), baseUrl(config), config.demo));

    if (method === 'GET' && (r = /^\/s\/([\w-]+)$/.exec(p))) {
      const studio = await store.studioBySlug(r[1] as string);
      // Solo los estudios activos (con contrato de encargado registrado, AF-32) reciben consentimientos.
      if (studio && studio.status !== 'activo') return html(res, pub.notice('Formulario no disponible', 'Este estudio todavía no recibe consentimientos por aquí. Pregunta en el mostrador.'), 404);
      return studio ? html(res, pub.consentForm(studio)) : html(res, pub.notFound('Estudio no encontrado'), 404);
    }

    if (method === 'POST' && (r = /^\/api\/s\/([\w-]+)\/consents$/.exec(p))) {
      const studio = await store.studioBySlug(r[1] as string);
      if (!studio || studio.status !== 'activo') return json(res, { error: 'Estudio no encontrado' }, 404);
      const v = await limiter.hit(`consent-ip:${ipOf(req)}`, RULES.consentIp);
      if (!v.allowed) return tooMany(res, v, '', true);
      let body;
      try {
        body = await readForm(req);
      } catch (err) {
        const status = err instanceof HttpError ? err.status : 400;
        return json(res, { error: status === 413 ? 'La firma es demasiado grande' : 'Datos no válidos' }, status);
      }
      const result = await createConsent(deps, studio, body, { ip: ipOf(req), userAgent: req.headers['user-agent'] });
      if ('errors' in result) return json(res, { errors: result.errors }, 422);
      // Sin datos personales en el registro: solo identificadores.
      log({ level: 'info', event: 'consentimiento_firmado', consent: result.consent.id, studio: studio.id });
      // Copia al cliente (AF-16) sin hacerle esperar. Un fallo nunca afecta a la firma, que ya está guardada.
      if (result.client.email) {
        const consentId = result.consent.id;
        const task = sendCopy(mailDeps, studio, result.consent, result.client)
          .then((sent) => { if ('mail' in sent && sent.mail.status === 'error') log({ level: 'warn', event: 'copia_no_enviada', consent: consentId, mail: sent.mail.id }); })
          .catch((err: unknown) => log({ level: 'error', event: 'copia_no_enviada', consent: consentId, ...errorInfo(err) }));
        background(task);
      }
      return json(res, { ok: true, redirect: `/s/${studio.slug}/gracias/${result.consent.id}?t=${result.consent.publicToken}` }, 201);
    }

    if (method === 'GET' && (r = /^\/s\/([\w-]+)\/gracias\/(\w+)$/.exec(p))) {
      const studio = await store.studioBySlug(r[1] as string);
      const consent = await store.consentById(r[2] as string);
      if (!studio || !consent || consent.studioId !== studio.id || consent.publicToken !== url.searchParams.get('t')) {
        return html(res, pub.notFound(), 404);
      }
      if (publicLinkExpired(consent)) return html(res, linkExpired(), 410);
      const client = await store.clientById(studio.id, consent.clientId);
      if (!client) return html(res, pub.notFound(), 404);
      return html(res, pub.thanks(studio, consent, client));
    }

    // Enlace de copia del correo (AF-16): el token es la única llave y solo vale para su consentimiento.
    if (method === 'GET' && (r = /^\/copia\/([\w-]+)(\/pdf)?$/.exec(p))) {
      const token = r[1] as string;
      const link = COPY_TOKEN_RE.test(token) ? await store.copyLinkByHash(hashCopyToken(token)) : null;
      const studio = link && await store.studioById(link.studioId);
      const consent = link && await store.consentById(link.consentId);
      if (!link || !studio || !consent || consent.studioId !== studio.id) return html(res, pub.notFound('Enlace no válido'), 404);
      if (copyLinkExpired(link)) return html(res, pub.copyExpired(studio, COPY_LINK_DAYS), 410);
      if (!r[2]) return html(res, pub.copyPage(studio, consent, `/copia/${token}/pdf`, link.expiresAt));
      await store.logAccess({ studioId: studio.id, userId: null, action: 'descarga_cliente', target: consent.id, ip: ipOf(req) });
      return sendPdf(res, await consentPdf(deps, consent), `consentimiento-${consent.id}.pdf`, true);
    }

    if (method === 'GET' && (r = /^\/c\/(\w+)\/pdf$/.exec(p))) {
      const consent = await store.consentById(r[1] as string);
      if (!consent || consent.publicToken !== url.searchParams.get('t')) return html(res, pub.notFound(), 404);
      if (publicLinkExpired(consent)) return html(res, linkExpired(), 410);
      await store.logAccess({ studioId: consent.studioId, userId: null, action: 'descarga_cliente', target: consent.id, ip: ipOf(req) });
      return sendPdf(res, await consentPdf(deps, consent), `consentimiento-${consent.id}.pdf`, false);
    }

    // --- Acceso al panel
    const demoEmails = config.demo ? (deps.demoEmails ?? []) : [];
    if (method === 'GET' && p === '/panel/login') {
      const info = url.searchParams.get('msg') === 'restablecida' ? 'Contraseña guardada. Ya puedes entrar con la nueva.' : undefined;
      return html(res, pub.login({ demoEmails, ...(info ? { info } : {}) }));
    }

    // Recuperación de contraseña (AF-19). La respuesta no dice si la cuenta existe, y el envío va en segundo
    // plano para que tampoco lo delate el tiempo de respuesta.
    if (method === 'GET' && p === '/panel/recuperar') return html(res, pub.forgotPassword());
    if (method === 'POST' && p === '/panel/recuperar') {
      const body = await readForm(req);
      const byIp = await limiter.hit(`reset-ip:${ipOf(req)}`, RULES.resetIp);
      if (!byIp.allowed) return tooMany(res, byIp, pub.forgotPassword({ error: TOO_MANY }));
      const byEmail = await limiter.hit(limitKey('reset-email', str(body.email, 160)), RULES.resetEmail);
      if (byEmail.allowed) {
        background(requestReset(mailDeps, body.email).catch((err: unknown) => log({ level: 'error', event: 'recuperacion_fallida', ...errorInfo(err) })));
      }
      return html(res, pub.forgotPassword({ sent: RESET_SENT }));
    }
    if ((r = /^\/panel\/restablecer\/([\w-]+)$/.exec(p)) && (method === 'GET' || method === 'POST')) {
      const token = r[1] as string;
      if (method === 'GET') {
        const found = await userForReset(deps, token);
        return found ? html(res, pub.resetPassword({ token, name: found.user.name })) : html(res, pub.resetInvalid(), 410);
      }
      const result = await completeReset(deps, token, await readForm(req));
      if ('invalid' in result) return html(res, pub.resetInvalid(), 410);
      if ('errors' in result) {
        const found = await userForReset(deps, token);
        return html(res, pub.resetPassword({ token, name: found?.user.name ?? '', errors: result.errors }), 422);
      }
      await sessions.endAllFor(result.user.id);
      await limiter.reset(limitKey('login-email', result.user.email));
      await store.logAccess({ studioId: result.user.studioId, userId: result.user.id, action: 'restablecer_contrasena', target: result.user.id, ip: ipOf(req) });
      return redirect(res, '/panel/login?msg=restablecida');
    }
    if (method === 'POST' && p === '/panel/login') {
      const body = await readForm(req);
      const email = str(body.email, 160);
      const blocked = (v: Verdict): void => tooMany(res, v, pub.login({ error: TOO_MANY, email, demoEmails }));
      const byIp = await limiter.hit(`login-ip:${ipOf(req)}`, RULES.loginIp);
      if (!byIp.allowed) return blocked(byIp);
      const emailKey = limitKey('login-email', email);
      const byEmail = await limiter.check(emailKey, RULES.loginEmail);
      if (!byEmail.allowed) return blocked(byEmail);
      const user = await authenticate(store, email, typeof body.password === 'string' ? body.password : '');
      if (!user) {
        await limiter.hit(emailKey, RULES.loginEmail);
        return html(res, pub.login({ error: LOGIN_ERROR, email, demoEmails }), 401);
      }
      await limiter.reset(emailKey);
      return redirect(res, '/panel', { 'Set-Cookie': await sessions.start({ studioId: user.studioId, userId: user.id }) });
    }
    if (method === 'POST' && p === '/panel/logout') {
      const sid = parseCookies(req).sid;
      if (!validCsrf(sid, (await readForm(req))[CSRF_FIELD])) return csrfFailed(res);
      return redirect(res, '/panel/login', { 'Set-Cookie': await sessions.end(sid) });
    }

    // --- Panel (requiere sesión)
    if (p === '/panel' || p.startsWith('/panel/')) {
      const sid = parseCookies(req).sid;
      const who = await sessions.userFor(sid);
      const user = who ? await store.userById(who.studioId, who.userId) : null;
      const studio = user?.active ? await store.studioById(user.studioId) : null;
      if (!user || !studio) return redirect(res, '/panel/login');
      const needed = permissionFor(p);
      if (needed && !can(user, needed)) return html(res, pub.notice('Sin permiso', 'Tu cuenta no tiene acceso a esta sección. Pídeselo al dueño del estudio.'), 403);
      // Todos los POST del panel llevan el token CSRF de la sesión.
      let form: FormBody = {};
      if (method === 'POST') {
        form = await readForm(req);
        if (!validCsrf(sid, form[CSRF_FIELD])) return csrfFailed(res);
      }
      return handlePanel(req, res, url, p, studio, user, csrfToken(sid as string), form);
    }

    return html(res, pub.notFound(), 404);
  }

  async function handlePanel(req: IncomingMessage, res: ServerResponse, url: URL, p: string, studio: Studio, user: StudioUser, csrf: string, form: FormBody): Promise<void> {
    const method = req.method ?? 'GET';
    const msg = url.searchParams.get('msg');
    const clients = await store.clientsOf(studio.id);
    const clientsById: ClientsById = Object.fromEntries(clients.map((c) => [c.id, c]));
    const render = (active: NavKey, view: PanelView, flash: Flash | null = (msg && FLASH[msg]) || null): void =>
      html(res, withCsrf(panel.shell(studio, user, active, view, flash), csrf));
    const notFound = (): void => html(res, pub.notFound(), 404);
    const audit = (action: AccessAction, target: string): Promise<void> =>
      store.logAccess({ studioId: studio.id, userId: user.id, action, target, ip: ipOf(req) });
    const ownConsent = async (id: string) => {
      const consent = await store.consentById(id);
      return consent && consent.studioId === studio.id ? consent : null;
    };
    let r: RegExpExecArray | null;

    // Resumen
    if (method === 'GET' && p === '/panel') {
      const all = await store.consentsOf(studio.id);
      const now = new Date();
      const today = todayIso(now);
      const monthKey = today.slice(0, 7);
      const weekAgo = new Date(now.getTime() - 7 * 86400000).toISOString();
      const local = (createdAt: string): string => todayIso(new Date(createdAt));
      const stats = {
        today: all.filter((c) => local(c.createdAt) === today).length,
        week: all.filter((c) => c.createdAt >= weekAgo).length,
        month: all.filter((c) => local(c.createdAt).startsWith(monthKey)).length,
        total: all.length,
        clients: clients.length,
        marketingPct: clients.length ? Math.round((clients.filter((c) => c.marketing).length / clients.length) * 100) : 0,
        pendingAnnex: all.filter((c) => c.service !== 'piercing' && !(c.annex && c.annex.inks.length)).length,
      };
      return render('resumen', panel.dashboard(studio, { stats, recent: all.slice(0, 8), clientsById, upcoming: upcomingBirthdays(clients, 30).slice(0, 6), canBirthdays: can(user, 'cumpleanos') }));
    }

    // Consentimientos
    if (method === 'GET' && p === '/panel/consentimientos') {
      const q = (url.searchParams.get('q') ?? '').trim();
      let list = await store.consentsOf(studio.id);
      if (q) {
        const nq = norm(q);
        list = list.filter((c) => {
          const cl = clientsById[c.clientId];
          return norm([cl?.firstName, cl?.lastName, cl?.dni, cl?.email, cl?.phone, c.zone, c.artist, SERVICES[c.service]?.label].join(' ')).includes(nq);
        });
      }
      return render('consentimientos', panel.consentsList({ consents: list, clientsById, q }));
    }

    if (method === 'GET' && (r = /^\/panel\/consentimientos\/(\w+)$/.exec(p))) {
      const consent = await ownConsent(r[1] as string);
      const client = consent && clientsById[consent.clientId];
      if (!consent || !client) return notFound();
      const verifying = Boolean(url.searchParams.get('verificar'));
      await audit(verifying ? 'verificar_integridad' : 'ver_consentimiento', consent.id);
      const verify = verifying ? { ok: await verifyPdf(deps, consent) } : null;
      const history = can(user, 'usuarios') ? await store.accessLogFor(studio.id, consent.id, 50) : null;
      const copies = await store.mailsOfConsent(studio.id, consent.id);
      return render('consentimientos', panel.consentDetail({ consent, client, verify, history, copies }));
    }

    if (method === 'POST' && (r = /^\/panel\/consentimientos\/(\w+)\/copia$/.exec(p))) {
      const consent = await ownConsent(r[1] as string);
      const client = consent && clientsById[consent.clientId];
      if (!consent || !client) return notFound();
      const sent = await sendCopy(mailDeps, studio, consent, client, { userId: user.id, ip: ipOf(req) });
      if ('error' in sent) {
        const copies = await store.mailsOfConsent(studio.id, consent.id);
        return render('consentimientos', panel.consentDetail({ consent, client, verify: null, copies }), { type: 'bad', text: sent.error });
      }
      return redirect(res, `/panel/consentimientos/${consent.id}?msg=${sent.mail.status === 'error' ? 'copia_error' : 'copia_ok'}`);
    }

    if (method === 'GET' && (r = /^\/panel\/consentimientos\/(\w+)\/pdf$/.exec(p))) {
      const consent = await ownConsent(r[1] as string);
      const cl = consent && clientsById[consent.clientId];
      if (!consent || !cl) return notFound();
      const download = url.searchParams.has('download');
      await audit(download ? 'descargar_pdf' : 'ver_pdf', consent.id);
      const name = `consentimiento-${norm(cl.firstName + '-' + cl.lastName).replace(/\s+/g, '-')}-${todayIso(new Date(consent.createdAt))}.pdf`;
      return sendPdf(res, await consentPdf(deps, consent), name, download);
    }

    if (method === 'POST' && (r = /^\/panel\/consentimientos\/(\w+)\/anexo$/.exec(p))) {
      const consent = await ownConsent(r[1] as string);
      if (!consent) return notFound();
      await updateAnnex(deps, consent, form);
      await audit('editar_anexo', consent.id);
      return redirect(res, `/panel/consentimientos/${consent.id}?msg=anexo`);
    }

    // Clientes
    if (method === 'GET' && p === '/panel/clientes') {
      const q = (url.searchParams.get('q') ?? '').trim();
      const countByClient: Record<string, number> = {};
      for (const c of await store.consentsOf(studio.id)) countByClient[c.clientId] = (countByClient[c.clientId] ?? 0) + 1;
      let list = clients;
      if (q) list = list.filter((c) => norm([c.firstName, c.lastName, c.dni, c.email, c.phone].join(' ')).includes(norm(q)));
      const rows = list.map((client) => ({ client, days: daysToBirthday(client.birthDate) }))
        .sort((a, b) => a.client.lastName.localeCompare(b.client.lastName, 'es'));
      return render('clientes', panel.clientsList({ clients: rows, q, countByClient }));
    }

    if (method === 'GET' && (r = /^\/panel\/clientes\/(\w+)$/.exec(p))) {
      const client = clientsById[r[1] as string];
      if (!client) return notFound();
      await audit('ver_cliente', client.id);
      return render('clientes', await clientDetailView(client));
    }

    // Baja de las promociones desde el panel, p. ej. si el cliente la pide respondiendo BAJA o en persona (AF-14).
    if (method === 'POST' && (r = /^\/panel\/clientes\/(\w+)\/baja-promociones$/.exec(p))) {
      const client = clientsById[r[1] as string];
      if (!client) return notFound();
      await unsubscribe(store, client, 'panel', { userId: user.id, ip: ipOf(req) });
      return redirect(res, `/panel/clientes/${client.id}?msg=promo_baja`);
    }

    if (method === 'POST' && (r = /^\/panel\/clientes\/(\w+)\/cumpleanos$/.exec(p))) {
      const client = clientsById[r[1] as string];
      if (!client) return notFound();
      const result = await sendBirthday(mailDeps, studio, client, { manual: true, userId: user.id, ip: ipOf(req) });
      if ('error' in result) {
        const flash: Flash = { type: 'bad', text: result.error };
        if (url.searchParams.get('volver') === 'cumpleanos') return render('cumpleanos', await birthdaysView(studio, clients), flash);
        return render('clientes', await clientDetailView(client), flash);
      }
      return redirect(res, `/panel/correos/${result.msg.id}?msg=cumple_ok`);
    }

    // QR
    if (method === 'GET' && p === '/panel/qr') {
      const formUrl = `${baseUrl(config)}/s/${studio.slug}`;
      const lanNote = config.publicUrl ? '' : 'El móvil tiene que estar conectado a la misma Wi‑Fi que este ordenador. Si Windows pregunta por el firewall al arrancar, permite el acceso en redes privadas.';
      return render('qr', panel.qrPage(studio, { url: formUrl, svg: qrSvg(formUrl, { size: 260 }), lanNote }));
    }

    // Cumpleaños
    if (method === 'GET' && p === '/panel/cumpleanos') return render('cumpleanos', await birthdaysView(studio, clients));
    if (method === 'POST' && p === '/panel/cumpleanos') {
      const body = form;
      const clamp = (v: unknown, lo: number, hi: number, d: number): number => {
        const n = parseInt(String(v), 10);
        return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
      };
      studio.birthday = {
        enabled: body.enabled === 'on',
        discount: clamp(body.discount, 1, 100, 10),
        validDays: clamp(body.validDays, 1, 730, 365),
        subject: String(body.subject ?? '').slice(0, 150) || studio.birthday.subject,
        body: String(body.body ?? '').slice(0, 2000) || studio.birthday.body,
      };
      await store.saveStudio(studio);
      return redirect(res, '/panel/cumpleanos?msg=cumple_cfg');
    }
    if (method === 'GET' && p === '/panel/cumpleanos/vista-previa') {
      const sample = clients.find((c) => c.marketing) ?? { firstName: 'Laura' };
      return html(res, birthdayEmail(studio, sample, `${baseUrl(config)}/baja/vista-previa`).html);
    }

    // Correos
    if (method === 'GET' && p === '/panel/correos') {
      return render('correos', panel.outbox({ mails: await store.mailsOf(studio.id), clientsById, live: deps.mailer.live }));
    }
    if (method === 'GET' && (r = /^\/panel\/correos\/(\w+)$/.exec(p))) {
      const mail = await store.mailById(studio.id, r[1] as string);
      if (!mail) return notFound();
      await audit('ver_correo', mail.id);
      return render('correos', panel.mailView({ mail, client: mail.clientId ? clientsById[mail.clientId] : undefined }));
    }

    // Ajustes
    if (method === 'GET' && p === '/panel/ajustes') return render('ajustes', panel.settings(studio));
    if (method === 'POST' && p === '/panel/ajustes') {
      const b = form;
      studio.name = str(b.name, 80) || studio.name;
      studio.cif = str(b.cif, 20);
      studio.phone = str(b.phone, 30);
      studio.address = str(b.address, 120);
      studio.city = str(b.city, 60);
      studio.email = str(b.email, 120);
      const color = typeof b.color === 'string' ? b.color : '';
      if (/^#[0-9a-f]{6}$/i.test(color)) studio.color = color;
      const artists = String(b.artists ?? '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean).slice(0, 30);
      if (artists.length) studio.artists = artists;
      const services = (Array.isArray(b.services) ? b.services : []).filter(isServiceKey);
      if (services.length) studio.services = services;
      const logo = typeof b.logo === 'string' ? b.logo : '';
      if (!logo) studio.logo = null;
      else if (/^data:image\/(png|jpe?g);base64,[A-Za-z0-9+/=]+$/.test(logo) && logo.length < 600000) studio.logo = logo;
      await store.saveStudio(studio);
      return redirect(res, '/panel/ajustes?msg=ajustes');
    }

    // Usuarios (solo el dueño)
    // Mi cuenta (AF-19): para todos los roles.
    if (method === 'GET' && p === '/panel/cuenta') return render('cuenta', panel.account({ user }));
    if (method === 'POST' && p === '/panel/cuenta/contrasena') {
      const emailKey = limitKey('login-email', user.email);
      const v = await limiter.check(emailKey, RULES.loginEmail);
      if (!v.allowed) return tooMany(res, v, withCsrf(panel.shell(studio, user, 'cuenta', panel.account({ user }), { type: 'bad', text: TOO_MANY }), csrf));
      const result = changePassword(user, form);
      if ('errors' in result) {
        if (result.wrongCurrent) await limiter.hit(emailKey, RULES.loginEmail);
        return render('cuenta', panel.account({ user, errors: result.errors }), { type: 'bad', text: 'No se ha cambiado la contraseña.' });
      }
      await store.saveUser(result.user);
      await store.usePasswordResets(user.id, new Date());
      // Se cierran todas sus sesiones y se abre una nueva en este dispositivo.
      await sessions.endAllFor(user.id);
      await audit('cambiar_contrasena', user.id);
      return redirect(res, '/panel/cuenta?msg=contrasena', { 'Set-Cookie': await sessions.start({ studioId: user.studioId, userId: user.id }) });
    }

    if (method === 'GET' && p === '/panel/usuarios') return render('usuarios', panel.users({ users: await store.usersOf(studio.id), me: user }));
    if (method === 'POST' && p === '/panel/usuarios') {
      const body = form;
      const result = await createEmployee(store, studio.id, body);
      if ('errors' in result) {
        const values = { name: str(body.name, 80), email: str(body.email, 160) };
        return render('usuarios', panel.users({ users: await store.usersOf(studio.id), me: user, errors: result.errors, values }), { type: 'bad', text: 'Revisa los datos del formulario.' });
      }
      return redirect(res, '/panel/usuarios?msg=usuario');
    }
    if (method === 'POST' && (r = /^\/panel\/usuarios\/(\w+)\/(baja|alta)$/.exec(p))) {
      const target = await store.userById(studio.id, r[1] as string);
      // Solo se gestionan empleados: el dueño no puede darse de baja a sí mismo por error.
      if (!target || target.role !== 'empleado') return notFound();
      target.active = r[2] === 'alta';
      await store.saveUser(target);
      if (!target.active) await sessions.endAllFor(target.id);
      return redirect(res, `/panel/usuarios?msg=${r[2] as string}`);
    }

    return notFound();

    async function clientDetailView(client: Client): Promise<PanelView> {
      const mails = (await store.mailsOf(studio.id)).filter((x) => x.clientId === client.id);
      return panel.clientDetail({ client, consents: await store.consentsOfClient(studio.id, client.id), mails, clientsById, canMail: can(user, 'correos') });
    }
  }

  async function birthdaysView(studio: Studio, clients: Client[]): Promise<PanelView> {
    const year = madridDate().year;
    const sentThisYear = (await store.mailsOf(studio.id)).filter((x) => x.kind === 'cumpleaños' && x.year === year && !x.manual).length;
    // Solo la hora de la última revisión: los recuentos de job_runs suman todos los estudios.
    const lastCheck = (await store.lastJobRun(BIRTHDAY_JOB))?.startedAt ?? null;
    return panel.birthdays(studio, { upcoming: upcomingBirthdays(clients, 60), sentThisYear, lastCheck });
  }

  return async (req, res) => {
    try {
      await handle(req, res);
    } catch (err) {
      // El detalle del error va al registro del servidor (sin datos personales); nunca a la respuesta.
      const status = err instanceof PdfIntegrityError ? 409 : err instanceof HttpError ? err.status : 500;
      const ctx = { method: req.method ?? 'GET', path: safePath((req.url ?? '/').split('?')[0] ?? '/'), status };
      log({ level: status >= 500 || status === 409 ? 'error' : 'warn', event: 'error_peticion', ...ctx, ...errorInfo(err) });
      if (status >= 500 || status === 409) {
        const info = errorInfo(err);
        void alerts.alert(`peticion:${status}`, status === 409 ? 'Un PDF no coincide con su huella' : 'Errores del servidor',
          `${ctx.method} ${ctx.path} → ${status}\n${info.error}: ${info.message}${info.stack ? `\n${info.stack}` : ''}`).catch(() => {});
      }
      if (!res.headersSent && err instanceof PdfIntegrityError) {
        send(res, 409, pub.notice('El PDF no coincide con su huella', 'No se entrega un documento que puede haber sido modificado. Usa «Verificar integridad» en el panel y avisa al responsable técnico.'));
      } else if (!res.headersSent) {
        send(res, status, pub.notFound(status === 500 ? 'Ha ocurrido un error inesperado' : 'Petición no válida'));
      } else {
        res.end();
      }
    }
  };
}

function linkExpired(): string {
  return pub.notice('Este enlace ha caducado', `Por seguridad, el enlace a tu copia del consentimiento vale ${PUBLIC_LINK_DAYS} días. Pide una copia al estudio.`);
}

function upcomingBirthdays(clients: Client[], withinDays: number): Array<{ client: Client; days: number | null }> {
  return clients.map((client) => ({ client, days: daysToBirthday(client.birthDate) }))
    .filter((x) => x.days !== null && x.days <= withinDays)
    .sort((a, b) => (a.days ?? 0) - (b.days ?? 0));
}

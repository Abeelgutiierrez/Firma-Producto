// Rutas públicas: portada, formulario, documentos del cliente, baja de promociones, avisos legales y acceso al panel.
import type { ServerResponse } from 'node:http';
import {
  hasOperator, LEGAL_UPDATED, platformNotice, platformPrivacy, studioNotice as legalNotice, studioPrivacy,
} from '../catalogue/legal.js';
import { createConsent, openDocument, submissionKey } from '../domain/consents.js';
import { clientDocuments, COPY_TOKEN_RE, copyLinkExpired, createLink, downloadName, hashCopyToken, OPEN_MINUTES, openPass, THANKS_MINUTES, validPass } from '../domain/copy.js';
import { completeReset, requestReset, RESET_SENT, userForReset } from '../domain/passwords.js';
import type { Consent, CopyLink, Studio } from '../domain/types.js';
import { reference } from '../domain/record.js';
import { unsubscribe, verifyUnsubscribeToken } from '../domain/unsubscribe.js';
import { authenticate, LOGIN_ERROR } from '../domain/users.js';
import { dayFromParts, str } from '../domain/util.js';
import { CSRF_FIELD, validCsrf } from '../http/csrf.js';
import { html, HttpError, json, parseCookies, readForm, redirect, sendCached, sendPdf, serveStatic } from '../http/http.js';
import { limitKey, RULES } from '../http/rate-limit.js';
import type { Verdict } from '../http/rate-limit.js';
import { dict } from '../i18n/index.js';
import { errorInfo } from '../ops/log.js';
import { themeCss } from '../profile/theme.js';
import { landing as landingPage } from '../views/landing.js';
import * as pub from '../views/public.js';
import type { StudioView } from '../views/public.js';
import { callLang, sendsMail, TOO_MANY, tooMany } from './kit.js';
import type { Call, Kit, Method } from './kit.js';

export type PublicRoute = [method: Method, path: RegExp, handler: (kit: Kit, c: Call) => Promise<void> | void];

const param = (c: Call, i = 0): string => c.params[i] ?? '';
const missing = (kit: Kit, c: Call): void => html(c.res, pub.notFound(kit.profile, callLang(kit, c)), 404);

export function csrfFailed(kit: Kit, res: ServerResponse): void {
  html(res, pub.notice(kit.profile, 'Hay que volver a enviarlo', 'La sesión ha cambiado desde que abriste la página. Vuelve atrás, recárgala y repítelo.', ['/panel', 'Ir al panel']), 403);
}

/** ¿Es la tableta del mostrador? No recuerda el idioma ni enseña datos de nadie. */
const isKiosk = (c: Call): boolean => c.url.searchParams.get('modo') === 'mostrador';

async function withStudio(kit: Kit, c: Call, then: (v: StudioView) => Promise<void> | void, { active = false } = {}): Promise<void> {
  const studio = await kit.store.studioBySlug(param(c));
  const lang = callLang(kit, c, isKiosk(c));
  if (!studio || (!active && studio.status === 'baja')) return html(c.res, pub.notFound(kit.profile, lang), 404);
  const v: StudioView = { profile: kit.profile, studio, lang, mails: sendsMail(kit) };
  // Solo los estudios activos (con contrato de encargado registrado, AF-32) reciben consentimientos.
  if (active && studio.status !== 'activo') {
    const t = dict(lang).notices;
    return html(c.res, pub.studioNotice(v, t.closedTitle, t.closedText), 404);
  }
  return then(v);
}

// ── Portada y ficheros ──────────────────────────────────────────────────────

async function landing(kit: Kit, c: Call): Promise<void> {
  const { profile, store, config } = kit;
  const own = profile.singleStudio ? await store.studioBySlug(profile.singleStudio) : null;
  const demo = config.demo && !own ? (await store.listStudios()).filter((s) => s.status === 'activo') : [];
  html(c.res, landingPage({ profile, lang: callLang(kit, c), studio: own?.status === 'baja' ? null : own, demo, legal: hasOperator(config.operator), url: kit.mail.baseUrl }));
}

async function health(kit: Kit, { res }: Call): Promise<void> {
  // Para la vigilancia externa (AF-31): 200 si la app y la base responden; 503 si la base no.
  try {
    await kit.store.ping();
    json(res, { ok: true });
  } catch (err) {
    kit.log({ level: 'error', event: 'health_sin_base', ...errorInfo(err) });
    json(res, { ok: false, error: 'base de datos' }, 503);
  }
}

async function studioLogo(kit: Kit, c: Call): Promise<void> {
  const logo = (await kit.store.studioBySlug(param(c)))?.logo;
  const m = /^data:(image\/(?:png|jpe?g));base64,(.+)$/.exec(logo ?? '');
  return m?.[1] && m[2] ? sendCached(c.req, c.res, Buffer.from(m[2], 'base64'), m[1]) : missing(kit, c);
}

// ── Avisos legales ──────────────────────────────────────────────────────────

const legal = (what: 'privacy' | 'notice') => (kit: Kit, c: Call): Promise<void> => withStudio(kit, c, (v) => {
  const sections = what === 'privacy' ? studioPrivacy(kit.profile, v.studio, kit.config.operator, v.lang) : legalNotice(v.studio, kit.config.operator, v.lang);
  html(c.res, pub.legalPage(v, { title: dict(v.lang).legal[what], sections, updated: LEGAL_UPDATED }));
});

const platformLegal = (what: 'privacidad' | 'aviso-legal') => (kit: Kit, c: Call): void => {
  const { profile, config: { operator } } = kit;
  if (profile.singleStudio) return redirect(c.res, `/s/${profile.singleStudio}/${what}`);
  if (!hasOperator(operator)) return missing(kit, c);
  const sections = what === 'privacidad' ? platformPrivacy(operator) : platformNotice(operator);
  return html(c.res, pub.platformLegalPage(profile, { title: dict('es').legal[what === 'privacidad' ? 'privacy' : 'notice'], sections, updated: LEGAL_UPDATED }));
};

// ── Formulario ──────────────────────────────────────────────────────────────

async function sign(kit: Kit, c: Call): Promise<void> {
  const { store, log } = kit;
  const studio = await store.studioBySlug(param(c));
  if (!studio || studio.status !== 'activo') return json(c.res, { error: 'Estudio no encontrado' }, 404);
  const v = await kit.limiter.hit(`consent-ip:${c.ip}`, RULES.consentIp);
  if (!v.allowed) return tooMany(c.res, v, JSON.stringify({ error: TOO_MANY }), 'application/json; charset=utf-8');
  let body;
  try {
    body = await readForm(c.req);
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 400;
    return json(c.res, { error: status === 413 ? 'La firma es demasiado grande' : 'Datos no válidos' }, status);
  }
  const result = await createConsent(kit, studio, body, { ip: c.ip, userAgent: c.req.headers['user-agent'], submission: submissionKey(studio.id, body) });
  if ('errors' in result) return json(c.res, { errors: result.errors }, 422);
  const { consent, record, repeated } = result;
  // Sin datos personales en el registro: solo identificadores.
  log({ level: 'info', event: repeated ? 'consentimiento_repetido' : 'consentimiento_firmado', consent: consent.id, studio: studio.id });
  kit.stamps?.kick();
  if (record.evidencias.lugar === 'mostrador') return json(c.res, { ok: true, redirect: `/s/${studio.slug}/gracias?modo=mostrador&lang=${consent.lang}` }, 201);
  const now = new Date();
  const token = await createLink(kit, consent, new Date(now.getTime() + THANKS_MINUTES * 60000), now);
  // Acaba de escribir sus datos en este mismo móvil: no se le vuelve a pedir la fecha para ver su copia.
  c.res.setHeader('Set-Cookie', documentsCookie(kit, token));
  return json(c.res, { ok: true, redirect: `/s/${studio.slug}/gracias/${token}` }, 201);
}

const DOCUMENTS_COOKIE = 'documentos';
const documentsCookie = (kit: Kit, token: string): string =>
  `${DOCUMENTS_COOKIE}=${openPass(kit.keys, token)}; Path=/copia/${token}; HttpOnly; SameSite=Lax; Max-Age=${OPEN_MINUTES * 60}${kit.config.production ? '; Secure' : ''}`;

/** Enlace a los documentos de un consentimiento: el token solo vale para el suyo. */
async function byToken(kit: Kit, token: string): Promise<{ link: CopyLink; studio: Studio; consent: Consent } | null> {
  const link = COPY_TOKEN_RE.test(token) ? await kit.store.copyLinkByHash(hashCopyToken(token)) : null;
  const [studio, consent] = link ? await Promise.all([kit.store.studioById(link.studioId), kit.store.consentById(link.consentId)]) : [null, null];
  return link && studio && consent && consent.studioId === studio.id ? { link, studio, consent } : null;
}

const badLink = (kit: Kit, c: Call): void => {
  const lang = callLang(kit, c);
  const t = dict(lang);
  html(c.res, pub.notice(kit.profile, t.documents.badTitle, t.documents.badText, ['/', t.notices.home], lang), 404);
};

async function thanks(kit: Kit, c: Call): Promise<void> {
  const found = await byToken(kit, param(c, 1));
  if (!found || found.studio.slug !== param(c)) return badLink(kit, c);
  const { link, studio, consent } = found;
  const v: StudioView = { profile: kit.profile, studio, lang: consent.lang, mails: sendsMail(kit) };
  if (copyLinkExpired(link)) {
    const t = dict(consent.lang).notices;
    return html(c.res, pub.studioNotice(v, t.startTitle, t.startText), 410);
  }
  const signed = await kit.store.signedRecord(consent);
  if (!signed) return badLink(kit, c);
  return html(c.res, pub.thanks(v, { name: signed.record.persona.nombre, artist: consent.artist, email: signed.record.persona.correo, url: `/copia/${param(c, 1)}`, signedAt: consent.signedAt, reference: reference(consent.id) }));
}

async function documents(kit: Kit, c: Call): Promise<void> {
  const token = param(c);
  const found = await byToken(kit, token);
  if (!found) return badLink(kit, c);
  const { link, studio, consent } = found;
  const v: StudioView = { profile: kit.profile, studio, lang: consent.lang, mails: sendsMail(kit) };
  const url = `/copia/${token}`;
  if (copyLinkExpired(link)) return html(c.res, pub.documentsExpired(v), 410);
  if (!validPass(kit.keys, token, parseCookies(c.req)[DOCUMENTS_COOKIE])) return c.params[1] ? redirect(c.res, url) : html(c.res, pub.documentsGate(v, { url }));
  const docs = clientDocuments(await kit.pdfs.list(consent.id));
  if (!c.params[1]) return html(c.res, pub.documentsPage(v, { signedAt: consent.signedAt, documents: docs, url, expiresAt: link.expiresAt }));
  const doc = docs.find((d) => d.name === c.params[1]);
  const bytes = doc && await openDocument(kit, consent.id, doc.name);
  if (!doc || !bytes) return badLink(kit, c);
  await kit.store.logAccess({ studioId: studio.id, userId: null, action: 'descarga_cliente', target: consent.id, ip: c.ip });
  // En el historial basta la primera vez: es la prueba de que recibió su copia. Todas quedan en el registro de accesos.
  const known = await kit.store.eventsOf(consent.id);
  if (!known.some((e) => e.kind === 'copia_descargada' && e.data.documento === doc.name)) {
    await kit.store.addEvent(consent, { event: { kind: 'copia_descargada', at: new Date().toISOString(), actor: null, data: { documento: doc.name } } });
  }
  return sendPdf(c.res, bytes, downloadName(doc, consent, studio), true);
}

/** Quien abre el enlace demuestra que es quien firmó: escribe la fecha de nacimiento que puso. */
async function openDocuments(kit: Kit, c: Call): Promise<void> {
  const token = param(c);
  const found = await byToken(kit, token);
  if (!found) return badLink(kit, c);
  const { link, studio, consent } = found;
  const v: StudioView = { profile: kit.profile, studio, lang: consent.lang, mails: sendsMail(kit) };
  const t = dict(v.lang);
  const url = `/copia/${token}`;
  if (copyLinkExpired(link)) return html(c.res, pub.documentsExpired(v), 410);
  const body = await readForm(c.req);
  const date = dayFromParts(body.birthDay, body.birthMonth, body.birthYear);
  if (!date) return html(c.res, pub.documentsGate(v, { url, error: t.errors.birthDate }), 422);
  const key = limitKey('copia', link.tokenHash);
  const tries = await kit.limiter.hit(key, RULES.copyBirth);
  if (!tries.allowed) return tooMany(c.res, tries, pub.documentsGate(v, { url, locked: true }));
  // La de la firma y la de la ficha: el estudio puede haberla corregido después.
  const [client, signed] = await Promise.all([kit.store.clientById(studio.id, consent.clientId), kit.store.signedRecord(consent)]);
  if (date !== client?.birthDate && date !== signed?.record.persona.nacimiento) return html(c.res, pub.documentsGate(v, { url, error: t.documents.openWrong }), 422);
  await kit.limiter.reset(key);
  return redirect(c.res, url, { 'Set-Cookie': documentsCookie(kit, token) });
}

// ── Baja de las promociones (AF-14) ─────────────────────────────────────────

/**
 * Va antes de la comprobación de origen: el POST de «un clic» lo manda el programa de correo (RFC 8058) desde sus
 * servidores. No necesita CSRF: el propio token firmado es el permiso.
 */
async function leaveMarketing(kit: Kit, c: Call): Promise<void> {
  const ids = verifyUnsubscribeToken(kit.keys, param(c));
  const client = ids ? await kit.store.clientById(ids.studioId, ids.clientId) : null;
  const studio = client ? await kit.store.studioById(client.studioId) : null;
  if (!client || !studio) return html(c.res, pub.notice(kit.profile, 'Este enlace de baja no es válido', 'Para dejar de recibir promociones, responde al correo con la palabra BAJA y te daremos de baja.', null), 404);
  const v: StudioView = { profile: kit.profile, studio, lang: client.lang, mails: sendsMail(kit) };
  if (c.req.method !== 'POST') return html(c.res, pub.unsubscribePage(v, { action: c.path, done: !client.marketing }));
  const body = await readForm(c.req);
  await unsubscribe(kit.store, client, body['List-Unsubscribe'] === 'One-Click' ? 'cabecera' : 'enlace', { ip: c.ip });
  return html(c.res, pub.unsubscribePage(v, { action: c.path, done: true }));
}

// ── Acceso al panel ─────────────────────────────────────────────────────────

const loginInfo: Record<string, string> = { restablecida: 'Contraseña guardada. Ya puedes entrar con la nueva.' };

function loginPage(kit: Kit, c: Call): void {
  const info = loginInfo[c.url.searchParams.get('msg') ?? ''];
  html(c.res, pub.login(kit.profile, { demoEmails: kit.demoEmails, ...(info ? { info } : {}) }));
}

async function doLogin(kit: Kit, c: Call): Promise<void> {
  const { limiter, demoEmails } = kit;
  const body = await readForm(c.req);
  const email = str(body.email, 160);
  const blocked = (v: Verdict): void => tooMany(c.res, v, pub.login(kit.profile, { error: TOO_MANY, email, demoEmails }));
  const byIp = await limiter.hit(`login-ip:${c.ip}`, RULES.loginIp);
  if (!byIp.allowed) return blocked(byIp);
  const emailKey = limitKey('login-email', email);
  const byEmail = await limiter.check(emailKey, RULES.loginEmail);
  if (!byEmail.allowed) return blocked(byEmail);
  const user = await authenticate(kit.store, email, typeof body.password === 'string' ? body.password : '');
  if (!user) {
    await limiter.hit(emailKey, RULES.loginEmail);
    return html(c.res, pub.login(kit.profile, { error: LOGIN_ERROR, email, demoEmails }), 401);
  }
  await limiter.reset(emailKey);
  return redirect(c.res, '/panel', { 'Set-Cookie': await kit.sessions.start({ studioId: user.studioId, userId: user.id }) });
}

async function logout(kit: Kit, c: Call): Promise<void> {
  const sid = parseCookies(c.req).sid;
  if (!validCsrf(sid, (await readForm(c.req))[CSRF_FIELD])) return csrfFailed(kit, c.res);
  return redirect(c.res, '/panel/login', { 'Set-Cookie': await kit.sessions.end(sid) });
}

/** Recuperación de contraseña (AF-19). Ni la respuesta ni lo que tarda dicen si la cuenta existe. */
async function askReset(kit: Kit, c: Call): Promise<void> {
  const body = await readForm(c.req);
  const byIp = await kit.limiter.hit(`reset-ip:${c.ip}`, RULES.resetIp);
  if (!byIp.allowed) return tooMany(c.res, byIp, pub.forgotPassword(kit.profile, { error: TOO_MANY }));
  const byEmail = await kit.limiter.hit(limitKey('reset-email', str(body.email, 160)), RULES.resetEmail);
  if (byEmail.allowed) {
    kit.background(requestReset(kit.mail, body.email).catch((err: unknown) => kit.log({ level: 'error', event: 'recuperacion_fallida', ...errorInfo(err) })));
  }
  return html(c.res, pub.forgotPassword(kit.profile, { sent: RESET_SENT }));
}

async function resetPage(kit: Kit, c: Call): Promise<void> {
  const found = await userForReset(kit, param(c));
  return found ? html(c.res, pub.resetPassword(kit.profile, { token: param(c), name: found.user.name })) : html(c.res, pub.resetInvalid(kit.profile), 410);
}

async function doReset(kit: Kit, c: Call): Promise<void> {
  const token = param(c);
  const result = await completeReset(kit, token, await readForm(c.req));
  if ('invalid' in result) return html(c.res, pub.resetInvalid(kit.profile), 410);
  if ('errors' in result) {
    const found = await userForReset(kit, token);
    return html(c.res, pub.resetPassword(kit.profile, { token, name: found?.user.name ?? '', errors: result.errors }), 422);
  }
  await kit.sessions.endAllFor(result.user.id);
  await kit.limiter.reset(limitKey('login-email', result.user.email));
  await kit.store.logAccess({ studioId: result.user.studioId, userId: result.user.id, action: 'restablecer_contrasena', target: result.user.id, ip: c.ip });
  return redirect(c.res, '/panel/login?msg=restablecida');
}

// ── Tabla ───────────────────────────────────────────────────────────────────

/** Las que puede llamar cualquiera desde fuera de la web: van antes de comprobar el origen de los POST. */
export const OPEN_ROUTES: PublicRoute[] = [
  ['GET', /^\/static\/(.+)$/, (kit, c) => serveStatic(c.req, c.res, kit.config.publicDir, param(c))],
  ['GET', /^\/marca\/(.+)$/, (kit, c) => serveStatic(c.req, c.res, kit.brandDir, param(c))],
  ['GET', /^\/tema\.css$/, (kit, c) => sendCached(c.req, c.res, themeCss(kit.profile), 'text/css; charset=utf-8')],
  ['GET', /^\/health$/, health],
  ['GET', /^\/baja\/([\w.-]+)$/, leaveMarketing],
  ['POST', /^\/baja\/([\w.-]+)$/, leaveMarketing],
];

const page = (then: (v: StudioView, c: Call) => string, opts: { active?: boolean } = {}) => (kit: Kit, c: Call): Promise<void> =>
  withStudio(kit, c, (v) => html(c.res, then(v, c)), opts);

export const PUBLIC_ROUTES: PublicRoute[] = [
  ['GET', /^\/$/, landing],
  ['GET', /^\/privacidad$/, platformLegal('privacidad')],
  ['GET', /^\/aviso-legal$/, platformLegal('aviso-legal')],
  ['GET', /^\/s\/([\w-]+)$/, page((v, c) => pub.consentForm({ ...v, kiosk: isKiosk(c) }), { active: true })],
  ['GET', /^\/s\/([\w-]+)\/logo$/, studioLogo],
  ['GET', /^\/s\/([\w-]+)\/privacidad$/, legal('privacy')],
  ['GET', /^\/s\/([\w-]+)\/aviso-legal$/, legal('notice')],
  ['GET', /^\/s\/([\w-]+)\/gracias$/, page((v) => pub.thanksKiosk(v), { active: true })],
  ['GET', /^\/s\/([\w-]+)\/gracias\/([\w-]+)$/, thanks],
  ['POST', /^\/api\/s\/([\w-]+)\/consents$/, sign],
  ['GET', /^\/copia\/([\w-]+)(?:\/([\w.-]+))?$/, documents],
  ['POST', /^\/copia\/([\w-]+)$/, openDocuments],
  ['GET', /^\/panel\/login$/, loginPage],
  ['POST', /^\/panel\/login$/, doLogin],
  ['POST', /^\/panel\/logout$/, logout],
  ['GET', /^\/panel\/recuperar$/, (kit, c) => html(c.res, pub.forgotPassword(kit.profile))],
  ['POST', /^\/panel\/recuperar$/, askReset],
  ['GET', /^\/panel\/restablecer\/([\w-]+)$/, resetPage],
  ['POST', /^\/panel\/restablecer\/([\w-]+)$/, doReset],
];

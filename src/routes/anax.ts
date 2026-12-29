// Área de ANAX (AF-45): da de alta los estudios, les da su acceso y registra su contrato.
// Aquí no se ve nada de los clientes de nadie: solo los datos del propio estudio.
import { baseUrl } from '../config.js';
import { DEMO_ANAX } from '../domain/demo.js';
import { list } from '../domain/consents.js';
import { changePassword } from '../domain/passwords.js';
import { activateStudio, giveAccess, ownerOf, registerStudio } from '../domain/studios.js';
import { textsVersion } from '../domain/texts.js';
import type { AnaxAction, AnaxUser, Studio, StudioUser } from '../domain/types.js';
import { authenticateAnax, LOGIN_ERROR } from '../domain/users.js';
import { norm, parseDay, str, todayIso } from '../domain/util.js';
import { csrfToken, CSRF_FIELD, validCsrf, withCsrf } from '../http/csrf.js';
import type { FormBody } from '../http/http.js';
import { html, parseCookies, readForm, redirect } from '../http/http.js';
import { limitKey, RULES } from '../http/rate-limit.js';
import type { Verdict } from '../http/rate-limit.js';
import { ANAX_COOKIE } from '../http/sessions.js';
import { INCIDENT_DAYS, STAMP_ATTEMPTS, studioProblems, systemPieces, WAITING_DAYS } from '../ops/status.js';
import * as views from '../views/anax.js';
import type { AnaxNav } from '../views/anax.js';
import type { Flash, PanelView } from '../views/panel.js';
import * as pub from '../views/public.js';
import { TOO_MANY, tooMany } from './kit.js';
import type { Call, Kit, Method } from './kit.js';
import { csrfFailed } from './public.js';

interface AnaxCall extends Call {
  user: AnaxUser;
  csrf: string;
  form: FormBody;
}

type Handler = (kit: Kit, c: AnaxCall) => Promise<void> | void;

const FLASH: Record<string, Flash> = {
  contrato: { type: 'ok', text: 'Registrado. El formulario del negocio ya recibe firmas.' },
  contrasena: { type: 'ok', text: 'Contraseña cambiada. Se han cerrado tus sesiones en otros dispositivos.' },
};
const bad = (text: string): Flash => ({ type: 'bad', text });
const REVIEW_FORM = bad('Falta algo por completar.');

function render(kit: Kit, c: AnaxCall, active: AnaxNav, view: PanelView, flash: Flash | null = FLASH[c.url.searchParams.get('msg') ?? ''] ?? null, status = 200): void {
  html(c.res, withCsrf(views.shell(kit.profile, c.user, active, view, flash), c.csrf), status);
}
const missing = (kit: Kit, c: Call): void => html(c.res, pub.notice(kit.profile, 'No está aquí', 'Puede que la dirección esté mal.', ['/anax', 'Ver los negocios']), 404);

async function note(kit: Kit, c: AnaxCall, studio: Studio, action: AnaxAction): Promise<void> {
  await kit.store.logAnax({ studioId: studio.id, userId: c.user.id, action, ip: c.ip });
  kit.log({ level: 'info', event: `anax_${action}`, studio: studio.id, user: c.user.id });
}

// ── Entrar y salir ──────────────────────────────────────────────────────────

async function loginPage(kit: Kit, c: Call, o: { error?: string; email?: string } = {}): Promise<string> {
  const demo = kit.config.demo && (await kit.store.anaxUserByEmail(DEMO_ANAX)) ? [DEMO_ANAX] : [];
  return pub.login(kit.profile, { ...o, demoEmails: demo, anax: true });
}

async function login(kit: Kit, c: Call): Promise<void> {
  const body = await readForm(c.req);
  const email = str(body.email, 160);
  const blocked = async (v: Verdict): Promise<void> => tooMany(c.res, v, await loginPage(kit, c, { error: TOO_MANY, email }));
  const byIp = await kit.limiter.hit(`login-ip:${c.ip}`, RULES.loginIp);
  if (!byIp.allowed) return blocked(byIp);
  const key = limitKey('login-anax', email);
  const byEmail = await kit.limiter.check(key, RULES.loginEmail);
  if (!byEmail.allowed) return blocked(byEmail);
  const user = await authenticateAnax(kit.store, email, typeof body.password === 'string' ? body.password : '');
  if (!user) {
    await kit.limiter.hit(key, RULES.loginEmail);
    return html(c.res, await loginPage(kit, c, { error: LOGIN_ERROR, email }), 401);
  }
  await kit.limiter.reset(key);
  return redirect(c.res, '/anax', { 'Set-Cookie': await kit.sessions.anax.start(user.id) });
}

// ── Negocios ────────────────────────────────────────────────────────────────

/** El resumen: qué funciona, qué falla y cómo va cada negocio. Solo recuentos: nada de los clientes de nadie. */
async function overview(kit: Kit, c: AnaxCall): Promise<void> {
  const { store, config, profile } = kit;
  const now = new Date();
  const [list, usage, weeks, jobs, service, incidents] = await Promise.all([
    store.listStudios(), store.usage(now, { waitingDays: WAITING_DAYS }), store.signedByWeek(now, 12), store.jobHealth(),
    store.serviceHealth({ stampAttempts: STAMP_ATTEMPTS }), store.incidents(new Date(now.getTime() - INCIDENT_DAYS * 86400000)),
  ]);
  const texts = textsVersion(profile);
  const rows = list.flatMap((studio) => {
    const u = usage.get(studio.id);
    return u ? [{ studio, usage: u, problems: studioProblems(studio, u, texts, now) }] : [];
  });
  render(kit, c, 'negocios', views.overviewPage({ rows, weeks, now, pieces: systemPieces({ config, profile, mailLive: kit.mailer.live, jobs, service, incidents }, now) }));
}

/** «Rossé Tattoo Studio» → «rosse-tattoo-studio». */
const slugFrom = (name: string): string => norm(name).replace(/[^a-z0-9]+/g, '-').slice(0, 40).replace(/^-|-$/g, '');

async function create(kit: Kit, c: AnaxCall): Promise<void> {
  const f = c.form;
  const services = list(f.services).map(String);
  const made = services.length ? await registerStudio(kit, {
    name: str(f.name, 80), slug: str(f.slug, 40).toLowerCase() || slugFrom(str(f.name, 80)), ownerName: str(f.ownerName, 80), ownerEmail: str(f.ownerEmail, 160),
    color: str(f.color, 7), services, artists: str(f.artists, 2000).split(/[\n,;]+/), adultsOnly: f.adultsOnly === 'on',
    legalName: str(f.legalName, 120), cif: str(f.cif, 20).toUpperCase(), authorization: str(f.authorization, 60),
    address: str(f.address, 120), city: str(f.city, 60), phone: str(f.phone, 30), email: str(f.email, 120),
  }) : { errors: { services: 'Elige al menos un servicio' } };
  if ('errors' in made) return render(kit, c, 'alta', views.newStudioPage(kit.profile, { errors: made.errors, values: f }), REVIEW_FORM, 422);
  await note(kit, c, made.studio, 'alta');
  return access(kit, c, made.studio, made.owner, made.owner.email);
}

/** Enseña la contraseña provisional en la respuesta y en ningún otro sitio: no se guarda ni se puede volver a ver. */
async function access(kit: Kit, c: AnaxCall, studio: Studio, owner: StudioUser, email: string): Promise<void> {
  const given = await giveAccess(kit.store, owner, email);
  if ('error' in given) return detail(kit, c, studio, { accessError: given.error, values: c.form });
  await kit.sessions.endAllFor(owner.id);
  await kit.limiter.reset(limitKey('login-email', given.user.email));
  await kit.store.logAccess({ studioId: studio.id, userId: null, action: 'restablecer_contrasena', target: owner.id, ip: c.ip });
  await note(kit, c, studio, 'acceso');
  return render(kit, c, 'negocios', views.accessPage({ studio, user: given.user, password: given.password, url: `${baseUrl(kit.config)}/panel` }), null);
}

async function detail(kit: Kit, c: AnaxCall, studio: Studio, o: { errors?: Record<string, string>; accessError?: string; values?: FormBody } = {}): Promise<void> {
  const now = new Date();
  const [owner, log, all] = await Promise.all([ownerOf(kit.store, studio), kit.store.anaxLogOf(studio.id), kit.store.usage(now, { waitingDays: WAITING_DAYS })]);
  const usage = all.get(studio.id);
  if (!usage) return missing(kit, c);
  const texts = textsVersion(kit.profile);
  const failed = Boolean(o.errors ?? o.accessError);
  render(kit, c, 'negocios', views.studioPage(kit.profile, { studio, owner, log, usage, now, problems: studioProblems(studio, usage, texts, now), texts, url: `${baseUrl(kit.config)}/s/${studio.slug}`, today: todayIso(), ...o }),
    failed ? REVIEW_FORM : undefined, failed ? 422 : 200);
}

const withStudio = (then: (kit: Kit, c: AnaxCall, studio: Studio) => Promise<void>, { open = false } = {}): Handler => async (kit, c) => {
  const studio = await kit.store.studioById(c.params[0] ?? '');
  return !studio || (open && studio.status === 'baja') ? missing(kit, c) : then(kit, c, studio);
};

const renew = withStudio(async (kit, c, studio) => {
  const owner = await ownerOf(kit.store, studio);
  return owner ? access(kit, c, studio, owner, str(c.form.ownerEmail, 160)) : missing(kit, c);
}, { open: true });

const activate = withStudio(async (kit, c, studio) => {
  const [version, acceptedBy, date] = [str(c.form.version, 40), str(c.form.acceptedBy, 80), str(c.form.date, 10)];
  const errors: Record<string, string> = {};
  if (!version) errors.version = 'Escribe la versión del contrato';
  if (!acceptedBy) errors.acceptedBy = 'Escribe quién lo ha firmado';
  if (!parseDay(date) || date > todayIso()) errors.date = 'Escribe el día en que se firmó';
  if (c.form.signed !== 'on') errors.signed = 'Sin el contrato firmado no se puede abrir';
  if (c.form.texts !== 'on') errors.texts = 'Sin su aprobación no se puede abrir';
  if (Object.keys(errors).length) return detail(kit, c, studio, { errors, values: c.form });
  await activateStudio(kit.store, studio, { version, acceptedBy, acceptedAt: new Date(`${date}T12:00:00Z`), texts: textsVersion(kit.profile) });
  await note(kit, c, studio, 'contrato');
  return redirect(c.res, `/anax/negocios/${studio.id}?msg=contrato`);
}, { open: true });

// ── Mi cuenta ───────────────────────────────────────────────────────────────

async function savePassword(kit: Kit, c: AnaxCall): Promise<void> {
  const key = limitKey('login-anax', c.user.email);
  const v = await kit.limiter.check(key, RULES.loginEmail);
  if (!v.allowed) return tooMany(c.res, v, withCsrf(views.shell(kit.profile, c.user, 'cuenta', views.accountPage(c.user), bad(TOO_MANY)), c.csrf));
  const result = changePassword(c.user, c.form);
  if ('errors' in result) {
    if (result.wrongCurrent) await kit.limiter.hit(key, RULES.loginEmail);
    return render(kit, c, 'cuenta', views.accountPage(c.user, result.errors), bad('No se ha cambiado la contraseña.'), 422);
  }
  await kit.store.saveAnaxUser(result.user);
  await kit.sessions.anax.endAllFor(c.user.id);
  return redirect(c.res, '/anax/cuenta?msg=contrasena', { 'Set-Cookie': await kit.sessions.anax.start(c.user.id) });
}

// ── Tabla ───────────────────────────────────────────────────────────────────

const ROUTES: Array<[method: Method, path: RegExp, handler: Handler]> = [
  ['GET', /^\/anax$/, overview],
  ['GET', /^\/anax\/negocios\/nuevo$/, (kit, c) => render(kit, c, 'alta', views.newStudioPage(kit.profile))],
  ['POST', /^\/anax\/negocios\/nuevo$/, create],
  ['GET', /^\/anax\/negocios\/(\w+)$/, withStudio((kit, c, studio) => detail(kit, c, studio))],
  ['POST', /^\/anax\/negocios\/(\w+)\/acceso$/, renew],
  ['POST', /^\/anax\/negocios\/(\w+)\/contrato$/, activate],
  ['GET', /^\/anax\/cuenta$/, (kit, c) => render(kit, c, 'cuenta', views.accountPage(c.user))],
  ['POST', /^\/anax\/cuenta$/, savePassword],
];

/** Todo lo de `/anax`. El origen de los POST ya está comprobado. */
export async function handleAnax(kit: Kit, call: Call, method: string): Promise<void> {
  const { req, res, path } = call;
  if (path === '/anax/entrar') return method === 'POST' ? login(kit, call) : html(res, await loginPage(kit, call));
  const sid = parseCookies(req)[ANAX_COOKIE];
  const userId = await kit.sessions.anax.userIdFor(sid);
  const user = userId ? await kit.store.anaxUserById(userId) : null;
  if (!sid || !user?.active) return redirect(res, '/anax/entrar');
  const form = method === 'POST' ? await readForm(req) : {};
  if (method === 'POST' && !validCsrf(sid, form[CSRF_FIELD])) return csrfFailed(kit, res);
  if (path === '/anax/salir' && method === 'POST') return redirect(res, '/anax/entrar', { 'Set-Cookie': await kit.sessions.anax.end(sid) });
  if (user.passwordUntil && path !== '/anax/cuenta') return redirect(res, '/anax/cuenta');
  for (const [m, re, handler] of ROUTES) {
    const found = m === method ? re.exec(path) : null;
    if (found) return handler(kit, { ...call, params: found.slice(1), user, csrf: csrfToken(sid), form });
  }
  return missing(kit, call);
}

// Rutas del panel (con sesión). Cada una declara el permiso que exige: sin él, 403.
import { baseUrl } from '../config.js';
import { isBlocked, isBlockedConsent } from '../domain/blocking.js';
import { printLogo } from '../domain/brand.js';
import { applyChange, isChange } from '../domain/changes.js';
import { clientFiles, correctClient, eraseClient, erasePlan } from '../domain/clients.js';
import { openDocument } from '../domain/consents.js';
import { sendDocuments } from '../domain/copy.js';
import { csv } from '../domain/csv.js';
import { buildDossier } from '../domain/dossier.js';
import { BIRTHDAY_JOB, birthdayEmail, sendBirthday, sendTest } from '../domain/email.js';
import { changePassword } from '../domain/passwords.js';
import { qrSvg } from '../domain/qr.js';
import { reference } from '../domain/record.js';
import type { SignedRecord } from '../domain/record.js';
import { completeReview, postpone, reviewPlan } from '../domain/review.js';
import { studioGaps } from '../domain/studios.js';
import { updateBirthday, updateStudio } from '../domain/settings.js';
import { offeredServices, serviceLabel, workAnswers } from '../domain/texts.js';
import { CONSENT_STATUSES, STATUS_GROUPS } from '../domain/types.js';
import type { AccessAction, Actor, Client, Consent, ConsentStatus, StatusGroup, Studio, StudioUser, WorkSession } from '../domain/types.js';
import { unsubscribe } from '../domain/unsubscribe.js';
import { can, createEmployee } from '../domain/users.js';
import type { Permission } from '../domain/users.js';
import { daysToBirthday, fmtDate, madridDate, norm, parseDay, todayIso } from '../domain/util.js';
import { verifyConsent } from '../domain/verify.js';
import { draftFor, oddRegistration, recordSession, REGISTRATION_NOTICE, WORK_STATUSES } from '../domain/work.js';
import { zip } from '../domain/zip.js';
import type { ZipEntry } from '../domain/zip.js';
import { withCsrf } from '../http/csrf.js';
import type { FormBody } from '../http/http.js';
import { html, redirect, send, sendPdf } from '../http/http.js';
import { limitKey, RULES } from '../http/rate-limit.js';
import { pickLang } from '../i18n/index.js';
import { errorInfo } from '../ops/log.js';
import { buildPaperForm } from '../pdf/paper-pdf.js';
import { searchWords } from '../storage/pg-store.js';
import type { ConsentFilter, RegisterFilter } from '../storage/store.js';
import * as clientViews from '../views/panel-clients.js';
import * as consentViews from '../views/panel-consents.js';
import type { ConsentDetail } from '../views/panel-consents.js';
import * as studioViews from '../views/panel-studio.js';
import * as panel from '../views/panel.js';
import type { Flash, NavKey, PanelView, Upcoming } from '../views/panel.js';
import * as pub from '../views/public.js';
import { sendsMail, TOO_MANY, tooMany } from './kit.js';
import type { Call, Kit, Method } from './kit.js';

export interface PanelCall extends Call {
  studio: Studio;
  user: StudioUser;
  actor: Actor;
  csrf: string;
  form: FormBody;
}

type Handler = (kit: Kit, c: PanelCall) => Promise<void> | void;
export type PanelRoute = [method: Method, path: RegExp, permission: Permission | null, handler: Handler];

// Mensajes cortos tras una acción (?msg=clave)
const FLASH: Record<string, Flash> = {
  comprobado: { type: 'ok', text: 'Comprobado: ya se puede empezar.' },
  comprobado_correo: { type: 'ok', text: 'Comprobado: ya se puede empezar. Le enviamos su copia por correo.' },
  comprobado_sin_correo: { type: 'ok', text: 'Comprobado: ya se puede empezar. No le llega ninguna copia: el correo todavía no está conectado. Si la quiere, imprímela.' },
  aplazado: { type: 'ok', text: 'Aplazado. Cuando vuelva, se puede comprobar otra vez.' },
  sesion: { type: 'ok', text: 'Sesión guardada. Imprime el justificante y dáselo: no ha dado su correo.' },
  sesion_correo: { type: 'ok', text: 'Sesión guardada. Le enviamos el justificante por correo.' },
  sesion_sin_correo: { type: 'ok', text: 'Sesión guardada. Imprime el justificante y dáselo: el correo todavía no está conectado.' },
  sesion_sin_correo_registro: { type: 'ok', text: `Sesión guardada. Imprime el justificante y dáselo: el correo todavía no está conectado. ${REGISTRATION_NOTICE} Si está mal, corrige la sesión.` },
  sesion_registro: { type: 'ok', text: `Sesión guardada. Imprime el justificante y dáselo: no ha dado su correo. ${REGISTRATION_NOTICE} Si está mal, corrige la sesión.` },
  sesion_correo_registro: { type: 'ok', text: `Sesión guardada. Le enviamos el justificante por correo. ${REGISTRATION_NOTICE} Si está mal, corrige la sesión.` },
  anotado: { type: 'ok', text: 'Guardado en el historial.' },
  conflicto: { type: 'bad', text: 'No se ha guardado: alguien ha cambiado este consentimiento mientras lo tenías abierto. Revísalo y repite.' },
  copia_ok: { type: 'ok', text: 'Enviado con un enlace nuevo. Los enlaces anteriores ya no sirven.' },
  copia_simulada: { type: 'bad', text: 'No ha salido ningún correo: todavía no está conectado, o esa dirección es de ejemplo. Dale los documentos en papel.' },
  copia_error: { type: 'bad', text: 'El correo no ha salido. Revisa la dirección en su ficha y vuelve a intentarlo.' },
  cliente: { type: 'ok', text: 'Datos corregidos. Lo que ya estaba firmado no cambia.' },
  bloqueado: { type: 'ok', text: 'Datos bloqueados. Ya no salen en las listas.' },
  suprimido: { type: 'ok', text: 'Datos borrados.' },
  promo_baja: { type: 'ok', text: 'No recibirá más promociones.' },
  ajustes: { type: 'ok', text: 'Ajustes guardados.' },
  cumple_cfg: { type: 'ok', text: 'Felicitación guardada.' },
  cumple_ok: { type: 'ok', text: 'Felicitación enviada.' },
  prueba_ok: { type: 'ok', text: 'Enviado. Mira que esté en tu bandeja de entrada y no en «spam».' },
  prueba_simulada: { type: 'bad', text: 'No ha salido: tu cuenta tiene una dirección de ejemplo o falta conectar el correo.' },
  prueba_error: { type: 'bad', text: 'No ha salido. Abajo tienes el motivo.' },
  prueba_muchas: { type: 'bad', text: 'Ya has mandado varias pruebas. Espera una hora.' },
  contrasena: { type: 'ok', text: 'Contraseña cambiada. Se han cerrado tus sesiones en otros dispositivos.' },
  usuario: { type: 'ok', text: 'Ya puede entrar con su correo y esa contraseña.' },
  baja: { type: 'ok', text: 'Acceso retirado.' },
  alta: { type: 'ok', text: 'Acceso devuelto.' },
};

const bad = (text: string): Flash => ({ type: 'bad', text });
const REVIEW_FORM = bad('Falta algo por completar.');

function render(kit: Kit, c: PanelCall, active: NavKey, view: PanelView, flash: Flash | null = FLASH[c.url.searchParams.get('msg') ?? ''] ?? null, status = 200): void {
  html(c.res, withCsrf(panel.shell({ profile: kit.profile, studio: c.studio, user: c.user, mails: sendsMail(kit) }, active, view, flash), c.csrf), status);
}
const context = (kit: Kit, c: PanelCall): panel.PanelContext => ({ profile: kit.profile, studio: c.studio, user: c.user, mails: sendsMail(kit) });
const missing = (kit: Kit, c: PanelCall): void => html(c.res, pub.notice(kit.profile, 'No está aquí', 'Puede que se haya borrado o que la dirección esté mal.', ['/panel', 'Ir al panel']), 404);
const audit = (kit: Kit, c: PanelCall, action: AccessAction, target: string): Promise<void> =>
  kit.store.logAccess({ studioId: c.studio.id, userId: c.user.id, action, target, ip: c.ip });
const query = (c: PanelCall, key: string): string => (c.url.searchParams.get(key) ?? '').trim().slice(0, 120);
const pageOf = (c: PanelCall): number => Number(c.url.searchParams.get('pagina')) || 1;
const consentUrl = (consent: Consent): string => `/panel/consentimientos/${consent.id}`;
/** Nombre de persona para un fichero que se descarga. */
const fileName = (name: string): string => norm(name).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'sin-nombre';

function sendZip(c: PanelCall, name: string, files: ZipEntry[]): void {
  send(c.res, 200, zip(files, new Date()), 'application/zip', { 'Content-Disposition': `attachment; filename="${name}"` });
}

// ── Hoy ─────────────────────────────────────────────────────────────────────

function upcoming(clients: Client[], withinDays: number): Upcoming[] {
  return clients.flatMap((client) => {
    const days = daysToBirthday(client.birthDate);
    return days !== null && days <= withinDays ? [{ client, days }] : [];
  }).sort((a, b) => a.days - b.days);
}

async function today(kit: Kit, c: PanelCall): Promise<void> {
  const { store, profile } = kit;
  const birthdays = profile.options.marketing && can(c.user, 'cumpleanos');
  const [stats, toReview, toWork, latest, people, clients] = await Promise.all([
    store.consentStats(c.studio.id),
    store.searchConsents(c.studio.id, { statuses: STATUS_GROUPS.esperando, size: 12 }),
    store.searchConsents(c.studio.id, { statuses: STATUS_GROUPS.trabajo, size: 12 }),
    store.searchConsents(c.studio.id, { size: 6 }),
    store.searchClients(c.studio.id, { size: 1 }),
    birthdays ? store.marketingClients(c.studio.id) : [],
  ]);
  render(kit, c, 'hoy', panel.today(context(kit, c), {
    stats, toReview, toWork, latest: latest.rows, clients: people.total, birthdays: upcoming(clients, 7), gaps: can(c.user, 'ajustes') ? studioGaps(c.studio) : [],
  }));
}

// ── Consentimientos ─────────────────────────────────────────────────────────

async function consents(kit: Kit, c: PanelCall): Promise<void> {
  const q = query(c, 'q');
  const status = [...CONSENT_STATUSES, ...(Object.keys(STATUS_GROUPS) as StatusGroup[])].find((s) => s === query(c, 'estado')) ?? '';
  const statuses: readonly ConsentStatus[] | null = !status ? null : status in STATUS_GROUPS ? STATUS_GROUPS[status as StatusGroup] : [status as ConsentStatus];
  // El nombre del servicio está en el perfil, no en la base: se busca aquí.
  const services = searchWords(q).map((word) => ({ word, keys: kit.profile.services.filter((s) => norm(serviceLabel(kit.profile, s.key)).includes(word)).map((s) => s.key) }));
  const filter: ConsentFilter = { q, services, page: pageOf(c), ...(statuses ? { statuses } : {}) };
  render(kit, c, 'consentimientos', consentViews.consentsList(context(kit, c), { page: await kit.store.searchConsents(c.studio.id, filter), q, status }));
}

interface OwnConsent {
  consent: Consent;
  client: Client;
}

/** El consentimiento de la ruta, si es de este estudio. Los bloqueados, solo para quien gestiona los datos. */
async function ownConsent(kit: Kit, c: PanelCall): Promise<OwnConsent | null> {
  const consent = await kit.store.consentById(c.params[0] ?? '');
  if (!consent || consent.studioId !== c.studio.id) return null;
  const client = await kit.store.clientById(c.studio.id, consent.clientId);
  if (!client || (isBlockedConsent(consent, client) && !can(c.user, 'datos'))) return null;
  return { consent, client };
}

const withConsent = (then: (kit: Kit, c: PanelCall, own: OwnConsent) => Promise<void> | void): Handler => async (kit, c) => {
  const own = await ownConsent(kit, c);
  return own ? then(kit, c, own) : missing(kit, c);
};

/** Uno bloqueado se puede consultar, pero no cambiar ni usar. */
const withOpenConsent = (then: Parameters<typeof withConsent>[0]): Handler => withConsent((kit, c, own) =>
  (isBlockedConsent(own.consent, own.client) ? redirect(c.res, consentUrl(own.consent)) : then(kit, c, own)));

/** Lo firmado. Si no se puede leer, no se puede trabajar con ese consentimiento: manda a su ficha, que lo explica. */
const withRecord = (then: (kit: Kit, c: PanelCall, own: OwnConsent & { record: SignedRecord }) => Promise<void> | void): Handler => withOpenConsent(async (kit, c, own) => {
  const signed = await kit.store.signedRecord(own.consent).catch(() => null);
  return signed ? then(kit, c, { ...own, record: signed.record }) : redirect(c.res, consentUrl(own.consent));
});

async function detail(kit: Kit, c: PanelCall, { consent, client }: OwnConsent, over: Partial<ConsentDetail> = {}, flash?: Flash | null, status = 200): Promise<void> {
  const { store, pdfs } = kit;
  const verifying = c.url.searchParams.has('verificar');
  await audit(kit, c, verifying ? 'verificar_integridad' : 'ver_consentimiento', consent.id);
  const [signed, events, sessions, documents, mails, stamp, verify, access] = await Promise.all([
    store.signedRecord(consent).catch(() => null), store.eventsOf(consent.id).catch(() => []), store.sessionsOf(consent.id), pdfs.list(consent.id),
    store.mailsOfConsent(c.studio.id, consent.id), store.stampOf(consent.id), verifying ? verifyConsent(kit, consent) : null,
    can(c.user, 'usuarios') ? store.accessLogFor(c.studio.id, consent.id, 100) : null,
  ]);
  render(kit, c, 'consentimientos', consentViews.consentDetail(context(kit, c), {
    consent, client, record: signed?.record ?? null, events, sessions, documents, mails, stamp, verify, access, ...over,
  }), flash, status);
}

/** Final del mensaje: si le llega por correo, o si hay que dárselo en papel aunque lo haya dado. */
const mailNote = (kit: Kit, client: Client): string => !client.email ? '' : sendsMail(kit) ? '_correo' : '_sin_correo';

/** Envía los documentos sin hacer esperar. Un fallo queda en la ficha y en el registro, y se puede repetir. */
function sendLater(kit: Kit, c: PanelCall, consent: Consent, record: SignedRecord, client: Client, session: WorkSession | null): void {
  kit.background(sendDocuments(kit.mail, { studio: c.studio, consent, record, client, session, actor: c.actor })
    .then((r) => { if ('mail' in r && r.mail.status === 'error') kit.log({ level: 'warn', event: 'documentos_no_enviados', consent: consent.id, mail: r.mail.id }); })
    .catch((err: unknown) => kit.log({ level: 'error', event: 'documentos_no_enviados', consent: consent.id, ...errorInfo(err) })));
}

const reviewable = (consent: Consent): boolean => consent.status === 'pendiente' || consent.status === 'aplazado';

const review = withRecord(async (kit, c, { consent, client, record }) => {
  if (!reviewable(consent)) return redirect(c.res, consentUrl(consent));
  const page = (extra: { errors?: Record<string, string>; values?: FormBody } = {}): PanelView =>
    consentViews.reviewPage(context(kit, c), { consent, client, record, plan: reviewPlan(kit.profile, record, client), ...extra });
  if (c.req.method !== 'POST') {
    await audit(kit, c, 'ver_consentimiento', consent.id);
    return render(kit, c, 'consentimientos', page());
  }
  const result = await completeReview(kit, consent, c.form, c.actor);
  if ('errors' in result) return render(kit, c, 'consentimientos', page({ errors: result.errors, values: c.form }), REVIEW_FORM, 422);
  await audit(kit, c, 'comprobar', consent.id);
  // La copia sale ahora, y no al firmar: ya se sabe que el correo es de quien ha firmado.
  if (result.client.email) sendLater(kit, c, consent, record, result.client, null);
  return redirect(c.res, `${consentUrl(consent)}?msg=comprobado${mailNote(kit, result.client)}`);
});

const delay = withRecord(async (kit, c, { consent, client, record }) => {
  if (!reviewable(consent)) return redirect(c.res, consentUrl(consent));
  const result = await postpone(kit, consent, c.form, c.actor);
  if ('errors' in result) {
    const view = consentViews.reviewPage(context(kit, c), { consent, client, record, plan: reviewPlan(kit.profile, record, client), errors: result.errors, values: c.form });
    return render(kit, c, 'consentimientos', view, REVIEW_FORM, 422);
  }
  await audit(kit, c, 'comprobar', consent.id);
  return redirect(c.res, `${consentUrl(consent)}?msg=aplazado`);
});

const work = withRecord(async (kit, c, { consent, client, record }) => {
  const wanted = c.url.searchParams.get('n');
  const draft = draftFor(await kit.store.sessionsOf(consent.id), wanted === null ? null : Number(wanted));
  const allowed = WORK_STATUSES.includes(consent.status) && (wanted !== null || consent.status !== 'terminado');
  if (!draft || !allowed) return redirect(c.res, consentUrl(consent));
  const page = async (extra: { errors?: Record<string, string>; values?: FormBody } = {}): Promise<PanelView> =>
    consentViews.sessionPage(context(kit, c), { consent, client, draft, recent: await kit.store.recentProducts(c.studio.id, consent.service, 12), ...extra });
  if (c.req.method !== 'POST') return render(kit, c, 'consentimientos', await page());
  const result = await recordSession(kit, c.studio, consent, record, draft, c.form, c.actor);
  if ('errors' in result) return render(kit, c, 'consentimientos', await page({ errors: result.errors, values: c.form }), REVIEW_FORM, 422);
  await audit(kit, c, 'registrar_sesion', consent.id);
  if (client.email) sendLater(kit, c, consent, record, client, result.session);
  return redirect(c.res, `${consentUrl(consent)}?msg=sesion${mailNote(kit, client)}${oddRegistration(result.session.products) ? '_registro' : ''}`);
});

const change = withOpenConsent(async (kit, c, own) => {
  const name = c.params[1] ?? '';
  if (!isChange(name)) return missing(kit, c);
  const result = await applyChange(kit, own.consent, name, c.form, c.actor);
  if ('errors' in result) return detail(kit, c, own, { change: { name, errors: result.errors, values: c.form } }, REVIEW_FORM, 422);
  await audit(kit, c, 'cambiar_estado', own.consent.id);
  return redirect(c.res, `${consentUrl(own.consent)}?msg=anotado`);
});

const resend = withRecord(async (kit, c, { consent, client, record }) => {
  // Ha vuelto después de pedir que se borraran sus datos: hasta comprobar quién es, su correo de entonces no se usa.
  if (isBlocked(client)) return redirect(c.res, consentUrl(consent));
  // El correo es el de lo último que se le entregó: el justificante si ya hay alguna sesión.
  const session = (await kit.store.sessionsOf(consent.id)).filter((w) => w.document).at(-1) ?? null;
  const sent = await sendDocuments(kit.mail, { studio: c.studio, consent, record, client, session, actor: c.actor, manual: true });
  if ('error' in sent) return detail(kit, c, { consent, client }, {}, bad(sent.error), 422);
  return redirect(c.res, `${consentUrl(consent)}?msg=${{ enviado: 'copia_ok', simulado: kit.config.demo ? 'copia_ok' : 'copia_simulada', error: 'copia_error' }[sent.mail.status]}`);
});

const document = withConsent(async (kit, c, { consent }) => {
  const name = c.params[1] ?? '';
  const info = (await kit.pdfs.list(consent.id)).find((d) => d.name === name);
  const bytes = info && await openDocument(kit, consent.id, name);
  if (!info || !bytes) return missing(kit, c);
  const download = c.url.searchParams.has('download');
  await audit(kit, c, download ? 'descargar_pdf' : 'ver_pdf', consent.id);
  const kind = info.kind === 'justificante' ? `justificante-${info.session ?? 1}` : 'consentimiento';
  return sendPdf(c.res, bytes, `${kind}-${fileName(consent.signerName)}-${todayIso(new Date(consent.signedAt))}.pdf`, download);
});

const dossier = withConsent(async (kit, c, { consent }) => {
  await audit(kit, c, 'descargar_expediente', consent.id);
  sendZip(c, `expediente-${reference(consent.id).toLowerCase()}.zip`, (await buildDossier(kit, consent)).files);
});

// ── Clientes ────────────────────────────────────────────────────────────────

async function clients(kit: Kit, c: PanelCall): Promise<void> {
  const q = query(c, 'q');
  const blocked = c.url.searchParams.has('bloqueados') && can(c.user, 'datos');
  render(kit, c, 'clientes', clientViews.clientsList(context(kit, c), { page: await kit.store.searchClients(c.studio.id, { q, page: pageOf(c), blocked }), q, blocked }));
}

const withClient = (then: (kit: Kit, c: PanelCall, client: Client) => Promise<void> | void): Handler => async (kit, c) => {
  const client = await kit.store.clientById(c.studio.id, c.params[0] ?? '');
  return client && (!isBlocked(client) || can(c.user, 'datos')) ? then(kit, c, client) : missing(kit, c);
};
/** Una ficha bloqueada se puede consultar, pero no cambiar ni usar. */
const withOpenClient = (then: Parameters<typeof withClient>[0]): Handler => withClient((kit, c, client) =>
  (isBlocked(client) ? redirect(c.res, `/panel/clientes/${client.id}`) : then(kit, c, client)));

async function clientPage(kit: Kit, c: PanelCall, client: Client, flash?: Flash | null, status = 200): Promise<void> {
  const [consentList, mails, access] = await Promise.all([
    kit.store.consentsOfClient(c.studio.id, client.id),
    can(c.user, 'correos') ? kit.store.mailsOfClient(c.studio.id, client.id) : null,
    can(c.user, 'usuarios') ? kit.store.accessLogFor(c.studio.id, client.id, 100) : null,
  ]);
  render(kit, c, 'clientes', clientViews.clientDetail(context(kit, c), { client, consents: consentList, mails, access }), flash, status);
}

const showClient = withClient(async (kit, c, client) => {
  await audit(kit, c, 'ver_cliente', client.id);
  return clientPage(kit, c, client);
});

const editClient = withOpenClient(async (kit, c, client) => {
  if (c.req.method !== 'POST') return render(kit, c, 'clientes', clientViews.clientEdit(context(kit, c), { client }));
  const result = await correctClient(kit, client, c.form);
  if ('errors' in result) return render(kit, c, 'clientes', clientViews.clientEdit(context(kit, c), { client, errors: result.errors, values: c.form }), REVIEW_FORM, 422);
  if (result.changed.length) await audit(kit, c, 'corregir_cliente', client.id);
  return redirect(c.res, `/panel/clientes/${client.id}?msg=cliente`);
});

const exportClient = withClient(async (kit, c, client) => {
  await audit(kit, c, 'exportar_cliente', client.id);
  sendZip(c, `datos-${fileName(`${client.firstName} ${client.lastName}`)}.zip`, await clientFiles(kit, client));
});

const removeClient = withOpenClient(async (kit, c, client) => {
  const months = kit.config.retention.consentimientos;
  if (c.req.method !== 'POST') return render(kit, c, 'clientes', clientViews.clientErase(context(kit, c), { client, plan: await erasePlan(kit, client, months) }));
  const plan = await eraseClient(kit, client, months);
  await audit(kit, c, plan.action === 'bloquear' ? 'bloquear_cliente' : 'suprimir_cliente', client.id);
  // También fuera de la base: si se restaura una copia anterior, hay que repetir estos borrados (docs/copias.md).
  kit.log({ level: 'info', event: plan.action === 'bloquear' ? 'cliente_bloqueado' : 'cliente_suprimido', client: client.id, studio: c.studio.id });
  return redirect(c.res, plan.action === 'bloquear' ? `/panel/clientes/${client.id}?msg=bloqueado` : '/panel/clientes?msg=suprimido');
});

/** Baja de las promociones desde el panel, p. ej. si la pide respondiendo BAJA o en persona (AF-14). */
const leaveMarketing = withOpenClient(async (kit, c, client) => {
  await unsubscribe(kit.store, client, 'panel', { userId: c.user.id, ip: c.ip });
  return redirect(c.res, `/panel/clientes/${client.id}?msg=promo_baja`);
});

const birthdayNow = withOpenClient(async (kit, c, client) => {
  const result = await sendBirthday(kit.mail, c.studio, client, { manual: true, userId: c.user.id, ip: c.ip });
  if ('error' in result) return clientPage(kit, c, client, bad(result.error), 422);
  return redirect(c.res, `/panel/correos/${result.msg.id}?msg=cumple_ok`);
});

// ── Libro de registro ───────────────────────────────────────────────────────

function registerFilter(c: PanelCall): RegisterFilter & { q: string; from: string; to: string; blocked: boolean } {
  const day = (key: string): string => (parseDay(query(c, key)) ? query(c, key) : '');
  return { q: query(c, 'q'), from: day('desde'), to: day('hasta'), blocked: c.url.searchParams.has('bloqueados') && can(c.user, 'datos') };
}

async function register(kit: Kit, c: PanelCall): Promise<void> {
  const filter = registerFilter(c);
  await audit(kit, c, 'ver_registro', c.studio.id);
  const [page, reactions] = await Promise.all([
    kit.store.register(c.studio.id, { ...filter, page: pageOf(c) }), kit.store.eventsOfKind(c.studio.id, 'reaccion', { blocked: filter.blocked }),
  ]);
  render(kit, c, 'registro', clientViews.registerPage(context(kit, c), { ...filter, page, reactions }));
}

/** Una fila por producto, para abrirlo en Excel o entregarlo en una inspección. */
async function registerCsv(kit: Kit, c: PanelCall): Promise<void> {
  const rows: unknown[][] = [['Fecha', 'Persona', 'Documento', 'Servicio', 'Sesión', 'Versión', 'Aplicador', 'Marca', 'Producto', 'Lote', 'Caducidad', 'Registro', 'Otros datos', 'Observaciones', 'Consentimiento']];
  const filter = registerFilter(c);
  for (let page = 1; ; page++) {
    const p = await kit.store.register(c.studio.id, { ...filter, page, size: 500 });
    for (const w of p.rows) {
      const start = [fmtDate(w.date), w.signerName, w.signerDocument, serviceLabel(kit.profile, w.service), w.session, w.version, w.applicator];
      const end = [workAnswers(kit.profile, w.service, w.fields).filter((f) => f.answer).map((f) => `${f.label}: ${f.answer}`).join(' / '), w.notes, reference(w.consentId)];
      const products = w.products.length ? w.products : [{ brand: '', name: '', lot: '', expiry: '', registration: '' }];
      for (const x of products) rows.push([...start, x.brand, x.name, x.lot, fmtDate(x.expiry) || x.expiry, x.registration, ...end]);
    }
    if (page * p.size >= p.total) break;
  }
  await audit(kit, c, 'descargar_registro', c.studio.id);
  send(c.res, 200, csv(rows), 'text/csv; charset=utf-8', { 'Content-Disposition': `attachment; filename="libro-de-registro-${c.studio.slug}-${todayIso()}.csv"` });
}

// ── El estudio ──────────────────────────────────────────────────────────────

function qr(kit: Kit, c: PanelCall): void {
  const url = `${baseUrl(kit.config)}/s/${c.studio.slug}`;
  const note = kit.config.publicUrl ? '' : 'Falta la dirección pública: este código solo funciona en móviles conectados a la misma wifi que este ordenador.';
  render(kit, c, 'qr', studioViews.qrPage(context(kit, c), { url, svg: qrSvg(url, { size: 300 }), note }));
}

/** Formulario en papel de un servicio, para imprimirlo. */
async function paper(kit: Kit, c: PanelCall): Promise<void> {
  const service = offeredServices(kit.profile, c.studio).find((s) => s.key === c.params[0]);
  if (!service) return missing(kit, c);
  const lang = pickLang(kit.profile.languages, [c.url.searchParams.get('lang')]);
  const pdf = await buildPaperForm(kit.profile, c.studio, service, lang, { accent: c.studio.color, logo: printLogo(kit.profile, c.studio, kit.config.brandDir) });
  sendPdf(c.res, pdf, `formulario-${service.key}-${lang}.pdf`, false);
}

async function birthdays(kit: Kit, c: PanelCall): Promise<void> {
  const [clientList, sentThisYear, lastRun] = await Promise.all([
    kit.store.marketingClients(c.studio.id), kit.store.birthdaysSent(c.studio.id, madridDate().year), kit.store.lastJobRun(BIRTHDAY_JOB),
  ]);
  render(kit, c, 'cumpleanos', studioViews.birthdaysPage(context(kit, c), { upcoming: upcoming(clientList, 60), sentThisYear, lastCheck: lastRun?.startedAt ?? null }));
}

async function saveBirthday(kit: Kit, c: PanelCall): Promise<void> {
  await kit.store.saveStudio({ ...c.studio, birthday: updateBirthday(kit.profile, c.studio.birthday, c.form) });
  redirect(c.res, '/panel/cumpleanos?msg=cumple_cfg');
}

function previewBirthday(kit: Kit, c: PanelCall): void {
  const lang = kit.profile.languages.find((l) => l === query(c, 'lang')) ?? 'es';
  html(c.res, birthdayEmail({ profile: kit.profile, studio: c.studio, baseUrl: baseUrl(kit.config) }, { firstName: 'Laura', lang }, `${baseUrl(kit.config)}/baja/vista-previa`).html);
}

async function mails(kit: Kit, c: PanelCall): Promise<void> {
  render(kit, c, 'correos', studioViews.mailsPage(context(kit, c), { page: await kit.store.mailsOf(c.studio.id, { page: pageOf(c) }), live: kit.mailer.live }));
}

async function mail(kit: Kit, c: PanelCall): Promise<void> {
  const found = await kit.store.mailById(c.studio.id, c.params[0] ?? '');
  if (!found) return missing(kit, c);
  await audit(kit, c, 'ver_correo', found.id);
  return render(kit, c, 'correos', studioViews.mailPage(context(kit, c), found));
}

/** A la dirección de quien lo pide: así ve cómo llegan y si caen en «spam». */
async function mailTest(kit: Kit, c: PanelCall): Promise<void> {
  const v = await kit.limiter.hit(`correo-prueba:${c.user.id}`, RULES.mailTest);
  if (!v.allowed) return redirect(c.res, '/panel/correos?msg=prueba_muchas');
  const sent = await sendTest(kit.mail, c.studio, c.user, c.ip);
  return redirect(c.res, `/panel/correos/${sent.id}?msg=${{ enviado: 'prueba_ok', simulado: 'prueba_simulada', error: 'prueba_error' }[sent.status]}`);
}

async function saveSettings(kit: Kit, c: PanelCall): Promise<void> {
  const result = updateStudio(kit.profile, c.studio, c.form);
  if ('errors' in result) return render(kit, c, 'ajustes', studioViews.settingsPage({ ...context(kit, c), studio: result.studio }, { errors: result.errors }), REVIEW_FORM, 422);
  await kit.store.saveStudio(result.studio);
  return redirect(c.res, '/panel/ajustes?msg=ajustes');
}

// ── Cuentas ─────────────────────────────────────────────────────────────────

const usersView = async (kit: Kit, c: PanelCall, extra: { errors?: Record<string, string>; values?: FormBody } = {}): Promise<PanelView> =>
  studioViews.usersPage(context(kit, c), { users: await kit.store.usersOf(c.studio.id), ...extra });

async function addUser(kit: Kit, c: PanelCall): Promise<void> {
  const result = await createEmployee(kit.store, c.studio.id, c.form);
  if ('errors' in result) return render(kit, c, 'usuarios', await usersView(kit, c, { errors: result.errors, values: c.form }), REVIEW_FORM, 422);
  return redirect(c.res, '/panel/usuarios?msg=usuario');
}

async function switchUser(kit: Kit, c: PanelCall): Promise<void> {
  const target = await kit.store.userById(c.studio.id, c.params[0] ?? '');
  // Solo se gestionan empleados: el dueño no puede quitarse el acceso a sí mismo por error.
  if (target?.role !== 'empleado') return missing(kit, c);
  target.active = c.params[1] === 'alta';
  await kit.store.saveUser(target);
  if (!target.active) await kit.sessions.endAllFor(target.id);
  return redirect(c.res, `/panel/usuarios?msg=${c.params[1] ?? ''}`);
}

async function savePassword(kit: Kit, c: PanelCall): Promise<void> {
  const emailKey = limitKey('login-email', c.user.email);
  const v = await kit.limiter.check(emailKey, RULES.loginEmail);
  if (!v.allowed) return tooMany(c.res, v, withCsrf(panel.shell(context(kit, c), 'cuenta', studioViews.accountPage(context(kit, c)), bad(TOO_MANY)), c.csrf));
  const result = changePassword(c.user, c.form);
  if ('errors' in result) {
    if (result.wrongCurrent) await kit.limiter.hit(emailKey, RULES.loginEmail);
    return render(kit, c, 'cuenta', studioViews.accountPage(context(kit, c), { errors: result.errors }), bad('No se ha cambiado la contraseña.'), 422);
  }
  await kit.store.saveUser(result.user);
  await kit.store.usePasswordResets(c.user.id, new Date());
  // Se cierran todas sus sesiones y se abre una nueva en este dispositivo.
  await kit.sessions.endAllFor(c.user.id);
  await audit(kit, c, 'cambiar_contrasena', c.user.id);
  return redirect(c.res, '/panel/cuenta?msg=contrasena', { 'Set-Cookie': await kit.sessions.start({ studioId: c.user.studioId, userId: c.user.id }) });
}

// ── Tabla ───────────────────────────────────────────────────────────────────

/** Rutas de promociones: no existen si el negocio no las usa. */
const marketing = (then: Handler): Handler => (kit, c) => (kit.profile.options.marketing ? then(kit, c) : missing(kit, c));

export const PANEL_ROUTES: PanelRoute[] = [
  ['GET', /^\/panel$/, null, today],
  ['GET', /^\/panel\/consentimientos$/, 'consentimientos', consents],
  ['GET', /^\/panel\/consentimientos\/(\w+)$/, 'consentimientos', withConsent((kit, c, own) => detail(kit, c, own))],
  ['GET', /^\/panel\/consentimientos\/(\w+)\/comprobar$/, 'consentimientos', review],
  ['POST', /^\/panel\/consentimientos\/(\w+)\/comprobar$/, 'consentimientos', review],
  ['POST', /^\/panel\/consentimientos\/(\w+)\/aplazar$/, 'consentimientos', delay],
  ['GET', /^\/panel\/consentimientos\/(\w+)\/sesion$/, 'consentimientos', work],
  ['POST', /^\/panel\/consentimientos\/(\w+)\/sesion$/, 'consentimientos', work],
  ['POST', /^\/panel\/consentimientos\/(\w+)\/cambios\/(\w+)$/, 'consentimientos', change],
  ['POST', /^\/panel\/consentimientos\/(\w+)\/copia$/, 'consentimientos', resend],
  ['GET', /^\/panel\/consentimientos\/(\w+)\/documentos\/([\w.-]+)$/, 'consentimientos', document],
  ['GET', /^\/panel\/consentimientos\/(\w+)\/expediente$/, 'datos', dossier],
  ['GET', /^\/panel\/clientes$/, 'clientes', clients],
  ['GET', /^\/panel\/clientes\/(\w+)$/, 'clientes', showClient],
  ['GET', /^\/panel\/clientes\/(\w+)\/editar$/, 'clientes', editClient],
  ['POST', /^\/panel\/clientes\/(\w+)\/editar$/, 'clientes', editClient],
  ['POST', /^\/panel\/clientes\/(\w+)\/baja-promociones$/, 'clientes', leaveMarketing],
  ['POST', /^\/panel\/clientes\/(\w+)\/cumpleanos$/, 'correos', marketing(birthdayNow)],
  ['GET', /^\/panel\/clientes\/(\w+)\/datos$/, 'datos', exportClient],
  ['GET', /^\/panel\/clientes\/(\w+)\/borrar$/, 'datos', removeClient],
  ['POST', /^\/panel\/clientes\/(\w+)\/borrar$/, 'datos', removeClient],
  ['GET', /^\/panel\/registro$/, 'registro', register],
  ['GET', /^\/panel\/registro\.csv$/, 'datos', registerCsv],
  ['GET', /^\/panel\/qr$/, 'qr', qr],
  ['GET', /^\/panel\/papel\/([\w-]+)$/, 'qr', paper],
  ['GET', /^\/panel\/cumpleanos$/, 'cumpleanos', marketing(birthdays)],
  ['POST', /^\/panel\/cumpleanos$/, 'cumpleanos', marketing(saveBirthday)],
  ['GET', /^\/panel\/cumpleanos\/vista-previa$/, 'cumpleanos', marketing(previewBirthday)],
  ['GET', /^\/panel\/correos$/, 'correos', mails],
  ['POST', /^\/panel\/correos\/prueba$/, 'correos', mailTest],
  ['GET', /^\/panel\/correos\/(\w+)$/, 'correos', mail],
  ['GET', /^\/panel\/ajustes$/, 'ajustes', (kit, c) => render(kit, c, 'ajustes', studioViews.settingsPage(context(kit, c)))],
  ['POST', /^\/panel\/ajustes$/, 'ajustes', saveSettings],
  ['GET', /^\/panel\/usuarios$/, 'usuarios', async (kit, c) => render(kit, c, 'usuarios', await usersView(kit, c))],
  ['POST', /^\/panel\/usuarios$/, 'usuarios', addUser],
  ['POST', /^\/panel\/usuarios\/(\w+)\/(baja|alta)$/, 'usuarios', switchUser],
  ['GET', /^\/panel\/cuenta$/, null, (kit, c) => render(kit, c, 'cuenta', studioViews.accountPage(context(kit, c)))],
  ['POST', /^\/panel\/cuenta\/contrasena$/, null, savePassword],
];

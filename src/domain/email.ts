// Felicitación de cumpleaños con descuento (AF-14, AF-15). Solo a quien aceptó las promociones.
// El envío pasa siempre por deliver() (mailer.ts): buzón o Brevo en producción, bandeja simulada en desarrollo.
import crypto from 'node:crypto';
import type { KeyRing } from '../crypto/keys.js';
import { dict } from '../i18n/index.js';
import type { Lang } from '../profile/types.js';
import { isBlocked } from './blocking.js';
import { brandedEmail, mailColors, mailSmall, mailText, mailTitle } from './email-layout.js';
import type { EmailLook } from './email-layout.js';
import { deliver } from './mailer.js';
import type { MailDeps } from './mailer.js';
import type { BirthdayConfig, Client, Mail, Studio, StudioUser } from './types.js';
import { unsubscribeHeaders, unsubscribeToken, unsubscribeUrl } from './unsubscribe.js';
import { daysToBirthday, esc, fmtLongDate, madridDate, todayIso } from './util.js';

function couponCode(client: Pick<Client, 'firstName'>): string {
  const base = (client.firstName || 'CLIENTE').normalize('NFD').replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 6) || 'CLIENTE';
  return `CUMPLE-${base}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
}

function fill(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? (vars[k] as string) : m));
}

/** Texto en el idioma del cliente; si el estudio no lo ha traducido, todo el correo va en castellano. */
export function birthdayText(cfg: BirthdayConfig, lang: Lang): { lang: Lang; subject: string; body: string } {
  const t = cfg.translations?.[lang];
  return lang !== 'es' && t?.subject && t.body ? { lang, ...t } : { lang: 'es', subject: cfg.subject, body: cfg.body };
}

/** unsubUrl: enlace de baja de un clic de este cliente (AF-14). */
export function birthdayEmail(look: Omit<EmailLook, 'lang'>, client: Pick<Client, 'firstName' | 'lang'>, unsubUrl: string, now = new Date()): { subject: string; html: string; code: string; validUntil: string } {
  const { studio } = look;
  const cfg = studio.birthday;
  const text = birthdayText(cfg, client.lang);
  const t = dict(text.lang).mail;
  const code = couponCode(client);
  const until = todayIso(new Date(now.getTime() + cfg.validDays * 86400000));
  const vars = { nombre: client.firstName, estudio: studio.name, descuento: `${cfg.discount} %`, codigo: code, caducidad: fmtLongDate(until, text.lang) };
  const subject = fill(text.subject, vars);
  const paragraphs = fill(text.body, vars).split(/\n\s*\n/).map((p) => `<p style="margin:0 0 14px">${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
  const c = mailColors(look);
  const html = brandedEmail({ ...look, lang: text.lang }, subject, [
    mailTitle(t.birthdayTitle(client.firstName)), mailText(paragraphs),
    `<tr><td style="padding:6px 0 10px"><div style="background:${c.paper};border-top:2px solid ${c.ink};padding:18px 20px">
<div style="font-size:14px;color:${c.soft}">${esc(t.gift)}</div>
<div style="font-size:40px;font-weight:700;line-height:1.2;letter-spacing:-.03em">${esc(t.discount(cfg.discount))}</div>
<div style="font-size:18px;font-weight:700;padding-top:4px">${esc(code)}</div>
<div style="font-size:14px;color:${c.soft};padding-top:4px">${esc(t.validUntil(vars.caducidad))}</div></div></td></tr>`,
    mailSmall(look, `${esc(t.whyMarketing(studio.name))} <a href="${esc(unsubUrl)}" style="color:${c.ink}">${esc(t.unsubscribe)}</a>`),
  ].join('\n'));
  return { subject, html, code, validUntil: until };
}

/** Correo de prueba para quien lo pide desde el panel, con el mismo aspecto que los que reciben los clientes. */
export function sendTest(deps: MailDeps, studio: Studio, user: StudioUser, ip: string | null): Promise<Mail> {
  const subject = `Prueba de correo de ${studio.name}`;
  const html = brandedEmail({ profile: deps.profile, studio, baseUrl: deps.baseUrl, lang: 'es' }, subject, [
    mailTitle('Los correos llegan bien'),
    mailText('<p style="margin:0 0 14px">Así ven tus clientes los correos del estudio. Si este ha caído en «spam», márcalo como «No es spam» y avisa a ANAX.</p>'),
  ].join('\n'));
  return deliver(deps, {
    studioId: studio.id, clientId: null, kind: 'prueba', manual: true, to: user.email, subject, html, fromName: studio.name,
    ...(studio.email ? { replyTo: studio.email } : {}), userId: user.id, ip,
  });
}

export { BrevoMailer, SimulatedMailer, deliver, mailerFor } from './mailer.js';
export type { MailDeps, Mailer } from './mailer.js';

/** Lo que necesita un correo comercial: además del envío, las claves del enlace de baja. */
export interface CommercialDeps extends MailDeps {
  keys: KeyRing;
}

/** Crea y entrega la felicitación. Devuelve { error } si no se puede enviar. */
export async function sendBirthday(deps: CommercialDeps, studio: Studio, client: Client, { manual = false, now = new Date(), userId = null as string | null, ip = null as string | null } = {}): Promise<{ error: string } | { msg: Mail }> {
  if (!client.marketing || isBlocked(client)) return { error: `${client.firstName} no ha aceptado recibir promociones, así que no se le puede enviar.` };
  if (!client.email) return { error: `${client.firstName} no tiene correo electrónico.` };
  const unsubUrl = unsubscribeUrl(deps.baseUrl, unsubscribeToken(deps.keys, client));
  const mail = birthdayEmail({ profile: deps.profile, studio, baseUrl: deps.baseUrl }, client, unsubUrl, now);
  const msg = await deliver(deps, {
    headers: unsubscribeHeaders(unsubUrl),
    studioId: studio.id, clientId: client.id, kind: 'cumpleaños', manual, to: client.email, subject: mail.subject, html: mail.html, fromName: studio.name,
    ...(studio.email ? { replyTo: studio.email } : {}), code: mail.code, validUntil: mail.validUntil, now, userId, ip,
  });
  return { msg };
}

export const BIRTHDAY_JOB = 'cumpleaños';
/** Intentos por cliente y año (el primero y dos reintentos), y espera entre ellos: 30 min, luego 60. */
export const BIRTHDAY_MAX_ATTEMPTS = 3;
export const BIRTHDAY_RETRY_MINUTES = 30;
/** Una reserva sin cerrar tras este tiempo se da por abandonada (instancia caída a medias) y se reintenta. */
export const BIRTHDAY_STALE_MINUTES = 30;
/** Las ejecuciones se guardan 90 días. */
const JOB_RUNS_DAYS = 90;

export interface BirthdayRun {
  sent: number;
  errors: number;
}

/**
 * Revisión automática (AF-15): felicita a quien cumpla hoy en España, una sola vez al año aunque haya varias
 * instancias. Reintenta los errores hasta BIRTHDAY_MAX_ATTEMPTS y guarda el estado de cada ejecución.
 * Se puede lanzar tan a menudo como se quiera: lo ya enviado o reservado no se repite.
 */
export async function runBirthdayJob(deps: CommercialDeps, now = new Date()): Promise<BirthdayRun> {
  const { store } = deps;
  const runId = await store.startJobRun(BIRTHDAY_JOB, now);
  const run: BirthdayRun = { sent: 0, errors: 0 };
  try {
    const year = madridDate(now).year;
    const staleBefore = new Date(now.getTime() - BIRTHDAY_STALE_MINUTES * 60000);
    for (const studio of await store.listStudios()) {
      if (studio.status !== 'activo' || !studio.birthday.enabled) continue;
      for (const client of await store.marketingClients(studio.id)) {
        if (daysToBirthday(client.birthDate, now) !== 0) continue;
        const attempt = await store.claimBirthday({ studioId: studio.id, clientId: client.id, year }, now, { maxAttempts: BIRTHDAY_MAX_ATTEMPTS, staleBefore });
        if (attempt === null) continue;
        const r = await sendBirthday(deps, studio, client, { now });
        const error = 'error' in r ? r.error : r.msg.status === 'error' ? (r.msg.error ?? 'Error del proveedor') : null;
        if (error === null) {
          run.sent++;
          await store.finishBirthday(client.id, year, { status: 'enviado', mailId: 'msg' in r ? r.msg.id : null }, now);
        } else {
          run.errors++;
          const retry = attempt < BIRTHDAY_MAX_ATTEMPTS ? new Date(now.getTime() + BIRTHDAY_RETRY_MINUTES * attempt * 60000) : null;
          await store.finishBirthday(client.id, year, { status: 'error', mailId: 'msg' in r ? r.msg.id : null, error, nextAttemptAt: retry }, now);
        }
      }
    }
    await store.finishJobRun(runId, { status: run.errors ? 'con_errores' : 'correcta', ...run }, new Date());
    await store.purgeJobRuns(new Date(now.getTime() - JOB_RUNS_DAYS * 86400000));
    return run;
  } catch (err) {
    await store.finishJobRun(runId, { status: 'fallida', ...run, error: String(err instanceof Error ? err.message : err).slice(0, 300) }, new Date()).catch(() => {});
    throw err;
  }
}

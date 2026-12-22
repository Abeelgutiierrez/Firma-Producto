// Correos automáticos (felicitación de cumpleaños con descuento).
// El envío pasa siempre por deliver() (mailer.ts): Brevo en producción, bandeja simulada en desarrollo.
import crypto from 'node:crypto';
import type { KeyRing } from '../crypto/keys.js';
import { brandColor, brandedEmail } from './email-layout.js';
import { deliver } from './mailer.js';
import type { MailDeps } from './mailer.js';
import type { Client, Mail, Studio } from './types.js';
import { unsubscribeHeaders, unsubscribeToken, unsubscribeUrl } from './unsubscribe.js';
import { daysToBirthday, esc, fmtLongDate, madridDate, todayIso } from './util.js';


function couponCode(client: Pick<Client, 'firstName'>): string {
  const base = (client.firstName || 'CLIENTE').normalize('NFD').replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 6) || 'CLIENTE';
  return `CUMPLE-${base}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
}

function fill(template: string, vars: Record<string, string>): string {
  return String(template || '').replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? (vars[k] as string) : m));
}

/** unsubUrl: enlace de baja de un clic de este cliente (AF-14). */
export function birthdayEmail(studio: Studio, client: Pick<Client, 'firstName'>, unsubUrl: string, now = new Date()): { subject: string; html: string; code: string; validUntil: string } {
  const cfg = studio.birthday;
  const code = couponCode(client);
  const until = new Date(now.getTime() + cfg.validDays * 86400000);
  const vars = {
    nombre: client.firstName,
    estudio: studio.name,
    descuento: `${cfg.discount}%`,
    codigo: code,
    caducidad: fmtLongDate(todayIso(until)),
  };
  const subject = fill(cfg.subject, vars);
  const paragraphs = fill(cfg.body, vars).split(/\n\s*\n/).map((p) => `<p style="margin:0 0 14px;line-height:1.6">${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
  const color = brandColor(studio);
  const html = brandedEmail(studio, subject, `<tr><td style="padding:30px 28px 10px;font-size:15px">
<div style="font-size:24px;font-weight:700;margin-bottom:14px">¡Feliz cumpleaños, ${esc(client.firstName)}!</div>
${paragraphs}
</td></tr>
<tr><td style="padding:6px 28px 26px" align="center">
<div style="border:2px dashed ${color};border-radius:12px;padding:18px;text-align:center">
<div style="font-size:13px;color:#6b6b76;text-transform:uppercase;letter-spacing:.08em">Tu regalo</div>
<div style="font-size:40px;font-weight:800;color:${color};line-height:1.2">${esc(cfg.discount)}% dto.</div>
<div style="font-family:Consolas,Menlo,monospace;font-size:18px;font-weight:700;letter-spacing:.06em;margin-top:6px">${esc(code)}</div>
<div style="font-size:12px;color:#6b6b76;margin-top:6px">Válido hasta el ${esc(vars.caducidad)}</div>
</div></td></tr>
<tr><td style="padding:0 28px 28px;font-size:12px;color:#8a8a94;line-height:1.5">
Recibes este correo porque aceptaste recibir comunicaciones de ${esc(studio.name)}. Si no quieres recibir más, <a href="${esc(unsubUrl)}" style="color:#6b6b76">date de baja con un clic</a>.
</td></tr>`);
  return { subject, html, code, validUntil: todayIso(until) };
}

export { BrevoMailer, SimulatedMailer, deliver, mailerFor } from './mailer.js';
export type { MailDeps, Mailer } from './mailer.js';

/** Lo que necesita un correo comercial: además del envío, la dirección pública y las claves del enlace de baja. */
export interface CommercialDeps extends MailDeps {
  baseUrl: string;
  keys: KeyRing;
}

/** Crea y entrega la felicitación. Devuelve { error } si no se puede enviar. */
export async function sendBirthday(deps: CommercialDeps, studio: Studio, client: Client, { manual = false, now = new Date(), userId = null as string | null, ip = null as string | null } = {}): Promise<{ error: string } | { msg: Mail }> {
  if (!client.marketing) return { error: `${client.firstName} no ha aceptado recibir comunicaciones comerciales, así que no se le puede enviar (RGPD).` };
  if (!client.email) return { error: `${client.firstName} no tiene correo electrónico.` };
  const unsubUrl = unsubscribeUrl(deps.baseUrl, unsubscribeToken(deps.keys, client));
  const mail = birthdayEmail(studio, client, unsubUrl, now);
  const msg = await deliver(deps, {
    headers: unsubscribeHeaders(unsubUrl),
    studioId: studio.id, clientId: client.id, kind: 'cumpleaños', manual, to: client.email, subject: mail.subject, html: mail.html,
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
      for (const client of await store.clientsOf(studio.id)) {
        if (!client.marketing || !client.email) continue;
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

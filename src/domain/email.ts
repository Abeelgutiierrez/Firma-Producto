// Correos automáticos (felicitación de cumpleaños con descuento).
// El envío pasa siempre por deliver() (mailer.ts): Brevo en producción, bandeja simulada en desarrollo.
import crypto from 'node:crypto';
import type { KeyRing } from '../crypto/keys.js';
import { brandColor, brandedEmail } from './email-layout.js';
import { deliver } from './mailer.js';
import type { MailDeps } from './mailer.js';
import type { Client, Mail, Studio } from './types.js';
import { unsubscribeHeaders, unsubscribeToken, unsubscribeUrl } from './unsubscribe.js';
import { daysToBirthday, esc, fmtLongDate, todayIso } from './util.js';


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

/** Revisión automática: felicita a quien cumpla hoy (una vez al año). */
export async function runBirthdayJob(deps: CommercialDeps, now = new Date()): Promise<number> {
  let sent = 0;
  for (const studio of await deps.store.listStudios()) {
    if (!studio.birthday.enabled) continue;
    for (const client of await deps.store.clientsOf(studio.id)) {
      if (!client.marketing || !client.email) continue;
      if (daysToBirthday(client.birthDate, now) !== 0) continue;
      if (await deps.store.birthdayMailSent(client.id, now.getFullYear())) continue;
      const r = await sendBirthday(deps, studio, client, { now });
      if ('msg' in r) sent++;
    }
  }
  return sent;
}

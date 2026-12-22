// Correos automáticos (felicitación de cumpleaños con descuento).
// Por defecto se guardan en una bandeja simulada que se ve en el panel.
// El envío real va detrás de la interfaz Mailer (AF-12 elegirá el proveedor definitivo).
import crypto from 'node:crypto';
import type { Store } from '../storage/store.js';
import type { Client, Mail, MailStatus, Studio } from './types.js';
import { daysToBirthday, esc, fmtLongDate, id, todayIso } from './util.js';

export interface Mailer {
  /** true si los correos salen de verdad; false si solo se simulan. */
  readonly live: boolean;
  send(msg: { to: string; subject: string; html: string }): Promise<{ status: MailStatus; error?: string }>;
}

export class SimulatedMailer implements Mailer {
  readonly live = false;
  async send(): Promise<{ status: MailStatus }> {
    return { status: 'simulado' };
  }
}

/** Envío con la API de Resend, como el mockup. La clave solo llega por variable de entorno. */
export class ResendMailer implements Mailer {
  readonly live = true;
  constructor(private readonly apiKey: string, private readonly from: string) {}

  async send(msg: { to: string; subject: string; html: string }): Promise<{ status: MailStatus; error?: string }> {
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: this.from, to: [msg.to], subject: msg.subject, html: msg.html }),
      });
      if (res.ok) return { status: 'enviado' };
      return { status: 'error', error: (await res.text()).slice(0, 300) };
    } catch (err) {
      return { status: 'error', error: String(err instanceof Error ? err.message : err) };
    }
  }
}

function couponCode(client: Pick<Client, 'firstName'>): string {
  const base = (client.firstName || 'CLIENTE').normalize('NFD').replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 6) || 'CLIENTE';
  return `CUMPLE-${base}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
}

function fill(template: string, vars: Record<string, string>): string {
  return String(template || '').replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? (vars[k] as string) : m));
}

export function birthdayEmail(studio: Studio, client: Pick<Client, 'firstName'>, now = new Date()): { subject: string; html: string; code: string; validUntil: string } {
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
  const color = /^#[0-9a-f]{6}$/i.test(studio.color) ? studio.color : '#111111';
  const logo = studio.logo
    ? `<img src="${esc(studio.logo)}" alt="${esc(studio.name)}" style="max-height:56px;max-width:180px;margin-bottom:8px">`
    : `<div style="font-size:20px;font-weight:700;color:#fff">${esc(studio.name)}</div>`;
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(subject)}</title></head>
<body style="margin:0;background:#f3f2ef;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1d1d24">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f2ef;padding:28px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:14px;overflow:hidden">
<tr><td style="background:${color};padding:26px 28px;text-align:center">${logo}</td></tr>
<tr><td style="padding:30px 28px 10px;font-size:15px">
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
Recibes este correo porque aceptaste recibir comunicaciones de ${esc(studio.name)}. Si no quieres recibir más, responde a este correo con la palabra BAJA.
</td></tr></table></td></tr></table></body></html>`;
  return { subject, html, code, validUntil: todayIso(until) };
}

export interface MailDeps {
  store: Store;
  mailer: Mailer;
}

/** Crea y entrega la felicitación. Devuelve { error } si no se puede enviar. */
export async function sendBirthday(deps: MailDeps, studio: Studio, client: Client, { manual = false, now = new Date(), userId = null as string | null, ip = null as string | null } = {}): Promise<{ error: string } | { msg: Mail }> {
  if (!client.marketing) return { error: `${client.firstName} no ha aceptado recibir comunicaciones comerciales, así que no se le puede enviar (RGPD).` };
  if (!client.email) return { error: `${client.firstName} no tiene correo electrónico.` };
  const mail = birthdayEmail(studio, client, now);
  const result = await deps.mailer.send({ to: client.email, subject: mail.subject, html: mail.html });
  const msg: Mail = {
    id: id('em_'), studioId: studio.id, clientId: client.id, kind: 'cumpleaños', manual,
    to: client.email, subject: mail.subject, html: mail.html, code: mail.code, validUntil: mail.validUntil,
    createdAt: now.toISOString(), year: now.getFullYear(), status: result.status,
    ...(result.error ? { error: result.error } : {}),
  };
  await deps.store.saveMail(msg);
  await deps.store.logAccess({ studioId: studio.id, userId, action: 'enviar_correo', target: client.id, ip });
  return { msg };
}

/** Revisión automática: felicita a quien cumpla hoy (una vez al año). */
export async function runBirthdayJob(deps: MailDeps, now = new Date()): Promise<number> {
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

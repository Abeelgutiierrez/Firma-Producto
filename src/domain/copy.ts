// Copia del consentimiento al cliente (AF-16): un correo con un enlace personal que caduca, nunca el PDF adjunto.
// El enlace lleva un token aleatorio de 256 bits; en la base solo se guarda su SHA-256, y la URL no contiene
// el id del consentimiento ni datos personales. El correo no lleva datos de salud.
import crypto from 'node:crypto';
import { PUBLIC_LINK_DAYS } from './consents.js';
import { SERVICES } from './content.js';
import { brandColor, brandedEmail } from './email-layout.js';
import { deliver } from './mailer.js';
import type { MailDeps } from './mailer.js';
import type { Client, Consent, CopyLink, Mail, Studio } from './types.js';
import { esc, fmtLongDate, todayIso } from './util.js';

/** Días que vale cada enlace de copia (decidido: 30). */
export const COPY_LINK_DAYS = PUBLIC_LINK_DAYS;

/** Forma de un token de copia en la URL (32 bytes en base64url). */
export const COPY_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

export const hashCopyToken = (token: string): string => crypto.createHash('sha256').update(token).digest('hex');

export function copyLinkExpired(link: CopyLink, now = new Date()): boolean {
  return now.getTime() >= new Date(link.expiresAt).getTime();
}

export function copyEmail(studio: Studio, client: Client, consent: Consent, url: string, expiresAt: Date): { subject: string; html: string; storedHtml: string } {
  const subject = `Tu copia del consentimiento · ${studio.name}`;
  const service = SERVICES[consent.service]?.label.toLowerCase() ?? 'servicio';
  const until = fmtLongDate(todayIso(expiresAt));
  const contact = [studio.phone, studio.email].filter(Boolean).map(esc).join(' · ');
  const body = (href: string): string => brandedEmail(studio, subject, `<tr><td style="padding:30px 28px 10px;font-size:15px;line-height:1.6">
<div style="font-size:22px;font-weight:700;margin-bottom:14px">Hola, ${esc(client.firstName)}</div>
<p style="margin:0 0 14px">Gracias por confiar en ${esc(studio.name)}. Aquí tienes tu copia del consentimiento de ${esc(service)} que firmaste el ${esc(fmtLongDate(todayIso(new Date(consent.createdAt))))}.</p>
</td></tr>
<tr><td style="padding:4px 28px 22px" align="center">${href}</td></tr>
<tr><td style="padding:0 28px 28px;font-size:13px;color:#6b6b76;line-height:1.5">
<p style="margin:0 0 10px">El enlace es personal: no lo reenvíes. Vale hasta el ${esc(until)}; después, pide la copia al estudio${contact ? ` (${contact})` : ''}.</p>
<p style="margin:0">Recibes este correo porque has firmado un consentimiento en ${esc(studio.name)}.</p>
</td></tr>`);
  const button = `<a href="${esc(url)}" style="display:inline-block;background:${brandColor(studio)};color:#ffffff;text-decoration:none;font-weight:700;padding:14px 26px;border-radius:10px">Ver mi copia (PDF)</a>`;
  // En la bandeja del panel no se guarda el enlace: es de un solo cliente y da acceso al PDF.
  const placeholder = '<span style="display:inline-block;border:1px dashed #b5b5bd;color:#6b6b76;padding:12px 20px;border-radius:10px">[Enlace personal a la copia, no se guarda]</span>';
  return { subject, html: body(button), storedHtml: body(placeholder) };
}

export interface CopyOptions {
  now?: Date;
  /** Quién lo reenvía desde el panel (null: envío automático al firmar). */
  userId?: string | null;
  ip?: string | null;
}

/**
 * Crea un enlace nuevo y envía la copia. Al reenviar (userId presente), los enlaces anteriores caducan.
 * Nunca lanza por un fallo del proveedor: el correo queda con estado «error».
 */
export async function sendCopy(deps: MailDeps & { baseUrl: string }, studio: Studio, consent: Consent, client: Client, opts: CopyOptions = {}): Promise<{ error: string } | { mail: Mail }> {
  if (!client.email) return { error: `${client.firstName} no dio correo electrónico: entrégale la copia en papel o descárgala desde aquí.` };
  const now = opts.now ?? new Date();
  const token = crypto.randomBytes(32).toString('base64url');
  const expiresAt = new Date(now.getTime() + COPY_LINK_DAYS * 86400000);
  if (opts.userId) await deps.store.expireCopyLinks(studio.id, consent.id, now);
  await deps.store.saveCopyLink({ tokenHash: hashCopyToken(token), studioId: studio.id, consentId: consent.id, createdAt: now.toISOString(), expiresAt: expiresAt.toISOString() });
  const email = copyEmail(studio, client, consent, `${deps.baseUrl}/copia/${token}`, expiresAt);
  const mail = await deliver(deps, {
    studioId: studio.id, clientId: client.id, consentId: consent.id, kind: 'copia', manual: Boolean(opts.userId),
    to: client.email, subject: email.subject, html: email.html, storedHtml: email.storedHtml,
    ...(studio.email ? { replyTo: studio.email } : {}), validUntil: todayIso(expiresAt), now,
    userId: opts.userId ?? null, ip: opts.ip ?? null,
  });
  return { mail };
}

// Documentos para el cliente (AF-16, AF-39): un correo con un enlace personal que caduca, nunca el PDF adjunto.
// El enlace lleva un token aleatorio de 256 bits; en la base solo se guarda su SHA-256, y la dirección no contiene
// el id del consentimiento ni datos personales. El correo no lleva datos de salud.
//
// El enlace solo no basta: pasa por el proveedor de correo, que lo reescribe y guarda una copia del mensaje, y puede
// acabar en un buzón equivocado. Antes de enseñar nada se pide la fecha de nacimiento que se puso al firmar.
import crypto from 'node:crypto';
import type { KeyRing } from '../crypto/keys.js';
import { dict } from '../i18n/index.js';
import { bodyHtml } from './body.js';
import { brandedEmail, mailButton, mailButtonStored, mailSmall, mailText, mailTitle } from './email-layout.js';
import type { EmailLook } from './email-layout.js';
import { deliver } from './mailer.js';
import type { MailDeps } from './mailer.js';
import type { SignedRecord } from './record.js';
import type { Actor, Client, Consent, CopyLink, DocumentInfo, Mail, Studio, WorkSession } from './types.js';
import { esc, fmtLongDate, todayIso } from './util.js';

/** Forma de un token en la dirección (32 bytes en base64url). */
export const COPY_TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
/** Lo que vale el enlace de la página de «Firmado», en el móvil con el que se acaba de firmar. */
export const THANKS_MINUTES = 60;
/** Lo que tarda un navegador en volver a pedir la fecha de nacimiento. */
export const OPEN_MINUTES = 60;

export const hashCopyToken = (token: string): string => crypto.createHash('sha256').update(token).digest('hex');

export function copyLinkExpired(link: CopyLink, now = new Date()): boolean {
  return now.getTime() >= new Date(link.expiresAt).getTime();
}

const passMac = (keys: KeyRing, tokenHash: string, until: number): Buffer =>
  crypto.createHmac('sha256', keys.macKey('documentos') as Buffer).update(`${tokenHash}:${until}`).digest();

/** Pase para el navegador que ha puesto bien la fecha, o que acaba de firmar. Solo vale para ese enlace. */
export function openPass(keys: KeyRing, token: string, now = new Date()): string {
  const until = now.getTime() + OPEN_MINUTES * 60000;
  return `${until}.${passMac(keys, hashCopyToken(token), until).toString('base64url')}`;
}

export function validPass(keys: KeyRing, token: string, pass: string | undefined, now = new Date()): boolean {
  const m = /^(\d{13})\.([A-Za-z0-9_-]{43})$/.exec(pass ?? '');
  const until = Number(m?.[1]);
  return !!m?.[2] && until > now.getTime() && crypto.timingSafeEqual(passMac(keys, hashCopyToken(token), until), Buffer.from(m[2], 'base64url'));
}

/** Lo que ve la persona: lo firmado (con sello de tiempo si ya lo tiene) y la última versión de cada justificante. */
export function clientDocuments(docs: DocumentInfo[]): DocumentInfo[] {
  const receipts = docs.filter((d) => d.kind === 'justificante');
  const signed = docs.find((d) => d.kind === 'sellado') ?? docs.findLast((d) => d.kind === 'firmado');
  const latest = receipts.filter((d) => !receipts.some((o) => o.session === d.session && (o.version ?? 1) > (d.version ?? 1)));
  return [...(signed ? [signed] : []), ...latest];
}

/** Nombre con el que se descarga un documento. */
export function downloadName(doc: DocumentInfo, consent: Pick<Consent, 'signedAt'>, studio: Pick<Studio, 'slug'>): string {
  const day = todayIso(new Date(consent.signedAt));
  return doc.kind === 'justificante' ? `justificante-${studio.slug}-${day}-sesion-${doc.session ?? 1}.pdf` : `consentimiento-${studio.slug}-${day}.pdf`;
}

/** Crea un enlace a los documentos de un consentimiento y devuelve su token, que no se vuelve a ver. */
export async function createLink(deps: Pick<MailDeps, 'store'>, consent: Pick<Consent, 'id' | 'studioId'>, expiresAt: Date, now: Date): Promise<string> {
  const token = crypto.randomBytes(32).toString('base64url');
  await deps.store.saveCopyLink({
    tokenHash: hashCopyToken(token), studioId: consent.studioId, consentId: consent.id, createdAt: now.toISOString(), expiresAt: expiresAt.toISOString(),
  });
  return token;
}

/** El correo: la copia de lo firmado o, si hay sesión, su justificante con los cuidados. */
export function documentsEmail(look: EmailLook, client: Pick<Client, 'firstName'>, record: SignedRecord, session: WorkSession | null, url: string, expiresAt: Date): { subject: string; html: string; storedHtml: string } {
  const { studio, lang } = look;
  const t = dict(lang).mail;
  const service = record.servicio.nombre.toLocaleLowerCase(lang);
  const contact = [studio.phone, studio.email].filter(Boolean).join(', ');
  const subject = session ? t.receiptSubject(studio.name) : t.copySubject(studio.name);
  const label = session ? t.receiptButton : t.copyButton;
  const text = session
    ? t.receiptText(studio.name, service, fmtLongDate(session.date, lang))
    : t.copyText(studio.name, service, fmtLongDate(todayIso(new Date(record.evidencias.firmado)), lang));
  const care = session ? record.informacion.find((s) => s.clave === 'cuidados') : null;
  const body = (button: string): string => brandedEmail(look, subject, [
    mailTitle(t.greeting(client.firstName)), mailText(esc(text)), button,
    care ? mailText(`<div style="font-weight:700;padding-top:8px">${esc(t.careTitle)}</div>${bodyHtml(care.texto)}`) : '',
    mailSmall(look, `${esc(t.personal(fmtLongDate(todayIso(expiresAt), lang), contact))}<br><br>${esc(t.whyCopy(studio.name))}`),
  ].join('\n'));
  return { subject, html: body(mailButton(look, label, url)), storedHtml: body(mailButtonStored(look, label)) };
}

export interface SendDocumentsInput {
  studio: Studio;
  consent: Consent;
  record: SignedRecord;
  client: Client;
  /** Con sesión, el correo es el del justificante. */
  session?: WorkSession | null;
  /** Quién lo envía. */
  actor: Actor;
  /** Lo pide alguien del panel: los enlaces anteriores dejan de valer. */
  manual?: boolean;
  now?: Date;
}

/** Nunca lanza por un fallo del proveedor: el correo queda con estado «error» y se puede repetir desde el panel. */
export async function sendDocuments(deps: MailDeps, input: SendDocumentsInput): Promise<{ error: string } | { mail: Mail }> {
  const { studio, consent, record, client, actor } = input;
  if (!client.email) return { error: `${client.firstName} no ha dado su correo: entrégale los documentos en papel. Puedes descargarlos desde aquí.` };
  const now = input.now ?? new Date();
  const expiresAt = new Date(now.getTime() + deps.profile.options.copyLinkDays * 86400000);
  if (input.manual) await deps.store.expireCopyLinks(studio.id, consent.id, now);
  const token = await createLink(deps, consent, expiresAt, now);
  const session = input.session ?? null;
  const email = documentsEmail({ profile: deps.profile, studio, baseUrl: deps.baseUrl, lang: record.idioma }, client, record, session, `${deps.baseUrl}/copia/${token}`, expiresAt);
  const mail = await deliver(deps, {
    studioId: studio.id, clientId: client.id, consentId: consent.id, kind: session ? 'justificante' : 'copia', manual: input.manual ?? false,
    to: client.email, subject: email.subject, html: email.html, fromName: studio.name, storedHtml: email.storedHtml,
    ...(studio.email ? { replyTo: studio.email } : {}), validUntil: todayIso(expiresAt), now, userId: actor.userId, ip: actor.ip,
  });
  await deps.store.addEvent(consent, {
    event: {
      kind: 'copia_enviada', at: now.toISOString(), actor,
      data: { documento: session ? `justificante de la sesión ${session.session}` : 'consentimiento firmado', correo: client.email, resultado: mail.status },
    },
  });
  return { mail };
}

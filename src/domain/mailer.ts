// Envío de correos (AF-12). Todos los correos de la app pasan por deliver(): cumpleaños, copia al cliente,
// recuperación de contraseña e invitaciones. Salen por un buzón (SMTP) o por Brevo; otro proveedor solo exige otra clase Mailer.
import nodemailer from 'nodemailer';
import type { Config } from '../config.js';
import type { Alerter } from '../ops/alerts.js';
import type { BusinessProfile } from '../profile/types.js';
import { scrub } from '../ops/log.js';
import type { Store } from '../storage/store.js';
import type { Mail, MailKind, MailStatus } from './types.js';
import { id, madridDate } from './util.js';

export interface OutgoingMail {
  to: string;
  subject: string;
  html: string;
  /** Nombre que ve quien lo recibe: el del estudio. Sin él, MAIL_FROM_NAME. */
  fromName?: string;
  /** A quién se responde (el estudio), si no es el remitente. */
  replyTo?: string;
  /** Cabeceras extra (List-Unsubscribe en los correos comerciales, AF-14). */
  headers?: Record<string, string>;
}

export interface SendResult {
  status: MailStatus;
  error?: string;
}

export interface Mailer {
  /** true si los correos salen de verdad; false si solo se simulan (bandeja del panel). */
  readonly live: boolean;
  /** Nombre del proveedor, para el panel y los registros. */
  readonly provider: string;
  send(msg: OutgoingMail): Promise<SendResult>;
}

/** Un proveedor que se puede probar sin mandar nada: lanza si no acepta la conexión o la clave. */
export interface CheckedMailer extends Mailer {
  check(): Promise<void>;
}

/** Desarrollo, CI y demo: no sale nada; el correo se ve en «Correos enviados». */
export class SimulatedMailer implements CheckedMailer {
  readonly live = false;
  readonly provider = 'simulado';
  async send(): Promise<{ status: MailStatus }> {
    return { status: 'simulado' };
  }
  async check(): Promise<void> {}
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' };

/** El mismo correo sin formato, para quien no ve HTML. Llevarlo también ayuda a no acabar en «spam». */
export function plainText(html: string): string {
  return html.replace(/<head[\s\S]*?<\/head>/gi, '')
    .replace(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, '$2 ($1)')
    .replace(/<br\s*\/?>|<\/(p|tr|h\d|li|div)>/gi, '\n').replace(/<[^>]+>/g, '')
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, e: string) => ENTITIES[e] ?? '')
    .replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

export interface SmtpConfig {
  host: string;
  port: number;
  user: string;
  password: string;
}

/** Cualquier buzón o proveedor con salida SMTP: el del dominio del negocio, Google Workspace, Gmail… */
export class SmtpMailer implements CheckedMailer {
  readonly live = true;
  readonly provider: string;
  private readonly transport;

  constructor(cfg: SmtpConfig, private readonly from: { email: string; name: string }, timeoutMs = 15000) {
    this.provider = cfg.host;
    // La contraseña y el correo nunca viajan sin cifrar. Solo se admite sin TLS un servidor de este mismo ordenador (pruebas).
    const local = ['localhost', '127.0.0.1'].includes(cfg.host);
    this.transport = nodemailer.createTransport({
      host: cfg.host, port: cfg.port, secure: cfg.port === 465, requireTLS: !local, ignoreTLS: local,
      ...(cfg.user ? { auth: { user: cfg.user, pass: cfg.password } } : {}),
      connectionTimeout: timeoutMs, greetingTimeout: timeoutMs, socketTimeout: timeoutMs,
      // Nada de lo que llega en un correo puede hacer que el servidor lea ficheros o direcciones.
      disableFileAccess: true, disableUrlAccess: true,
    });
  }

  async check(): Promise<void> {
    await this.transport.verify();
  }

  async send(msg: OutgoingMail): Promise<SendResult> {
    try {
      await this.transport.sendMail({
        from: { name: msg.fromName ?? this.from.name, address: this.from.email }, to: { name: '', address: msg.to }, subject: msg.subject, html: msg.html, text: plainText(msg.html),
        ...(msg.replyTo ? { replyTo: { name: '', address: msg.replyTo } } : {}), ...(msg.headers ? { headers: msg.headers } : {}),
      });
      return { status: 'enviado' };
    } catch (err) {
      return { status: 'error', error: `${this.provider}: ${err instanceof Error ? err.message : String(err)}`.slice(0, 300) };
    }
  }
}

export const BREVO_URL = 'https://api.brevo.com/v3/smtp/email';
const BREVO_ACCOUNT_URL = 'https://api.brevo.com/v3/account';

/** Brevo (empresa de la UE, plan gratuito de 300 correos al día), por su API transaccional. */
export class BrevoMailer implements CheckedMailer {
  readonly live = true;
  readonly provider = 'Brevo';

  constructor(
    private readonly apiKey: string,
    private readonly from: { email: string; name: string },
    private readonly fetchFn: typeof fetch = fetch,
    private readonly timeoutMs = 10000,
  ) {}

  async check(): Promise<void> {
    const res = await this.fetchFn(BREVO_ACCOUNT_URL, { headers: { 'api-key': this.apiKey, Accept: 'application/json' }, signal: AbortSignal.timeout(this.timeoutMs) });
    if (!res.ok) throw new Error(`Brevo ${res.status}: no acepta la clave.`);
  }

  async send(msg: OutgoingMail): Promise<SendResult> {
    try {
      const res = await this.fetchFn(BREVO_URL, {
        method: 'POST',
        headers: { 'api-key': this.apiKey, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          sender: { ...this.from, ...(msg.fromName ? { name: msg.fromName } : {}) },
          to: [{ email: msg.to }],
          subject: msg.subject,
          htmlContent: msg.html,
          textContent: plainText(msg.html),
          ...(msg.replyTo ? { replyTo: { email: msg.replyTo } } : {}),
          ...(msg.headers ? { headers: msg.headers } : {}),
        }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      if (res.ok) return { status: 'enviado' };
      return { status: 'error', error: `Brevo ${res.status}: ${(await res.text()).slice(0, 300)}` };
    } catch (err) {
      return { status: 'error', error: `Brevo: ${err instanceof Error ? err.message : String(err)}`.slice(0, 300) };
    }
  }
}

/** Dominios reservados para ejemplos (RFC 2606): los de las personas de la demo. No existen, y escribirles estropea la reputación del buzón. */
const RESERVED_RE = /(@|\.)(example|test|invalid|localhost)$|@example\.(com|net|org)$/i;

/** Con el correo conectado, a las direcciones de ejemplo se les simula el envío. */
class RealAddressesOnly implements CheckedMailer {
  readonly live = true;
  readonly provider: string;
  constructor(private readonly inner: CheckedMailer) { this.provider = inner.provider; }
  check(): Promise<void> { return this.inner.check(); }
  async send(msg: OutgoingMail): Promise<SendResult> {
    return RESERVED_RE.test(msg.to) ? { status: 'simulado' } : this.inner.send(msg);
  }
}

/** El buzón de SMTP_HOST; si no, Brevo; si no hay ninguno, simulado. Las claves solo llegan por variables de entorno. */
export function mailerFor(config: Pick<Config, 'smtp' | 'brevoApiKey' | 'mailFrom' | 'mailFromName'>): CheckedMailer {
  const from = { email: config.mailFrom, name: config.mailFromName };
  if (from.email && config.smtp.host) return new RealAddressesOnly(new SmtpMailer(config.smtp, from));
  if (from.email && config.brevoApiKey) return new RealAddressesOnly(new BrevoMailer(config.brevoApiKey, from));
  return new SimulatedMailer();
}

/** Correo de prueba de los comandos, sin marca de ningún estudio. */
export const testMessage = (): Pick<OutgoingMail, 'subject' | 'html'> => ({
  subject: 'Prueba de correo de ANAX Firma',
  html: '<p>Si lees esto, los correos de ANAX Firma salen bien. No hay que hacer nada.</p>',
});

export interface DeliverInput extends OutgoingMail {
  studioId: string;
  clientId: string | null;
  consentId?: string | null;
  kind: MailKind;
  manual?: boolean;
  /** Lo que se guarda en la bandeja si no debe ser el HTML enviado (p. ej. sin enlaces de un solo uso). */
  storedHtml?: string;
  code?: string;
  validUntil?: string;
  now?: Date;
  /** Para el registro de accesos (AF-22): quién lo envía (null: automático) y desde qué IP. */
  userId?: string | null;
  ip?: string | null;
}

export interface MailDeps {
  store: Store;
  mailer: Mailer;
  profile: BusinessProfile;
  /** Dirección pública de la app, para los enlaces y el logo. */
  baseUrl: string;
  /** Avisos al equipo si falla un envío (AF-31). */
  alerts?: Alerter;
}

/**
 * Envía un correo y lo deja registrado con su estado (enviado, simulado o error). Nunca lanza por un fallo
 * del proveedor: quien llama (por ejemplo, la firma de un consentimiento) sigue adelante pase lo que pase.
 */
export async function deliver(deps: MailDeps, input: DeliverInput): Promise<Mail> {
  const now = input.now ?? new Date();
  let result: SendResult;
  try {
    result = await deps.mailer.send({
      to: input.to, subject: input.subject, html: input.html,
      ...(input.fromName ? { fromName: input.fromName } : {}), ...(input.replyTo ? { replyTo: input.replyTo } : {}), ...(input.headers ? { headers: input.headers } : {}),
    });
  } catch (err) {
    result = { status: 'error', error: String(err instanceof Error ? err.message : err).slice(0, 300) };
  }
  const mail: Mail = {
    id: id('em_'), studioId: input.studioId, clientId: input.clientId, consentId: input.consentId ?? null, kind: input.kind, manual: input.manual ?? false,
    to: input.to, subject: input.subject, html: input.storedHtml ?? input.html, code: input.code ?? '',
    validUntil: input.validUntil ?? '', createdAt: now.toISOString(), year: madridDate(now).year, status: result.status,
    ...(result.error ? { error: result.error } : {}),
  };
  await deps.store.saveMail(mail);
  if (result.status === 'error' && deps.alerts) {
    // Sin destinatario ni asunto: solo el tipo, los identificadores y el motivo depurado.
    await deps.alerts.alert(`correo:${input.kind}`, `Fallan los envíos de correo (${input.kind})`,
      `Correo ${mail.id} del estudio ${input.studioId} con estado «error» vía ${deps.mailer.provider}.\nMotivo: ${scrub(result.error ?? 'desconocido')}\nEl correo queda en «Correos enviados» del estudio. Más avisos de este tipo, como mucho uno por hora.`).catch(() => {});
  }
  await deps.store.logAccess({ studioId: input.studioId, userId: input.userId ?? null, action: 'enviar_correo', target: input.clientId ?? mail.id, ip: input.ip ?? null });
  return mail;
}

// Envío de correos (AF-12). Todos los correos de la app pasan por deliver(): cumpleaños, copia al cliente,
// recuperación de contraseña e invitaciones. Cambiar de proveedor solo exige otra clase Mailer y sus variables.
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
  /** A quién se responde (el estudio), si no es el remitente. */
  replyTo?: string;
  /** Cabeceras extra (List-Unsubscribe en los correos comerciales, AF-14). */
  headers?: Record<string, string>;
}

export interface Mailer {
  /** true si los correos salen de verdad; false si solo se simulan (bandeja del panel). */
  readonly live: boolean;
  /** Nombre del proveedor, para el panel y los registros. */
  readonly provider: string;
  send(msg: OutgoingMail): Promise<{ status: MailStatus; error?: string }>;
}

/** Desarrollo, CI y demo: no sale nada; el correo se ve en «Correos enviados». */
export class SimulatedMailer implements Mailer {
  readonly live = false;
  readonly provider = 'simulado';
  async send(): Promise<{ status: MailStatus }> {
    return { status: 'simulado' };
  }
}

export const BREVO_URL = 'https://api.brevo.com/v3/smtp/email';

/** Brevo (empresa de la UE, plan gratuito de 300 correos al día), por su API transaccional. */
export class BrevoMailer implements Mailer {
  readonly live = true;
  readonly provider = 'Brevo';

  constructor(
    private readonly apiKey: string,
    private readonly from: { email: string; name: string },
    private readonly fetchFn: typeof fetch = fetch,
    private readonly timeoutMs = 10000,
  ) {}

  async send(msg: OutgoingMail): Promise<{ status: MailStatus; error?: string }> {
    try {
      const res = await this.fetchFn(BREVO_URL, {
        method: 'POST',
        headers: { 'api-key': this.apiKey, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          sender: this.from,
          to: [{ email: msg.to }],
          subject: msg.subject,
          htmlContent: msg.html,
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

/** Brevo si hay clave y remitente; si no, simulado. La clave solo llega por variable de entorno (secreto de Easypanel). */
export function mailerFor(config: Pick<Config, 'brevoApiKey' | 'mailFrom' | 'mailFromName'>): Mailer {
  return config.brevoApiKey && config.mailFrom
    ? new BrevoMailer(config.brevoApiKey, { email: config.mailFrom, name: config.mailFromName })
    : new SimulatedMailer();
}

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
  let result: { status: MailStatus; error?: string };
  try {
    result = await deps.mailer.send({
      to: input.to, subject: input.subject, html: input.html,
      ...(input.replyTo ? { replyTo: input.replyTo } : {}), ...(input.headers ? { headers: input.headers } : {}),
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

// Avisos al equipo de ANAX (AF-31): por correo (ALERT_EMAIL) y/o a un webhook (ALERT_WEBHOOK_URL: Slack, Discord,
// ntfy, Google Chat…). Cada tipo de aviso se manda como mucho una vez por hora y por instancia, para no inundar.
// Nunca llevan datos personales: solo identificadores internos y errores depurados con scrub().
import type { Mailer } from '../domain/mailer.js';
import { esc } from '../domain/util.js';
import type { Logger } from './log.js';
import { errorInfo, scrub } from './log.js';

export interface Alerter {
  /** key agrupa avisos iguales (p. ej. «correo:copia») para no repetirlos dentro de la ventana. */
  alert(key: string, title: string, detail: string): Promise<void>;
}

/** Sin destinatario configurado: solo queda en el registro. */
export const noAlerts: Alerter = { alert: async () => {} };

export interface AlertConfig {
  email: string;
  webhookUrl: string;
  /** Nombre del entorno en el asunto: producción, pruebas… */
  environment: string;
}

export class AlertHub implements Alerter {
  private readonly last = new Map<string, number>();

  constructor(
    private readonly cfg: AlertConfig,
    private readonly mailer: Mailer,
    private readonly log: Logger,
    private readonly opts: {
      throttleMinutes?: number; fetchFn?: typeof fetch; now?: () => number;
      /** Lo anota siempre, se mande o no el aviso: es lo que ve ANAX en su resumen. */
      record?: (key: string, title: string) => Promise<void>;
    } = {},
  ) {}

  get configured(): boolean {
    return Boolean(this.cfg.email || this.cfg.webhookUrl);
  }

  async alert(key: string, title: string, detail: string): Promise<void> {
    await this.opts.record?.(key, scrub(title)).catch((err: unknown) => this.log({ level: 'warn', event: 'fallo_sin_anotar', key, ...errorInfo(err) }));
    const now = (this.opts.now ?? Date.now)();
    const windowMs = (this.opts.throttleMinutes ?? 60) * 60000;
    const prev = this.last.get(key);
    if (prev !== undefined && now - prev < windowMs) return;
    this.last.set(key, now);
    const safeTitle = scrub(title);
    const safeDetail = scrub(detail);
    this.log({ level: 'warn', event: 'aviso', key, title: safeTitle });
    const subject = `[ANAX Firma · ${this.cfg.environment}] ${safeTitle}`;
    const tasks: Array<Promise<unknown>> = [];
    if (this.cfg.email) {
      tasks.push(this.mailer.send({
        to: this.cfg.email, subject,
        html: `<p style="font-family:system-ui,sans-serif"><b>${esc(safeTitle)}</b></p><pre style="white-space:pre-wrap">${esc(safeDetail)}</pre><p style="font-family:system-ui,sans-serif;color:#6b6b76">Aviso automático de ANAX Firma (${esc(this.cfg.environment)}). Guía: docs/operacion.md.</p>`,
      }).then((r) => { if (r.status === 'error') throw new Error(r.error ?? 'correo de aviso no enviado'); }));
    }
    if (this.cfg.webhookUrl) {
      const text = `${subject}\n${safeDetail}`;
      tasks.push((this.opts.fetchFn ?? fetch)(this.cfg.webhookUrl, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        // text: Slack y Google Chat; content: Discord. ntfy acepta el JSON como mensaje.
        body: JSON.stringify({ text, content: text }), signal: AbortSignal.timeout(10000),
      }).then((r) => { if (!r.ok) throw new Error(`webhook ${r.status}`); }));
    }
    const results = await Promise.allSettled(tasks);
    for (const r of results) if (r.status === 'rejected') this.log({ level: 'error', event: 'aviso_no_enviado', key, ...errorInfo(r.reason) });
  }
}

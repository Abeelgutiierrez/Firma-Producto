// Límite de intentos con ventana fija, guardado en Postgres (AF-20).
import crypto from 'node:crypto';
import type { Queryable } from '../db/db.js';

export interface Rule {
  /** Intentos permitidos dentro de la ventana. */
  limit: number;
  /** Duración de la ventana en segundos. */
  windowSec: number;
}

/** Límites de la app. Pensados para que un estudio con mucho trabajo nunca los toque. */
export const RULES = {
  /** Intentos de acceso desde una misma IP. */
  loginIp: { limit: 20, windowSec: 15 * 60 },
  /** Fallos de contraseña de un mismo correo: después, bloqueo temporal de la cuenta. */
  loginEmail: { limit: 5, windowSec: 15 * 60 },
  /** Consentimientos enviados desde una misma IP (la tablet del estudio comparte IP). */
  consentIp: { limit: 60, windowSec: 60 * 60 },
  /** Solicitudes de recuperación de contraseña desde una misma IP (AF-19). */
  resetIp: { limit: 10, windowSec: 60 * 60 },
  /** Correos de recuperación a una misma dirección: después no se envían más durante la hora. */
  resetEmail: { limit: 3, windowSec: 60 * 60 },
  /** Correos de prueba que se manda alguien desde el panel. */
  mailTest: { limit: 5, windowSec: 60 * 60 },
  /** Fechas de nacimiento probadas en un mismo enlace a los documentos (AF-16). */
  copyBirth: { limit: 5, windowSec: 24 * 60 * 60 },
} satisfies Record<string, Rule>;

export interface Verdict {
  allowed: boolean;
  /** Segundos hasta que se abre la ventana siguiente. */
  retryAfter: number;
}

/** Las claves con datos personales (correos) se guardan con hash. */
export const limitKey = (kind: string, value: string): string =>
  `${kind}:${crypto.createHash('sha256').update(value.trim().toLowerCase()).digest('hex').slice(0, 32)}`;

export class RateLimiter {
  constructor(private readonly db: Queryable, private readonly now: () => Date = () => new Date()) {}

  /** Cuenta un intento y dice si está permitido. */
  async hit(key: string, rule: Rule): Promise<Verdict> {
    const now = this.now();
    const expired = new Date(now.getTime() - rule.windowSec * 1000).toISOString();
    const [row] = await this.db.query<{ hits: number; window_start: Date | string }>(
      `INSERT INTO rate_limits (key, window_start, hits) VALUES ($1, $2, 1)
       ON CONFLICT (key) DO UPDATE SET
         hits = CASE WHEN rate_limits.window_start <= $3 THEN 1 ELSE rate_limits.hits + 1 END,
         window_start = CASE WHEN rate_limits.window_start <= $3 THEN $2::timestamptz ELSE rate_limits.window_start END
       RETURNING hits, window_start`,
      [key, now.toISOString(), expired],
    );
    return this.verdict(row, rule, now, (hits) => hits <= rule.limit);
  }

  /** Mira si ya se ha llegado al límite, sin contar un intento. */
  async check(key: string, rule: Rule): Promise<Verdict> {
    const now = this.now();
    const [row] = await this.db.query<{ hits: number; window_start: Date | string }>(
      'SELECT hits, window_start FROM rate_limits WHERE key = $1 AND window_start > $2',
      [key, new Date(now.getTime() - rule.windowSec * 1000).toISOString()],
    );
    return this.verdict(row, rule, now, (hits) => hits < rule.limit);
  }

  async reset(key: string): Promise<void> {
    await this.db.query('DELETE FROM rate_limits WHERE key = $1', [key]);
  }

  /** Borra ventanas de más de un día (ninguna regla dura más). */
  async purge(): Promise<number> {
    const rows = await this.db.query('DELETE FROM rate_limits WHERE window_start < $1 RETURNING key',
      [new Date(this.now().getTime() - 86400000).toISOString()]);
    return rows.length;
  }

  private verdict(row: { hits: number; window_start: Date | string } | undefined, rule: Rule, now: Date, ok: (hits: number) => boolean): Verdict {
    if (!row) return { allowed: true, retryAfter: 0 };
    const end = new Date(row.window_start).getTime() + rule.windowSec * 1000;
    const allowed = ok(Number(row.hits));
    return { allowed, retryAfter: allowed ? 0 : Math.max(1, Math.ceil((end - now.getTime()) / 1000)) };
  }
}

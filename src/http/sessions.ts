// Sesiones del panel guardadas en Postgres (AF-18): sobreviven a reinicios y despliegues.
// En la base solo se guarda el SHA-256 del identificador: quien lea la tabla no puede usar las sesiones.
import crypto from 'node:crypto';
import type { Queryable } from '../db/db.js';

export const SESSION_HOURS = 12;
export const COOKIE = 'sid';
/** La del área de ANAX: otra cookie, que solo viaja a sus páginas. */
export const ANAX_COOKIE = 'anax_sid';

export interface SessionUser {
  studioId: string;
  userId: string;
}

export interface SessionOptions {
  /** Añade Secure a la cookie (producción, siempre tras HTTPS). */
  secure: boolean;
  hours?: number;
  now?: () => Date;
}

const hashId = (sid: string): string => crypto.createHash('sha256').update(sid).digest('hex');
const SID_RE = /^[A-Za-z0-9_-]{32,64}$/;

export class DbSessions {
  private readonly hours: number;
  private readonly now: () => Date;
  /** Las de las personas de ANAX (AF-45). */
  readonly anax: AnaxSessions;

  constructor(private readonly db: Queryable, private readonly opts: SessionOptions) {
    this.hours = opts.hours ?? SESSION_HOURS;
    this.now = opts.now ?? (() => new Date());
    this.anax = new AnaxSessions(db, { secure: opts.secure, now: this.now });
  }

  private cookie(value: string, maxAge: number): string {
    return `${COOKIE}=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${this.opts.secure ? '; Secure' : ''}`;
  }

  /** Crea una sesión nueva (identificador nuevo en cada acceso) y devuelve la cabecera Set-Cookie. */
  async start(who: SessionUser): Promise<string> {
    const sid = crypto.randomBytes(32).toString('base64url');
    const now = this.now();
    const expires = new Date(now.getTime() + this.hours * 3600000);
    await this.db.query('INSERT INTO sessions (id_hash, studio_id, user_id, created_at, expires_at) VALUES ($1,$2,$3,$4,$5)',
      [hashId(sid), who.studioId, who.userId, now.toISOString(), expires.toISOString()]);
    return this.cookie(sid, this.hours * 3600);
  }

  async userFor(sid: string | undefined): Promise<SessionUser | null> {
    if (!sid || !SID_RE.test(sid)) return null;
    const [row] = await this.db.query<{ studio_id: string; user_id: string | null }>(
      'SELECT studio_id, user_id FROM sessions WHERE id_hash = $1 AND expires_at > $2', [hashId(sid), this.now().toISOString()]);
    return row?.user_id ? { studioId: row.studio_id, userId: row.user_id } : null;
  }

  /** Cierra la sesión y devuelve la cabecera que borra la cookie. */
  async end(sid: string | undefined): Promise<string> {
    if (sid && SID_RE.test(sid)) await this.db.query('DELETE FROM sessions WHERE id_hash = $1', [hashId(sid)]);
    return this.cookie('', 0);
  }

  /** Cierra todas las sesiones de una persona (baja de un empleado, cambio de contraseña). */
  async endAllFor(userId: string): Promise<void> {
    await this.db.query('DELETE FROM sessions WHERE user_id = $1', [userId]);
  }

  /** Borra las sesiones caducadas. Devuelve cuántas. */
  async purgeExpired(): Promise<number> {
    const rows = await this.db.query('DELETE FROM sessions WHERE expires_at <= $1 RETURNING id_hash', [this.now().toISOString()]);
    return rows.length + await this.anax.purgeExpired();
  }
}

/** Sesiones del área de ANAX. Van en otra tabla: una de un estudio nunca sirve aquí, ni al revés. */
export class AnaxSessions {
  constructor(private readonly db: Queryable, private readonly opts: { secure: boolean; now: () => Date }) {}

  private cookie(value: string, maxAge: number): string {
    return `${ANAX_COOKIE}=${value}; HttpOnly; SameSite=Strict; Path=/anax; Max-Age=${maxAge}${this.opts.secure ? '; Secure' : ''}`;
  }

  async start(userId: string): Promise<string> {
    const sid = crypto.randomBytes(32).toString('base64url');
    const now = this.opts.now();
    await this.db.query('INSERT INTO anax_sessions (id_hash, user_id, created_at, expires_at) VALUES ($1,$2,$3,$4)',
      [hashId(sid), userId, now.toISOString(), new Date(now.getTime() + SESSION_HOURS * 3600000).toISOString()]);
    return this.cookie(sid, SESSION_HOURS * 3600);
  }

  async userIdFor(sid: string | undefined): Promise<string | null> {
    if (!sid || !SID_RE.test(sid)) return null;
    const [row] = await this.db.query<{ user_id: string }>('SELECT user_id FROM anax_sessions WHERE id_hash = $1 AND expires_at > $2', [hashId(sid), this.opts.now().toISOString()]);
    return row?.user_id ?? null;
  }

  async end(sid: string | undefined): Promise<string> {
    if (sid && SID_RE.test(sid)) await this.db.query('DELETE FROM anax_sessions WHERE id_hash = $1', [hashId(sid)]);
    return this.cookie('', 0);
  }

  async endAllFor(userId: string): Promise<void> {
    await this.db.query('DELETE FROM anax_sessions WHERE user_id = $1', [userId]);
  }

  async purgeExpired(): Promise<number> {
    return (await this.db.query('DELETE FROM anax_sessions WHERE expires_at <= $1 RETURNING id_hash', [this.opts.now().toISOString()])).length;
  }
}

// Sesiones del panel en memoria. Se pierden al reiniciar: AF-18 las hace persistentes.
import crypto from 'node:crypto';

const SESSION_HOURS = 12;

export interface SessionUser {
  studioId: string;
  userId: string;
}

export class MemorySessions {
  private readonly sessions = new Map<string, SessionUser & { exp: number }>();

  /** Crea la sesión y devuelve la cabecera Set-Cookie. */
  start(who: SessionUser): string {
    const sid = crypto.randomBytes(24).toString('hex');
    this.sessions.set(sid, { studioId: who.studioId, userId: who.userId, exp: Date.now() + SESSION_HOURS * 3600000 });
    return `sid=${sid}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_HOURS * 3600}`;
  }

  userFor(sid: string | undefined): SessionUser | null {
    if (!sid) return null;
    const s = this.sessions.get(sid);
    if (!s) return null;
    if (s.exp < Date.now()) {
      this.sessions.delete(sid);
      return null;
    }
    return { studioId: s.studioId, userId: s.userId };
  }

  end(sid: string | undefined): string {
    if (sid) this.sessions.delete(sid);
    return 'sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0';
  }
}

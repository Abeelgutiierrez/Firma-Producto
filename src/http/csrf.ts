// Protección CSRF del panel (AF-20).
// El token se deriva del identificador de sesión, que es secreto (cookie HttpOnly): otra web no puede
// leerlo ni calcular el token. Además se rechazan los POST cuyo Origin no es esta misma web.
import crypto from 'node:crypto';
import type { IncomingMessage } from 'node:http';

export const CSRF_FIELD = '_csrf';

export function csrfToken(sid: string): string {
  return crypto.createHash('sha256').update(`csrf:${sid}`).digest('base64url');
}

export function validCsrf(sid: string | undefined, sent: unknown): boolean {
  if (!sid || typeof sent !== 'string') return false;
  const a = Buffer.from(csrfToken(sid));
  const b = Buffer.from(sent);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Añade el campo oculto con el token a todos los formularios POST de una página. */
export function withCsrf(page: string, token: string): string {
  return page.replace(/<form\b[^>]*\bmethod="post"[^>]*>/gi, (tag) => `${tag}<input type="hidden" name="${CSRF_FIELD}" value="${token}">`);
}

/**
 * Falso si la petición viene de otra web: Origin distinto del Host, o Sec-Fetch-Site «cross-site».
 * Los navegadores actuales envían al menos una de las dos cabeceras en los POST.
 */
export function sameOrigin(req: IncomingMessage): boolean {
  if (req.headers['sec-fetch-site'] === 'cross-site') return false;
  const origin = req.headers.origin;
  if (!origin || origin === 'null') return origin !== 'null';
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

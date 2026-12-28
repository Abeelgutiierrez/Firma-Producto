// Utilidades HTTP sin dependencias: respuestas, ficheros estáticos, cookies y lectura del cuerpo.
import crypto from 'node:crypto';
import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';

export const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'X-Frame-Options': 'SAMEORIGIN',
};

/**
 * Política de contenido de las páginas HTML (AF-21). Scripts solo de esta web y sin 'unsafe-inline'.
 * Excepción acotada: atributos style="" (style-src-attr), usados para ajustes de maquetación y el color del
 * estudio; no permiten ejecutar código. Las imágenes data: son los logos que sube el estudio.
 */
export const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "style-src-attr 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join('; ');

/** HSTS de 180 días (unos 6 meses). Solo en producción, siempre detrás de HTTPS. */
export const HSTS = 'max-age=15552000';

export function send(res: ServerResponse, status: number, body: string | Buffer, type = 'text/html; charset=utf-8', extra: Record<string, string> = {}): void {
  const csp: Record<string, string> = type.startsWith('text/html') ? { 'Content-Security-Policy': CSP } : {};
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', ...SECURITY_HEADERS, ...csp, ...extra });
  res.end(body);
}

export const html = (res: ServerResponse, body: string, status = 200): void => send(res, status, body);
export const json = (res: ServerResponse, obj: unknown, status = 200): void => send(res, status, JSON.stringify(obj), 'application/json; charset=utf-8');
export function redirect(res: ServerResponse, to: string, extra: Record<string, string> = {}): void {
  res.writeHead(303, { Location: to, ...SECURITY_HEADERS, ...extra });
  res.end();
}

const MIME: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

/** Contenido fijo con ETag: el navegador lo guarda y solo pregunta si ha cambiado (304). */
export function sendCached(req: IncomingMessage, res: ServerResponse, body: string | Buffer, type: string): void {
  const etag = `"${crypto.createHash('sha256').update(body).digest('base64url').slice(0, 22)}"`;
  const headers = { ETag: etag, 'Cache-Control': 'no-cache', ...SECURITY_HEADERS };
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, headers);
    res.end();
    return;
  }
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': Buffer.byteLength(body), ...headers });
  res.end(body);
}

/** Fichero de una carpeta pública. Nada fuera de ella ni de un tipo que no esté en la lista. */
export function serveStatic(req: IncomingMessage, res: ServerResponse, publicDir: string, rel: string): void {
  const root = path.resolve(publicDir);
  const file = path.normalize(path.join(root, rel));
  const type = MIME[path.extname(file).toLowerCase()];
  if (!file.startsWith(root + path.sep) || !type || !fs.statSync(file, { throwIfNoEntry: false })?.isFile()) {
    send(res, 404, 'No encontrado', 'text/plain; charset=utf-8');
    return;
  }
  sendCached(req, res, fs.readFileSync(file), type);
}

export function sendPdf(res: ServerResponse, bytes: Buffer, filename: string, download: boolean): void {
  send(res, 200, bytes, 'application/pdf', {
    'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${filename.replace(/[^\w.-]/g, '_')}"`,
  });
}

export function parseCookies(req: IncomingMessage): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i === -1) continue;
    try {
      out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
    } catch (_err) {
      // Cookie mal codificada: se ignora.
    }
  }
  return out;
}

export class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

/**
 * Dirección pedida. Una ruta como «//» no es una URL relativa válida para `new URL(ruta, base)`, así que se
 * añade el origen por delante; lo que ni así se pueda leer es una petición mal formada (400).
 */
export function requestUrl(req: IncomingMessage): URL {
  const raw = req.url ?? '/';
  const url = raw.startsWith('/') ? URL.parse(`http://local${raw}`) : null;
  if (!url) throw new HttpError(400, 'Dirección no válida');
  return url;
}

export function readBody(req: IncomingMessage, limit = 4 * 1024 * 1024): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > limit) {
        reject(new HttpError(413, 'Cuerpo demasiado grande'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

export type FormBody = Record<string, unknown>;

/** Lee JSON o un formulario urlencoded. Los campos `nombre[]` se juntan en una lista. */
export async function readForm(req: IncomingMessage): Promise<FormBody> {
  const raw = await readBody(req);
  const type = req.headers['content-type'] ?? '';
  if (type.includes('application/json')) {
    if (!raw) return {};
    try {
      const parsed: unknown = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as FormBody) : {};
    } catch (_err) {
      throw new HttpError(400, 'JSON no válido');
    }
  }
  const out: Record<string, string | string[]> = {};
  for (const [k, v] of new URLSearchParams(raw)) {
    if (k.endsWith('[]')) {
      const key = k.slice(0, -2);
      const list = Array.isArray(out[key]) ? (out[key] as string[]) : [];
      list.push(v);
      out[key] = list;
    } else {
      out[k] = v;
    }
  }
  return out;
}

/**
 * IP del cliente. Detrás del proxy de Easypanel (trustProxy) se usa la última entrada de X-Forwarded-For,
 * la que añade el propio proxy: las anteriores las puede inventar el cliente. Sin proxy, la del socket.
 */
export function clientIp(req: IncomingMessage, trustProxy = false): string {
  const fwd = req.headers['x-forwarded-for'];
  const last = trustProxy ? (Array.isArray(fwd) ? fwd.join(',') : fwd)?.split(',').pop() : undefined;
  let ip = (last || req.socket.remoteAddress || '').trim();
  if (ip.startsWith('::ffff:')) ip = ip.slice(7);
  return ip;
}

// Utilidades compartidas: escape HTML, identificadores, huellas, contraseñas y fechas.
import crypto from 'node:crypto';

export function esc(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function id(prefix = ''): string {
  return prefix + crypto.randomBytes(6).toString('hex');
}

export function sha256(data: string | Uint8Array): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

/** JSON con claves ordenadas: la misma información siempre produce el mismo hash. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    return '{' + Object.keys(obj).sort()
      .filter((k) => obj[k] !== undefined)
      .map((k) => JSON.stringify(k) + ':' + canonicalJson(obj[k])).join(',') + '}';
  }
  return JSON.stringify(value);
}

export function hashPassword(password: string, salt = crypto.randomBytes(16).toString('hex')): { salt: string; hash: string } {
  const hash = crypto.scryptSync(password, salt, 32).toString('hex');
  return { salt, hash };
}

export function checkPassword(password: string, salt: string, hash: string): boolean {
  const candidate = crypto.scryptSync(password, salt, 32);
  const stored = Buffer.from(hash, 'hex');
  return stored.length === candidate.length && crypto.timingSafeEqual(stored, candidate);
}

export function ageOn(birthDate: string, ref = new Date()): number | null {
  const b = new Date(birthDate + 'T00:00:00');
  if (Number.isNaN(b.getTime())) return null;
  let age = ref.getFullYear() - b.getFullYear();
  const m = ref.getMonth() - b.getMonth();
  if (m < 0 || (m === 0 && ref.getDate() < b.getDate())) age--;
  return age;
}

/** Días que faltan para el próximo cumpleaños (0 = hoy). */
/** Zona horaria de los estudios (AF-15): el día de hoy es el de España, esté donde esté el servidor. */
export const APP_TZ = 'Europe/Madrid';
const MADRID_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: APP_TZ, year: 'numeric', month: '2-digit', day: '2-digit' });

/** Fecha de hoy (o de ese instante) en España. */
export function madridDate(d = new Date()): { year: number; month: number; day: number; iso: string } {
  const parts = Object.fromEntries(MADRID_DAY.formatToParts(d).map((p) => [p.type, p.value]));
  const year = Number(parts.year), month = Number(parts.month), day = Number(parts.day);
  return { year, month, day, iso: `${year}-${pad(month)}-${pad(day)}` };
}

/** Días hasta el próximo cumpleaños, contados desde el día de hoy en España. 0: es hoy. */
export function daysToBirthday(birthDate: string, ref = new Date()): number | null {
  const b = new Date(birthDate + 'T00:00:00');
  if (Number.isNaN(b.getTime())) return null;
  const m = madridDate(ref);
  const today = new Date(m.year, m.month - 1, m.day);
  let next = new Date(today.getFullYear(), b.getMonth(), b.getDate());
  if (next < today) next = new Date(today.getFullYear() + 1, b.getMonth(), b.getDate());
  return Math.round((next.getTime() - today.getTime()) / 86400000);
}

export const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

const toDate = (value: string): Date => new Date(value.length === 10 ? value + 'T00:00:00' : value);
const pad = (n: number): string => String(n).padStart(2, '0');

export function fmtDate(value: string | null | undefined): string {
  if (!value) return '';
  const d = toDate(value);
  if (Number.isNaN(d.getTime())) return '';
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}

export function fmtDateTime(value: string | null | undefined): string {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return `${fmtDate(value)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fmtLongDate(value: string): string {
  const d = toDate(value);
  return `${d.getDate()} de ${MESES[d.getMonth()]} de ${d.getFullYear()}`;
}

export function todayIso(d = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Texto normalizado para búsquedas: sin acentos y en minúsculas. */
export function norm(s: unknown): string {
  return String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/** Recorta y limpia un valor de formulario. */
export function str(v: unknown, max = 200): string {
  return String(v ?? '').trim().slice(0, max);
}

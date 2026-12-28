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

/** Zona horaria de los estudios (AF-15, AF-42): el día y la hora son los de España, esté donde esté el servidor. */
export const APP_TZ = 'Europe/Madrid';
const MADRID = new Intl.DateTimeFormat('en-CA', {
  timeZone: APP_TZ, hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
});

const pad = (n: number): string => String(n).padStart(2, '0');

interface Day { year: number; month: number; day: number }
interface Moment extends Day { hour: number; minute: number; second: number }

function madridMoment(d: Date): Moment {
  const p = Object.fromEntries(MADRID.formatToParts(d).map((x) => [x.type, Number(x.value)]));
  return { year: p.year ?? 0, month: p.month ?? 0, day: p.day ?? 0, hour: p.hour ?? 0, minute: p.minute ?? 0, second: p.second ?? 0 };
}

/** Fecha de hoy (o de ese instante) en España. */
export function madridDate(d = new Date()): Day & { iso: string } {
  const { year, month, day } = madridMoment(d);
  return { year, month, day, iso: `${year}-${pad(month)}-${pad(day)}` };
}

/** Lee una fecha sin hora «AAAA-MM-DD». null si no lo es o si ese día no existe (31 de febrero). */
export function parseDay(value: string): Day | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return null;
  const year = Number(m[1]), month = Number(m[2]), day = Number(m[3]);
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day ? { year, month, day } : null;
}

/** Años cumplidos en España en ese instante. null si la fecha de nacimiento no es válida. */
export function ageOn(birthDate: string, ref = new Date()): number | null {
  const b = parseDay(birthDate);
  if (!b) return null;
  const t = madridDate(ref);
  const before = t.month < b.month || (t.month === b.month && t.day < b.day);
  return t.year - b.year - (before ? 1 : 0);
}

/** Días hasta el próximo cumpleaños, contados desde el día de hoy en España. 0: es hoy. */
export function daysToBirthday(birthDate: string, ref = new Date()): number | null {
  const b = parseDay(birthDate);
  if (!b) return null;
  const t = madridDate(ref);
  const today = Date.UTC(t.year, t.month - 1, t.day);
  // En años no bisiestos, el 29 de febrero se celebra el 1 de marzo.
  let next = Date.UTC(t.year, b.month - 1, b.day);
  if (next < today) next = Date.UTC(t.year + 1, b.month - 1, b.day);
  return Math.round((next - today) / 86400000);
}

const MONTHS = {
  es: ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'],
  ca: ['gener', 'febrer', 'març', 'abril', 'maig', 'juny', 'juliol', 'agost', 'setembre', 'octubre', 'novembre', 'desembre'],
} as const;

/** Día de una fecha sin hora, o día en España de un instante. */
function dayOf(value: string): Day | null {
  if (value.length === 10) return parseDay(value);
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : madridDate(d);
}

export function fmtDate(value: string | null | undefined): string {
  const d = value ? dayOf(value) : null;
  return d ? `${pad(d.day)}/${pad(d.month)}/${d.year}` : '';
}

/** Fecha y hora de España: «28/12/2026 17:51». */
export function fmtDateTime(value: string | null | undefined): string {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const m = madridMoment(d);
  return `${pad(m.day)}/${pad(m.month)}/${m.year} ${pad(m.hour)}:${pad(m.minute)}`;
}

/** Fecha y hora con segundos y diferencia con UTC, para las evidencias: «28/12/2026 17:51:03 (UTC+01:00)». */
export function fmtInstant(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const m = madridMoment(d);
  const offset = Math.round((Date.UTC(m.year, m.month - 1, m.day, m.hour, m.minute, m.second) - Math.floor(d.getTime() / 1000) * 1000) / 60000);
  return `${pad(m.day)}/${pad(m.month)}/${m.year} ${pad(m.hour)}:${pad(m.minute)}:${pad(m.second)} (UTC+${pad(Math.floor(offset / 60))}:${pad(offset % 60)})`;
}

/** «28 de diciembre de 2026»; en catalán, «28 de desembre de 2026» y «1 d'abril de 2026». */
export function fmtLongDate(value: string, lang: 'es' | 'ca' = 'es'): string {
  const d = dayOf(value);
  if (!d) return '';
  const month = MONTHS[lang][d.month - 1] ?? '';
  const de = lang === 'ca' && /^[aeiou]/.test(month) ? "d'" : 'de ';
  return `${d.day} ${de}${month} de ${d.year}`;
}

/** Día en España de ese instante: «AAAA-MM-DD». */
export function todayIso(d = new Date()): string {
  return madridDate(d).iso;
}

/** Texto normalizado para búsquedas: sin acentos y en minúsculas. */
export function norm(s: unknown): string {
  return String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/** Recorta y limpia un valor de formulario: sin caracteres de control (salvo saltos de línea) ni letras a medias. */
/** «14», «3» y «1990» → 1990-03-14. Vacío si no es una fecha que exista. */
export function dayFromParts(day: unknown, month: unknown, year: unknown): string {
  const iso = [str(year, 4).padStart(4, '0'), str(month, 2).padStart(2, '0'), str(day, 2).padStart(2, '0')].join('-');
  return parseDay(iso) ? iso : '';
}

export function str(v: unknown, max = 200): string {
  if (typeof v !== 'string' && typeof v !== 'number') return '';
  return String(v).toWellFormed().normalize('NFC').replace(/\r\n?/g, '\n').replace(/[^\P{Cc}\n]/gu, ' ').trim().slice(0, max).toWellFormed();
}

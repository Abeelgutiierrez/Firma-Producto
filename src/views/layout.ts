// Lo común a todas las páginas: cabecera del documento, el logo de ANAX, los iconos y los campos de formulario.
import { reference } from '../domain/record.js';
import type { ConsentStatus, Studio } from '../domain/types.js';
import { esc } from '../domain/util.js';
import { HEX_RE } from '../profile/color.js';
import { brandVars } from '../profile/theme.js';
import type { BusinessProfile, Lang } from '../profile/types.js';

export interface PageOptions {
  profile: BusinessProfile;
  title: string;
  body: string;
  lang?: Lang;
  /** Color del estudio, si no es el del perfil. */
  brand?: string | undefined;
  bodyClass?: string;
  /** Color de lo que hay arriba del todo, para la barra del navegador del móvil. Por defecto, el de la marca. */
  top?: string;
  /** Ficheros de public/ que necesita la página. */
  scripts?: string[];
  head?: string;
}

/** El icono de ANAX: su X, con el trazo azul. */
const FAVICON = `data:image/svg+xml,${encodeURIComponent(
  "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'><rect width='64' height='64' rx='15' fill='#0b0b0d'/><path d='M19 19 28.5 30.5M35.5 39 45 45' stroke='#fff' stroke-width='9' stroke-linecap='round'/><path d='M19 45 45 19' stroke='#2e7bff' stroke-width='9' stroke-linecap='round'/></svg>")}`;

/** «ANAX | Firma»: quien presta el programa. En la portada, en el panel y al pie de lo que ve el cliente. */
export const anaxLogo = (): string => `<span class="anax"><svg viewBox="48 148 830 205" role="img" aria-label="ANAX"><path d="M74 327 148 174 222 327M284 174V327L432 174V327M494 327 568 174 642 327M706 174 756 236M800 291 852 327"/><path class="x" d="M706 327 852 174"/></svg><span>Firma</span></span>`;

export function page({ profile, title, body, lang = 'es', brand, bodyClass = '', top, scripts = [], head = '' }: PageOptions): string {
  const { theme } = profile.brand;
  const own = brand && HEX_RE.test(brand) && brand.toLowerCase() !== theme.colors.brand.toLowerCase() ? brand : null;
  const style = own ? ` style="${Object.entries(brandVars(own, theme)).map(([k, v]) => `${k}:${v}`).join(';')}"` : '';
  return `<!doctype html>
<html lang="${lang}"${style}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="${top ?? own ?? theme.colors.brand}">
<meta name="robots" content="noindex">
<title>${esc(title)}</title>
<link rel="icon" href="${FAVICON}">
<link rel="stylesheet" href="/tema.css">
<link rel="stylesheet" href="/static/styles.css">
${head}</head>
<body class="${esc(bodyClass)}">
${body}
${scripts.map((s) => `<script src="/static/${s}" defer></script>`).join('\n')}
</body>
</html>`;
}

/** JSON seguro para incrustar dentro de <script>. */
export function jsonScript(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/[\u2028\u2029]/g, (c) => '\\u' + c.charCodeAt(0).toString(16));
}

const ICONS = {
  hoy: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>',
  consentimientos: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/>',
  clientes: '<circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0"/><path d="M16 4a4 4 0 0 1 0 8M22 21a7 7 0 0 0-4-6.3"/>',
  qr: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 20h4v-3"/>',
  cumpleanos: '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13M5 12v9h14v-9"/><path d="M12 8S10.5 3 8 3a2.5 2.5 0 0 0 0 5M12 8s1.5-5 4-5a2.5 2.5 0 0 1 0 5"/>',
  correos: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
  ajustes: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 0 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 0 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 0 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 0 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  registro: '<path d="M5 4a2 2 0 0 1 2-2h12v20H7a2 2 0 0 1-2-2z"/><path d="M5 18a2 2 0 0 1 2-2h12M9 7h6"/>',
  usuarios: '<circle cx="8" cy="15" r="5"/><path d="M11.5 11.5 20 3M16 7l3 3"/>',
  externo: '<path d="M7 17 17 7M9 7h8v8"/>',
  hecho: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
};
export type Icon = keyof typeof ICONS;
/** Icono de trazo, siempre al lado de un texto que dice lo mismo. */
export const icon = (name: Icon): string => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

/** Barritas del avance: las hechas, del color de la marca. Son decorativas: el paso también está escrito. */
export const bars = (total: number, done: number): string => `<div class="bars" aria-hidden="true">${Array.from({ length: total }, (_, i) => `<i${i < done ? ' class="on"' : ''}></i>`).join('')}</div>`;

// ── Estado de un consentimiento ─────────────────────────────────────────────

export const STATUS_LABELS: Record<ConsentStatus, string> = {
  pendiente: 'Por comprobar', aplazado: 'Aplazado', listo: 'Se puede empezar', en_curso: 'Quedan sesiones',
  terminado: 'Terminado', revocado: 'Revocado', anulado: 'Anulado',
};
const STATUS_TONE: Record<ConsentStatus, '' | 'info' | 'ok' | 'warn' | 'bad'> = {
  pendiente: '', aplazado: 'warn', listo: 'info', en_curso: 'info', terminado: 'ok', revocado: 'bad', anulado: 'bad',
};
export const statusBadge = (status: ConsentStatus): string => `<span class="badge ${STATUS_TONE[status]}" data-status="${status}">${STATUS_LABELS[status]}</span>`;

// ── Formularios ─────────────────────────────────────────────────────────────

export interface FieldOptions {
  /** Nombre en las claves de error, si no es el del campo. */
  field?: string;
  /** Identificador en la página, si la misma clave sale en varios sitios. */
  id?: string;
  help?: string;
  error?: string | undefined;
  optional?: string;
  cls?: string;
}

/**
 * Campo con su etiqueta, su ayuda y su error, unidos para los lectores de pantalla.
 * `control` recibe los atributos que tiene que llevar el campo.
 */
export function field(name: string, label: string, control: (attrs: string) => string, o: FieldOptions = {}): string {
  const key = o.field ?? name;
  const id = o.id ?? key;
  const describedby = [...(o.help ? [`${id}-help`] : []), `${id}-error`].join(' ');
  const attrs = `id="${esc(id)}" name="${esc(name)}" aria-describedby="${esc(describedby)}"${o.error ? ' aria-invalid="true"' : ''}`;
  return `<div class="field ${o.cls ?? ''}" data-field="${esc(key)}">
<label for="${esc(id)}">${esc(label)}${o.optional ? ` <small>(${esc(o.optional)})</small>` : ''}</label>
${o.help ? `<p class="help" id="${esc(id)}-help">${esc(o.help)}</p>` : ''}${control(attrs)}
${errorLine(id, o.error)}</div>`;
}

export const errorLine = (id: string, error?: string): string => `<p class="error" id="${esc(id)}-error"${error ? '' : ' hidden'}>${esc(error ?? '')}</p>`;

export const input = (extra = '', value: unknown = ''): ((attrs: string) => string) => (attrs) => `<input ${attrs} ${extra} value="${esc(value)}">`;
export const textarea = (extra = '', value: unknown = ''): ((attrs: string) => string) => (attrs) => `<textarea ${attrs} ${extra}>${esc(value)}</textarea>`;
export const select = (options: Array<[value: string, label: string]>, value = '', empty: string | null = null): ((attrs: string) => string) => (attrs) =>
  `<select ${attrs}>${empty !== null ? `<option value="">${esc(empty)}</option>` : ''}${options.map(([v, l]) => `<option value="${esc(v)}"${v === value ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;

export interface CheckOptions extends FieldOptions {
  value?: string;
  checked?: boolean;
  required?: boolean;
}

/** Casilla con su texto (ya escapado). */
export function checkbox(name: string, labelHtml: string, o: CheckOptions = {}): string {
  const key = o.field ?? name;
  const id = o.id ?? key;
  return `<div class="field check ${o.cls ?? ''}" data-field="${esc(key)}">
<label><input type="checkbox" id="${esc(id)}" name="${esc(name)}"${o.value ? ` value="${esc(o.value)}"` : ''}${o.checked ? ' checked' : ''} aria-describedby="${esc(id)}-error"${o.error ? ' aria-invalid="true"' : ''}><span>${labelHtml}${o.help ? `<small>${esc(o.help)}</small>` : ''}</span></label>
${errorLine(id, o.error)}</div>`;
}

/** Marca de un estudio: su logo o, si no tiene, el nombre escrito. `plate`: el logo se hizo para fondo claro. */
export function brandMark(logo: string | null, name: string, plate = false): string {
  return logo ? `<img src="${esc(logo)}" alt="${esc(name)}"${plate ? ' class="plate"' : ''}>` : `<b>${esc(name)}</b>`;
}

/** Referencia de un consentimiento, para que se pueda leer en voz alta. */
export const refText = (id: string): string => reference(id);

export const studioTitle = (title: string, studio: Pick<Studio, 'name'>): string => `${title}. ${studio.name}`;

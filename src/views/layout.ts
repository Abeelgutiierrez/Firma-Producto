// Lo común a todas las páginas: cabecera del documento, la línea de la marca y los campos de formulario.
import { reference } from '../domain/record.js';
import type { ConsentStatus, Studio } from '../domain/types.js';
import { esc } from '../domain/util.js';
import { HEX_RE, inkFor } from '../profile/color.js';
import { accentVars } from '../profile/theme.js';
import type { BusinessProfile, Lang, Theme } from '../profile/types.js';

export interface PageOptions {
  profile: BusinessProfile;
  title: string;
  body: string;
  lang?: Lang;
  /** Color del estudio, si no es el del perfil. */
  accent?: string | undefined;
  bodyClass?: string;
  /** Página pública: el navegador del móvil toma el color de la cabecera. */
  open?: boolean;
  /** Ficheros de public/ que necesita la página. */
  scripts?: string[];
  head?: string;
}

const favicon = (color: string, line = inkFor(color)): string => `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><rect width='32' height='32' rx='6' fill='${color}'/><path d='M6 21c3-11 7-12 8-6s2 6 5 1 4-3 7 2' stroke='${line}' stroke-width='2.6' fill='none' stroke-linecap='round'/></svg>`)}`;

export function page({ profile, title, body, lang = 'es', accent, bodyClass = '', open = false, scripts = [], head = '' }: PageOptions): string {
  const { theme } = profile.brand;
  const own = accent && HEX_RE.test(accent) && accent.toLowerCase() !== theme.colors.accent.toLowerCase() ? accent : null;
  const style = own ? ` style="${Object.entries(accentVars(own, theme)).map(([k, v]) => `${k}:${v}`).join(';')}"` : '';
  return `<!doctype html>
<html lang="${lang}"${style}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="${(open && theme.header?.paper) || theme.colors.paper}">
<meta name="robots" content="noindex">
<title>${esc(title)}</title>
<link rel="icon" href="${own || !theme.header ? favicon(own ?? theme.colors.accent) : favicon(theme.header.paper, theme.header.accent)}">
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

const STROKES: Record<Theme['stroke'], string> = {
  recta: 'M0 10H1000',
  onda: 'M0 11C70 11 90 2 170 3S270 17 350 17S470 4 560 4S660 16 740 16S870 6 1000 9',
};
/** En la portada la línea cruza toda la pantalla y es mucho más alta: menos ondas y más largas. */
const COVER_WAVE = 'M0 15C110 16 150 2 290 2S470 19 640 18S850 7 1000 9';

/**
 * La línea de la marca. En el formulario avanza con los pasos y al final es donde se firma: `percent` dice hasta
 * dónde está dibujada. Es decorativa: el paso también está escrito.
 */
export function stroke(theme: Theme, percent: number, cover = false): string {
  const d = cover && theme.stroke === 'onda' ? COVER_WAVE : STROKES[theme.stroke];
  const svg = (c: string): string => `<svg class="${c}" viewBox="0 0 1000 20" preserveAspectRatio="none"><path d="${d}" vector-effect="non-scaling-stroke"/></svg>`;
  return `<div class="stroke${cover ? ' draw' : ''}" style="--done:${percent}%" aria-hidden="true">${svg('stroke-base')}<span class="light">${svg('stroke-ink')}</span></div>`;
}

// ── Estado de un consentimiento: la misma línea, con tres puntos (firmado, comprobado, terminado) ──────────

export const STATUS_LABELS: Record<ConsentStatus, string> = {
  pendiente: 'Por comprobar', aplazado: 'Aplazado', listo: 'Se puede empezar', en_curso: 'Quedan sesiones',
  terminado: 'Terminado', revocado: 'Revocado', anulado: 'Anulado',
};
/** Cuántos de los tres puntos están hechos. */
const PROGRESS: Record<ConsentStatus, number> = { pendiente: 1, aplazado: 1, listo: 2, en_curso: 2, terminado: 3, revocado: 0, anulado: 0 };

export function statusLine(status: ConsentStatus): string {
  const done = PROGRESS[status];
  const cut = done === 0;
  const dots = [6, 32, 58].map((x, i) => `<circle cx="${x}" cy="7" r="4" class="${i < done ? 'on' : ''}"/>`).join('');
  const track = cut
    ? '<path class="off" d="M6 7H58"/><path class="cut" d="M27 2l10 10M37 2l-10 10"/>'
    : `<path class="off" d="M6 7H58"/><path class="on" d="M6 7H${[6, 6, 32, 58][done] ?? 6}"/>${status === 'en_curso' ? '<path class="on half" d="M32 7H45"/>' : ''}${dots}`;
  return `<span class="status" data-status="${status}"><svg viewBox="0 0 64 14" aria-hidden="true">${track}</svg>${STATUS_LABELS[status]}</span>`;
}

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

/** Marca de un estudio: su logo o, si no tiene, el nombre escrito. */
export function brandMark(logo: string | null, name: string, plate = false): string {
  return logo ? `<img src="${esc(logo)}" alt="${esc(name)}"${plate ? ' class="plate"' : ''}>` : `<b>${esc(name)}</b>`;
}

/** Referencia de un consentimiento, para que se pueda leer en voz alta. */
export const refText = (id: string): string => reference(id);

export const studioTitle = (title: string, studio: Pick<Studio, 'name'>): string => `${title}. ${studio.name}`;

// Hoja de estilos del negocio (/tema.css): colores, tipografías y trazo, sacados del perfil. Se genera al arrancar.
// El resto del diseño está en public/styles.css y solo usa estas variables.
import { inkFor, mix, readable } from './color.js';
import type { BusinessProfile, FontFamily, HeaderTheme, Theme } from './types.js';

/** Variables que dependen del color de marca. Un estudio puede cambiarlo en Ajustes. */
export function accentVars(accent: string, theme: Theme): Record<string, string> {
  return {
    '--accent': accent,
    '--accent-ink': inkFor(accent),
    // El mismo color, legible como texto sobre el papel (enlaces, avisos).
    '--accent-text': readable(accent, theme.colors.paper),
  };
}

const quoted = (name: string): string => `"${name.replace(/["\\]/g, '')}"`;
/** Los ficheros del negocio están en negocio/marca/; los que empiezan por «/» son de la plantilla. */
const fontUrl = (src: string): string => (src.startsWith('/') ? src : `/marca/${encodeURI(src)}`);
const stack = (f: FontFamily): string => (f.files.length ? `${quoted(f.name)}, ${f.fallback}` : f.fallback);

function faces(families: FontFamily[]): string {
  const seen = new Set<string>();
  return families.filter((f) => !seen.has(f.name) && seen.add(f.name)).flatMap((f) => f.files.map((file) =>
    `@font-face { font-family: ${quoted(f.name)}; src: url("${fontUrl(file.src)}") format("woff2"); font-weight: ${file.weight}; font-style: ${file.style ?? 'normal'}; font-display: swap;${file.unicodeRange ? ` unicode-range: ${file.unicodeRange};` : ''} }`)).join('\n');
}

const block = (selector: string, vars: Record<string, string>): string => `${selector} {\n${Object.entries(vars).map(([k, v]) => `  ${k}: ${v};`).join('\n')}\n}\n`;

/** La cabecera y la portada cambian las mismas variables, solo dentro de `.band`. */
function headerVars({ paper, ink, soft, accent, glow }: HeaderTheme): Record<string, string> {
  return {
    '--paper': paper, '--ink': ink, '--soft': soft, '--line': mix(ink, paper, 0.25), '--field': mix(ink, paper, 0.45),
    '--accent': accent, '--accent-ink': inkFor(accent), '--accent-text': readable(accent, paper),
    '--button': ink, '--button-ink': readable(paper, ink),
    ...(glow ? { '--glow': `drop-shadow(0 0 3px ${glow}) drop-shadow(0 0 12px ${glow}) drop-shadow(0 0 44px ${glow}80)` } : {}),
  };
}

export function themeCss(profile: BusinessProfile): string {
  const { theme } = profile.brand;
  const { colors, fonts, header } = theme;
  const button = colors.button ?? colors.ink;
  const thin = theme.displayWeight < 600;
  const vars: Record<string, string> = {
    '--paper': colors.paper, '--surface': colors.surface, '--ink': colors.ink, '--soft': colors.soft, '--line': colors.line,
    // Borde de los campos: 3:1 sobre el papel, para que se vea dónde se escribe (WCAG 1.4.11).
    '--field': mix(colors.ink, colors.paper, 0.55),
    ...accentVars(colors.accent, theme),
    '--button': button, '--button-ink': inkFor(button),
    '--text-font': stack(fonts.text), '--display-font': stack(fonts.display),
    '--display-weight': String(theme.displayWeight), '--display-tracking': theme.displayTracking, '--display-stroke': theme.displayStroke ?? '0',
    // Una letra fina necesita más cuerpo para leerse igual.
    '--mark-size': thin ? '1.625rem' : '1.1875rem',
    '--cover-size': thin ? 'clamp(3rem, 1.5rem + 6vw, 6.25rem)' : 'clamp(2.5rem, 1.5rem + 5vw, 5rem)',
    '--cover-stroke': theme.stroke === 'onda' ? 'clamp(64px, 11vw, 140px)' : '28px',
    '--corner': theme.corner,
    // Si la cabecera lleva otro color: aire debajo y lo que va detrás del logo que suba el estudio.
    '--band-space': header ? '14px' : '0px', '--plate': colors.paper,
  };
  return `/* Generado a partir de negocio/perfil.ts */\n${faces([fonts.text, fonts.display])}\n${block(':root', vars)}${header ? block('.band', headerVars(header)) : ''}`;
}

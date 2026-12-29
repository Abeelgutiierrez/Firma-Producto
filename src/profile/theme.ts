// Hoja de estilos del negocio (/tema.css): colores y tipografías sacados del perfil. Se genera al arrancar.
// El resto del diseño está en public/styles.css y solo usa estas variables.
import { inkFor, mix, readable } from './color.js';
import type { BusinessProfile, FontFamily, Theme } from './types.js';

/** Variables del color de la marca. Un estudio puede cambiarlo en Ajustes. */
export function brandVars(brand: string, theme: Theme): Record<string, string> {
  const ink = inkFor(brand);
  return {
    '--brand': brand,
    '--brand-ink': ink,
    '--brand-soft': readable(mix(ink, brand, 0.72), brand),
    // El mismo color sobre una tarjeta: los pasos hechos y lo que está elegido tienen que distinguirse (WCAG 1.4.11).
    '--brand-mark': readable(brand, theme.colors.surface, 3),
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

export function themeCss(profile: BusinessProfile): string {
  const { theme } = profile.brand;
  const { colors, fonts } = theme;
  const vars: Record<string, string> = {
    '--paper': colors.paper, '--surface': colors.surface, '--ink': colors.ink, '--soft': colors.soft, '--line': colors.line,
    // Borde de los campos: 3:1 sobre la tarjeta, para que se vea dónde se escribe (WCAG 1.4.11).
    '--field': readable(colors.line, colors.surface, 3),
    ...brandVars(colors.brand, theme),
    '--accent': colors.accent,
    // El mismo color, legible como texto y como fondo de un texto blanco.
    '--accent-text': readable(readable(colors.accent, colors.paper), '#ffffff'),
    // Lo mismo sobre negro, para la tarjeta destacada y la portada.
    '--accent-dark': readable(colors.accent, '#0b0b0d', 7),
    '--text-font': stack(fonts.text), '--display-font': stack(fonts.display),
    '--display-weight': String(theme.displayWeight), '--display-tracking': theme.displayTracking,
    '--corner': theme.corner,
  };
  return `/* Generado a partir de negocio/perfil.ts */\n${faces([fonts.text, fonts.display])}\n:root {\n${Object.entries(vars).map(([k, v]) => `  ${k}: ${v};`).join('\n')}\n}\n`;
}

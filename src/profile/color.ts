// Colores de marca con contraste suficiente (WCAG 2.2, AA): ningún negocio puede dejar un texto ilegible por su color.

export const HEX_RE = /^#[0-9a-f]{6}$/i;

const channels = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];

function luminance(hex: string): number {
  const [r, g, b] = channels(hex).map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Contraste entre dos colores, de 1 a 21. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Blanco o negro, lo que mejor se lea sobre ese color. */
export function inkFor(color: string): string {
  return contrast(color, '#ffffff') >= contrast(color, '#111111') ? '#ffffff' : '#111111';
}

/** El color, oscurecido o aclarado lo justo para que se lea como texto sobre ese fondo. */
export function readable(color: string, background: string, min = 4.5): string {
  if (contrast(color, background) >= min) return color.toLowerCase();
  const target = luminance(background) > 0.18 ? 0 : 255;
  const from = channels(color);
  for (let t = 0.05; t < 1; t += 0.05) {
    const mixed = '#' + from.map((v) => Math.round(v + (target - v) * t).toString(16).padStart(2, '0')).join('');
    if (contrast(mixed, background) >= min) return mixed;
  }
  return target ? '#ffffff' : '#000000';
}

/** Mezcla de dos colores: `part` del primero y el resto del segundo. */
export function mix(a: string, b: string, part: number): string {
  const [x, y] = [channels(a), channels(b)];
  return '#' + x.map((v, i) => Math.round(v * part + (y[i] as number) * (1 - part)).toString(16).padStart(2, '0')).join('');
}

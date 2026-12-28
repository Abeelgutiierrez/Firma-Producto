// Las firmas se guardan como trazos vectoriales: { w, h, strokes: [[[x, y], ...], ...] }.
// Así se dibujan nítidas tanto en pantalla (SVG) como en el PDF.
import type { Signature } from './types.js';

/** Qué le pasa a una firma: clave del mensaje en i18n (`errors`), o null si es válida. */
export type SignatureProblem = 'signature' | 'signatureShort' | 'signatureBad';

/**
 * Solo se guardan las posiciones del trazo, nunca la presión ni la velocidad: serían datos biométricos
 * (RGPD, art. 9; Dictamen 1/2022 del CTPD de Andalucía) y no hacen falta.
 */
export function signatureProblem(sig: unknown): SignatureProblem | null {
  if (!sig || typeof sig !== 'object') return 'signature';
  const s = sig as { w?: unknown; h?: unknown; strokes?: unknown };
  const w = Number(s.w);
  const h = Number(s.h);
  if (!(w > 0 && h > 0 && w < 10000 && h < 10000) || !Array.isArray(s.strokes) || s.strokes.length > 200) return 'signatureBad';
  let points = 0;
  let length = 0;
  for (const stroke of s.strokes as unknown[]) {
    if (!Array.isArray(stroke)) return 'signatureBad';
    for (let i = 0; i < stroke.length; i++) {
      const p: unknown = stroke[i];
      if (!Array.isArray(p) || p.length !== 2 || !p.every((n) => typeof n === 'number' && Math.abs(n) < 20000)) return 'signatureBad';
      if (i > 0) {
        const prev = stroke[i - 1] as [number, number];
        length += Math.hypot(p[0] - prev[0], p[1] - prev[1]);
      }
    }
    points += stroke.length;
  }
  if (points > 20000) return 'signatureBad';
  if (!points) return 'signature';
  // Un mínimo de trazo para que no valga un toque suelto.
  return length < Math.min(w, h) * 0.6 ? 'signatureShort' : null;
}

/** Redondea a un decimal y quita trazos vacíos. Solo para firmas ya validadas. */
export function normalizeSignature(sig: Signature): Signature {
  const r = (n: number): number => Math.round(n * 10) / 10;
  return {
    w: r(Number(sig.w)),
    h: r(Number(sig.h)),
    strokes: sig.strokes.filter((s) => s.length).map((s) => s.map(([x, y]) => [r(x), r(y)] as [number, number])),
  };
}

/** Curvas cuadráticas por puntos medios para un trazo suave. */
export function signaturePath(sig: Signature, scale = 1, offsetX = 0, offsetY = 0): string {
  const f = (n: number): string => (Math.round(n * 100) / 100).toString();
  let d = '';
  for (const stroke of sig.strokes) {
    const pts = stroke.map(([x, y]) => [x * scale + offsetX, y * scale + offsetY] as [number, number]);
    const first = pts[0];
    if (!first) continue;
    if (pts.length === 1) {
      const [x, y] = first;
      d += `M${f(x)} ${f(y)}L${f(x + 0.5)} ${f(y + 0.5)}`;
      continue;
    }
    d += `M${f(first[0])} ${f(first[1])}`;
    for (let i = 1; i < pts.length - 1; i++) {
      const cur = pts[i] as [number, number];
      const next = pts[i + 1] as [number, number];
      d += `Q${f(cur[0])} ${f(cur[1])} ${f((cur[0] + next[0]) / 2)} ${f((cur[1] + next[1]) / 2)}`;
    }
    const last = pts[pts.length - 1] as [number, number];
    d += `L${f(last[0])} ${f(last[1])}`;
  }
  return d;
}

export function signatureSvg(sig: Signature | null | undefined, { color = 'currentColor', width = 2.4 } = {}): string {
  if (!sig) return '';
  // El área visible incluye el lienzo y cualquier trazo que se haya salido de él.
  const pts = sig.strokes.flat();
  const minX = Math.min(0, ...pts.map((p) => p[0])) - 4;
  const minY = Math.min(0, ...pts.map((p) => p[1])) - 4;
  const maxX = Math.max(sig.w, ...pts.map((p) => p[0])) + 4;
  const maxY = Math.max(sig.h, ...pts.map((p) => p[1])) + 4;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${minX} ${minY} ${maxX - minX} ${maxY - minY}" class="sig-svg" role="img" aria-label="Firma"><path d="${signaturePath(sig)}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}

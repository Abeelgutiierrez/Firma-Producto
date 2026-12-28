// Idiomas de lo que ve el cliente. El panel del estudio está solo en castellano.
import type { Lang } from '../profile/types.js';
import { ca } from './ca.js';
import { es } from './es.js';
import type { Dict } from './es.js';

export type { Dict } from './es.js';

const DICTS: Record<Lang, Dict> = { es, ca };
export const dict = (lang: Lang): Dict => DICTS[lang];

/**
 * Idioma de una petición: el elegido (?lang=), el de la visita anterior (cookie) o el del navegador,
 * siempre entre los que ofrece el negocio. Si no hay ninguno, el primero del perfil.
 */
export function pickLang(offered: readonly Lang[], wanted: Array<string | null | undefined>, acceptLanguage = ''): Lang {
  const browser = acceptLanguage.split(',').map((x) => x.trim().slice(0, 2).toLowerCase());
  for (const w of [...wanted, ...browser]) if (w && offered.includes(w as Lang)) return w as Lang;
  return offered[0] ?? 'es';
}

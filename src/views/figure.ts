// La figura en la que se señala la zona: un cuerpo (de frente y de espaldas) o una cara, hechos con los trazos redondos del logo de ANAX.
// Es un atajo: lo que cuenta es lo escrito en el campo de la zona, que se puede rellenar sin ella. En el panel enseña de un vistazo dónde es.
import { esc } from '../domain/util.js';
import { tr } from '../profile/types.js';
import type { FigureKey, Lang, Text } from '../profile/types.js';

/** Un trozo: nombre, trazo y grosor. Con `gender` (el de la palabra en castellano y en catalán), el trazo es el de su izquierda y se repite en espejo. */
interface Part { name: Text; d: number[]; w: number; gender?: string }
interface View { label: Text; parts: Part[]; base?: Array<{ d: string; w: number }> }

const p = (es: string, ca: string, d: number[], w: number, gender?: string): Part => ({ name: { es, ca }, d, w, ...(gender ? { gender } : {}) });

/** x crece hacia la izquierda de la persona: de frente queda a la derecha de quien mira. */
const FRONT: View = {
  label: { es: 'De frente', ca: 'De cara' },
  parts: [
    p('Cabeza', 'Cap', [100, 28, 100, 38], 34), p('Cuello', 'Coll', [94, 66, 106, 66], 12),
    p('Pecho', 'Pit', [86, 100, 114, 100], 42), p('Abdomen', 'Abdomen', [95, 144, 105, 144], 34), p('Costillas', 'Costelles', [134, 134, 130, 152], 13, 'FF'), p('Cadera', 'Maluc', [115, 184, 120, 186], 28, 'fm'),
    p('Hombro', 'Espatlla', [146, 90, 147, 94], 24, 'mf'), p('Brazo', 'Braç', [152, 114, 157, 142], 19, 'mm'), p('Antebrazo', 'Avantbraç', [161, 162, 167, 194], 17, 'mm'),
    p('Muñeca', 'Canell', [169, 209, 170, 212], 13, 'fm'), p('Mano', 'Mà', [173, 227, 176, 242], 17, 'ff'),
    p('Muslo', 'Cuixa', [119, 220, 118, 272], 28, 'mf'), p('Rodilla', 'Genoll', [118, 298, 118, 300], 22, 'fm'), p('Espinilla', 'Canyella', [118, 324, 117, 366], 20, 'ff'), p('Pie', 'Peu', [118, 388, 126, 392], 16, 'mm'),
  ],
};
const BACK: View = {
  label: { es: 'De espaldas', ca: 'D’esquena' },
  parts: [
    p('Cabeza', 'Cap', [100, 28, 100, 38], 34), p('Nuca', 'Clatell', [94, 66, 106, 66], 12),
    p('Espalda alta', 'Part alta de l’esquena', [87, 101, 113, 101], 44), p('Zona lumbar', 'Zona lumbar', [90, 147, 110, 147], 40), p('Glúteo', 'Gluti', [116, 190, 118, 192], 32, 'mm'),
    p('Hombro', 'Espatlla', [146, 90, 147, 94], 24, 'mf'), p('Brazo', 'Braç', [152, 114, 156, 134], 19, 'mm'), p('Codo', 'Colze', [159, 153, 159, 155], 16, 'mm'), p('Antebrazo', 'Avantbraç', [162, 171, 167, 194], 17, 'mm'),
    p('Muñeca', 'Canell', [169, 209, 170, 212], 13, 'fm'), p('Mano', 'Mà', [173, 227, 176, 242], 17, 'ff'),
    p('Muslo ~ por detrás', 'Cuixa ~ per darrere', [119, 228, 118, 286], 28, 'mf'), p('Gemelo', 'Bessó', [118, 316, 117, 344], 24, 'mm'), p('Tobillo', 'Turmell', [117, 368, 117, 371], 16, 'mm'), p('Pie', 'Peu', [118, 389, 124, 392], 16, 'mm'),
  ],
};
/** Cráneo, mandíbula, cuello y orejas. */
const HEAD = [{ d: 'M100 200V290', w: 58 }, { d: 'M30 122L34 146M170 122L166 146', w: 20 }, { d: 'M100 92V146', w: 132 }, { d: 'M100 150V196', w: 104 }];
const FACE: View = {
  label: { es: 'Cara', ca: 'Cara' }, base: [...HEAD, { d: 'M100 138V158M94 160H106', w: 9 }],
  parts: [
    p('Cuero cabelludo', 'Cuir cabellut', [70, 44, 130, 44], 44), p('Cejas', 'Celles', [116, 95, 144, 99], 10), p('Ojos', 'Ulls', [122, 124, 138, 124], 14), p('Labios', 'Llavis', [84, 196, 116, 196], 18),
  ],
};
const JEWEL: View = {
  label: { es: 'Cara', ca: 'Cara' }, base: [{ d: 'M100 200V214', w: 58 }, ...HEAD.slice(1), { d: 'M72 316H128', w: 88 }],
  parts: [
    p('Oreja', 'Orella', [171, 120, 167, 148], 20, 'ff'), p('Ceja', 'Cella', [116, 95, 144, 99], 10, 'ff'), p('Nariz', 'Nas', [100, 138, 100, 162], 18), p('Labio', 'Llavi', [84, 196, 116, 196], 18), p('Ombligo', 'Melic', [100, 322, 100, 326], 16),
  ],
};
/** Las cejas y los ojos van de dos en dos: se eligen juntos. */
const PAIRS = new Set(['Cejas', 'Ojos']);
const FIGURES: Record<FigureKey, View[]> = { cuerpo: [FRONT, BACK], cara: [FACE], joyas: [JEWEL] };

/** «izquierdo», «esquerra»… según el género de la palabra; en mayúscula, plural. */
const SIDES: Record<Lang, Record<'left' | 'right', Record<string, string>>> = {
  es: { left: { m: 'izquierdo', f: 'izquierda', F: 'izquierdas' }, right: { m: 'derecho', f: 'derecha', F: 'derechas' } },
  ca: { left: { m: 'esquerre', f: 'esquerra', F: 'esquerres' }, right: { m: 'dret', f: 'dreta', F: 'dretes' } },
};
function named(part: Part, side: 'left' | 'right' | null, lang: Lang): string {
  const name = tr(part.name, lang);
  if (!side || !part.gender) return name;
  const word = SIDES[lang][side][part.gender[lang === 'es' ? 0 : 1] ?? ''] ?? '';
  return name.includes('~') ? name.replace('~', word) : `${name} ${word}`;
}

interface Shape { name: string; also: string[]; d: string; w: number }
const line = (d: number[], mirror = false): string => { const [a = 0, b = 0, c = 0, e = 0] = d; return `M${mirror ? 200 - a : a} ${b}L${mirror ? 200 - c : c} ${e}`; };

/** De espaldas, la izquierda de la persona es la de quien mira. */
function shapes(view: View, lang: Lang): Shape[] {
  const flip = view === BACK;
  return view.parts.flatMap((part): Shape[] => {
    const one = (side: 'left' | 'right' | null, d: string): Shape => ({ name: named(part, side, lang), also: (['es', 'ca'] as const).map((l) => named(part, side, l)), d, w: part.w });
    if (PAIRS.has(part.name.es)) return [one(null, line(part.d) + line(part.d, true))];
    if (!part.gender) return [one(null, line(part.d))];
    return [one('left', line(part.d, flip)), one('right', line(part.d, !flip))];
  });
}

const plain = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]+/g, ' ').trim();
/** Lo escrito nombra esta parte, en cualquiera de los dos idiomas: «Hélix de la oreja izquierda». */
const says = (zone: string, s: Shape): boolean => s.also.some((n) => ` ${plain(zone)} `.includes(` ${plain(n)} `));

const svg = (view: View, list: Shape[], on: (s: Shape) => boolean, crop: string, parts: boolean): string =>
  `<svg class="figure" viewBox="${crop}" aria-hidden="true">${(view.base ?? []).map((b) => `<path class="base${b.w < 10 ? ' line' : ''}" d="${b.d}" stroke-width="${b.w}"/>`).join('')}${list.map((s) =>
    `<path d="${s.d}" stroke-width="${s.w}"${parts ? ` data-part="${esc(s.name)}"` : ''}${on(s) ? ' class="on"' : ''}/>`).join('')}</svg>`;
const crop = (view: View): string => (view.base ? (view === JEWEL ? '14 14 172 348' : '14 14 172 262') : '10 4 180 402');

/** Para señalar en el formulario. */
export function figurePicker(key: FigureKey, lang: Lang): string {
  return `<div class="picker" data-figure aria-hidden="true">${FIGURES[key].map((v) => `<figure>${svg(v, shapes(v, lang), () => false, crop(v), true)}${FIGURES[key].length > 1 ? `<figcaption>${esc(tr(v.label, lang))}</figcaption>` : ''}</figure>`).join('')}</div>`;
}

/** Cómo se llama a mano a algunas partes, en los dos idiomas. */
const ALIASES: Array<[RegExp, string]> = [[/ (lobulo|lobul|helix|tragus|cartilago|cartilag) /g, ' oreja '], [/ (omoplato|omoplat|espalda|esquena) /g, ' espalda alta ']];
const LEFT = / (izquierd|esquerr)/, RIGHT = / (derech|dret)/;

/** Zona escrita con otras palabras o sin decir el lado: «Lóbulo derecho», «Costillas». Sin lado, se marcan los dos. */
function loosely(v: View, zone: string): ((s: Shape) => boolean) | null {
  const text = ALIASES.reduce((t, [from, to]) => t.replace(from, to), ` ${plain(zone)} `);
  const parts = v.parts.filter((x) => !x.name.es.includes('~') && [tr(x.name, 'es'), tr(x.name, 'ca')].some((n) => text.includes(` ${plain(n)} `)));
  if (!parts.length) return null;
  const sides = ([['left', LEFT], ['right', RIGHT]] as const).filter(([, re]) => re.test(text)).map(([side]) => side);
  const names = new Set(parts.flatMap((x) => (x.gender && !PAIRS.has(x.name.es) ? (sides.length ? sides : ['left', 'right'] as const).map((side) => named(x, side, 'es')) : [named(x, null, 'es')])));
  return (s) => names.has(s.name);
}

/** Para enseñar en el panel dónde es. Si no se reconoce la zona, no sale nada. */
export function figureOf(key: FigureKey | undefined, zone: string): string {
  if (!key) return '';
  for (const v of FIGURES[key]) {
    const list = shapes(v, 'es');
    if (list.some((s) => says(zone, s))) return svg(v, list, (s) => says(zone, s), crop(v), false);
  }
  for (const v of FIGURES[key]) {
    const on = loosely(v, zone);
    if (on) return svg(v, shapes(v, 'es'), on, crop(v), false);
  }
  return '';
}

// Documentos de identidad. La letra del DNI y del NIE se comprueba: un número mal escrito acabaría en la ficha
// de otra persona. El pasaporte y los documentos extranjeros se aceptan tal cual: el equipo los comprueba a la vista.
import type { DocumentType } from './types.js';
import { str } from './util.js';

const LETTERS = 'TRWAGMYFPDXBNJZSQVHLCKE';

/** Mayúsculas y sin espacios, puntos ni guiones. */
export const cleanDocument = (v: unknown): string => str(v, 40).toUpperCase().replace(/[\s.\-_/]/g, '');

/** 'dni' o 'nie' si el formato y la letra son correctos; null si no. */
export function spanishDocument(doc: string): 'dni' | 'nie' | null {
  const m = /^([XYZ]?)(\d{7,8})([A-Z])$/.exec(doc);
  if (!m) return null;
  const [, prefix = '', digits = '', letter] = m;
  if (digits.length !== (prefix ? 7 : 8)) return null;
  const n = Number((prefix ? String('XYZ'.indexOf(prefix)) : '') + digits);
  return LETTERS[n % 23] === letter ? (prefix ? 'nie' : 'dni') : null;
}

/** Tipo de documento según lo que eligió la persona, o null si el número no vale. */
export function documentType(doc: string, chosen: unknown): DocumentType | null {
  const spanish = spanishDocument(doc);
  if (chosen === 'otro') return spanish ?? (/^[A-Z0-9]{5,20}$/.test(doc) ? 'otro' : null);
  return spanish;
}

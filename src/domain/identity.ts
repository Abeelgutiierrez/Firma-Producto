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

export const TAX_ID_ERROR = 'Revisa el NIF: la letra o el último número no corresponde';

/** NIF español de una persona o de una empresa, con su letra o dígito de control. Sale en los documentos que se firman. */
export function isTaxId(v: string): boolean {
  if (spanishDocument(v)) return true;
  if (/^[KLM]\d{7}[A-Z]$/.test(v)) return LETTERS[Number(v.slice(1, 8)) % 23] === v[8];
  if (!/^[ABCDEFGHJNPQRSUVW]\d{7}[\dA-J]$/.test(v)) return false;
  // Las posiciones impares se doblan y se suman sus cifras.
  const sum = [...v.slice(1, 8)].reduce((n, x, i) => n + (i % 2 ? Number(x) : Math.floor(Number(x) / 5) + (Number(x) * 2) % 10), 0);
  const control = (10 - (sum % 10)) % 10;
  return v[8] === String(control) || v[8] === 'JABCDEFGHI'[control];
}

/** Tipo de documento según lo que eligió la persona, o null si el número no vale. */
export function documentType(doc: string, chosen: unknown): DocumentType | null {
  const spanish = spanishDocument(doc);
  if (chosen === 'otro') return spanish ?? (/^[A-Z0-9]{5,20}$/.test(doc) ? 'otro' : null);
  return spanish;
}

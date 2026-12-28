// Qué se guarda cifrado y cómo se encadenan los hechos de un consentimiento (AF-9, AF-35).
// El «contexto» va autenticado con el cifrado: un dato copiado a otra fila no se puede descifrar.
import crypto from 'node:crypto';
import type { KeyRing } from '../crypto/keys.js';
import { canonicalJson } from '../domain/util.js';

export const CONTEXT = {
  /** Cuestionario de salud de los consentimientos anteriores a la versión 1.0. */
  health: (consentId: string) => `salud:${consentId}`,
  record: (consentId: string) => `copia:${consentId}`,
  event: (consentId: string, seq: number) => `hecho:${consentId}:${seq}`,
  session: (consentId: string, session: number, version: number) => `sesion:${consentId}:${session}:${version}`,
  pdf: (name: string) => `pdf:${name}`,
};

export interface EventRow {
  consentId: string;
  seq: number;
  kind: string;
  at: string;
  userId: string | null;
  userName: string;
  data: Record<string, unknown>;
  prevMac: string;
}

/** Código que ata un hecho a los anteriores. Sin la clave, que está fuera de la base, no se puede volver a calcular. */
export function eventMac(keys: KeyRing, e: EventRow, keyId = keys.current.id): string | null {
  const key = keys.macKey('hechos', keyId);
  if (!key) return null;
  return crypto.createHmac('sha256', key).update(canonicalJson({ ...e })).digest('hex');
}

export function sameMac(a: string, b: string | null): boolean {
  return b !== null && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

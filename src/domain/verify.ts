// Comprobar que un consentimiento sigue como se guardó (AF-35). Cada comprobación dice qué mira y qué ha encontrado,
// en palabras que entienda quien lleva el estudio o un inspector.
import { verifyStampedPdf } from '../stamp/pdf-stamp.js';
import type { Deps } from './consents.js';
import { hashOf } from './record.js';
import type { Consent, ConsentEvent, ConsentStatus, DocumentInfo, EventKind } from './types.js';
import { fmtDateTime, sha256 } from './util.js';

export interface IntegrityCheck {
  name: string;
  /** no_consta: no hay con qué comprobarlo (consentimientos antiguos, sello pendiente). No es un fallo. */
  result: 'bien' | 'mal' | 'no_consta';
  detail: string;
}

export interface IntegrityReport {
  ok: boolean;
  checks: IntegrityCheck[];
}

/** Estado en el que deja cada hecho a un consentimiento. */
export function statusAfter(events: ConsentEvent[]): ConsentStatus {
  const FIXED: Partial<Record<EventKind, ConsentStatus>> = { firmado: 'pendiente', comprobado: 'listo', aplazado: 'aplazado', revocado: 'revocado', anulado: 'anulado' };
  let status: ConsentStatus = 'pendiente';
  for (const e of events) status = e.kind === 'sesion' ? (e.data.quedan_sesiones === true ? 'en_curso' : 'terminado') : FIXED[e.kind] ?? status;
  return status;
}

export async function verifyConsent(deps: Pick<Deps, 'store' | 'pdfs'>, consent: Consent): Promise<IntegrityReport> {
  const checks: IntegrityCheck[] = [];
  const add = (name: string, result: IntegrityCheck['result'], detail: string): void => { checks.push({ name, result, detail }); };
  const { store, pdfs } = deps;

  // 1. Lo firmado
  if (consent.schema === 1) {
    add('Datos firmados', 'no_consta', 'Se firmó antes de la versión 1.0: entonces se guardaba la huella, pero no la copia con la que volver a calcularla.');
  } else {
    const signed = await store.signedRecord(consent).catch(() => null);
    const recordOk = typeof signed?.text === 'string' && hashOf(signed.text) === consent.signHash;
    add('Datos firmados', recordOk ? 'bien' : 'mal', recordOk
      ? 'La copia de lo que leyó, contestó y firmó coincide con su huella SHA-256.'
      : 'La copia de lo firmado falta o no coincide con su huella.');
  }

  // 2. Los hechos: van encadenados con una clave que no está en la base de datos
  const events = await store.eventsOf(consent.id).catch(() => null);
  const broken = events ? await store.brokenEvent(consent.id) : 1;
  const first = events?.[0];
  const missing = consent.schema === 2 && first?.kind !== 'firmado';
  if (broken !== null || missing) add('Historial', 'mal', broken === null ? 'Falta el primer hecho, el de la firma.' : `El hecho número ${broken} se ha cambiado, falta o está fuera de orden.`);
  else if (!events?.length) add('Historial', 'no_consta', 'Todavía no hay hechos anotados.');
  else {
    const hashMatches = consent.schema === 1 || first?.data.huella_datos === consent.signHash;
    const statusMatches = consent.schema === 1 || statusAfter(events) === consent.status;
    if (!hashMatches) add('Historial', 'mal', 'La huella anotada al firmar no es la del consentimiento.');
    else if (!statusMatches) add('Historial', 'mal', 'El estado del consentimiento no es el que dejan sus hechos: puede faltar alguno al final.');
    else add('Historial', 'bien', `Los ${events.length} hechos anotados están completos, en orden y sin cambios.`);
  }

  // 3. Los documentos, uno a uno: que se puedan abrir y que su huella sea la que se anotó en el historial
  const noted = new Map<string, string>();
  for (const e of events ?? []) if (typeof e.data.documento === 'string' && typeof e.data.huella_documento === 'string') noted.set(e.data.documento, e.data.huella_documento);
  const docs = await pdfs.list(consent.id);
  const stored = new Map<string, Buffer>();
  const read = async (d: DocumentInfo): Promise<boolean> => {
    const doc = await pdfs.get(consent.id, d.name).catch(() => null);
    if (!doc) return false;
    stored.set(d.name, doc.bytes);
    const hash = sha256(doc.bytes);
    return (d.sha256 === null || d.sha256 === hash) && (!noted.has(d.name) || noted.get(d.name) === hash);
  };
  const LABEL = { firmado: 'PDF firmado', sellado: 'PDF con sello de tiempo', justificante: 'Justificante' } as const;
  for (const d of docs) {
    const ok = await read(d);
    const name = d.kind === 'justificante' ? `${LABEL.justificante} de la sesión ${d.session ?? ''}${(d.version ?? 1) > 1 ? ` (versión ${d.version})` : ''}`
      : consent.schema === 1 ? `${LABEL[d.kind]}, versión ${d.version ?? 1}` : LABEL[d.kind];
    if (!ok) add(name, 'mal', 'El documento guardado se ha cambiado.');
    // Quitar los últimos hechos no rompe la cadena, pero deja documentos que nadie anotó.
    else if (consent.schema === 2 && events && !noted.has(d.name)) add(name, 'mal', 'No está anotado en el historial: falta el hecho con el que se guardó.');
    else if (d.sha256 === null && !noted.has(d.name)) add(name, 'no_consta', 'Se puede abrir, pero no se guardó su huella.');
    else add(name, 'bien', 'Coincide con su huella SHA-256.');
  }
  for (const name of noted.keys()) if (!docs.some((d) => d.name === name)) add('Documento perdido', 'mal', `Falta ${name}, que está anotado en el historial.`);
  if (!docs.some((d) => d.kind !== 'justificante')) add(LABEL.firmado, 'mal', 'No está. Un documento perdido no se vuelve a generar: hay que recuperarlo de una copia de seguridad.');

  // 4. El sello de tiempo: prueba, sin fiarse de este programa, de que el PDF ya existía en ese momento
  const sealed = docs.find((d) => d.kind === 'sellado');
  const original = docs.find((d) => d.kind === 'firmado');
  const sealedBytes = sealed && stored.get(sealed.name);
  if (sealedBytes) {
    const stamp = verifyStampedPdf(sealedBytes, original ? stored.get(original.name) : undefined);
    add('Sello de tiempo', stamp.ok ? 'bien' : 'mal', stamp.ok ? `${stamp.authority} certifica que el documento existía el ${fmtDateTime(stamp.time)}.` : stamp.reason);
  } else if (consent.schema === 2) {
    const state = await store.stampOf(consent.id);
    add('Sello de tiempo', 'no_consta', state ? 'Pendiente: se volverá a intentar solo.' : 'Este documento no lleva sello de tiempo.');
  }
  return { ok: checks.every((c) => c.result !== 'mal'), checks };
}

// Lógica de negocio: validar y registrar un consentimiento firmado, y su anexo de tintas.
import { renderAndStore } from '../pdf/pdf.js';
import type { PdfStorage, Store } from '../storage/store.js';
import { CONSENT_VERSION, HEALTH_QUESTIONS, declarations, infoDocument, isServiceKey } from './content.js';
import { normalizeSignature, validateSignature } from './signature.js';
import type { Annex, Checks, Client, Consent, HealthAnswers, Ink, MinorData, ServiceKey, Signature, Studio } from './types.js';
import { ageOn, canonicalJson, id, sha256, str } from './util.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const DNI_RE = /^[0-9XYZxyz][0-9]{7}[A-Za-z]$|^[A-Za-z0-9]{6,12}$/;

export type FormErrors = Record<string, string>;

/** Datos personales y del servicio tal como llegan del formulario, ya limpios. */
export interface ConsentFormData {
  firstName: string;
  lastName: string;
  dni: string;
  birthDate: string;
  email: string;
  phone: string;
  address: string;
  service: string;
  zone: string;
  description: string;
  artist: string;
  healthNotes: string;
}

export interface Validation {
  errors: FormErrors;
  data: ConsentFormData;
  health: HealthAnswers;
  checks: Checks;
  minor: MinorData | null;
  age: number | null;
}

type Body = Record<string, unknown>;
const obj = (v: unknown): Body => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Body) : {});
const cleanDni = (v: unknown): string => str(v, 20).toUpperCase().replace(/[\s-]/g, '');

export function validateConsent(studio: Pick<Studio, 'services'>, rawBody: unknown, now = new Date()): Validation {
  const body = obj(rawBody);
  const errors: FormErrors = {};
  const data: ConsentFormData = {
    firstName: str(body.firstName, 80),
    lastName: str(body.lastName, 120),
    dni: cleanDni(body.dni),
    birthDate: str(body.birthDate, 10),
    email: str(body.email, 160).toLowerCase(),
    phone: str(body.phone, 30),
    address: str(body.address, 200),
    service: str(body.service, 40),
    zone: str(body.zone, 120),
    description: str(body.description, 600),
    artist: str(body.artist, 80),
    healthNotes: str(body.healthNotes, 1000),
  };
  if (!data.firstName) errors.firstName = 'Indica tu nombre';
  if (!data.lastName) errors.lastName = 'Indica tus apellidos';
  if (!DNI_RE.test(data.dni)) errors.dni = 'Documento no válido';
  if (data.email && !EMAIL_RE.test(data.email)) errors.email = 'Correo no válido';
  if (!data.phone || data.phone.replace(/\D/g, '').length < 9) errors.phone = 'Teléfono no válido';
  const age = ageOn(data.birthDate, now);
  if (age === null || age < 0 || age > 110) errors.birthDate = 'Fecha de nacimiento no válida';
  if (!isServiceKey(data.service) || !studio.services.includes(data.service)) errors.service = 'Elige un servicio';
  if (!data.zone) errors.zone = 'Indica la zona del cuerpo';
  if (!data.artist) errors.artist = 'Elige el aplicador';

  const healthIn = obj(body.health);
  const health: HealthAnswers = {};
  for (const qn of HEALTH_QUESTIONS) {
    const v = healthIn[qn.key];
    if (v !== true && v !== false) errors['health.' + qn.key] = 'Responde a esta pregunta';
    health[qn.key] = v === true;
  }
  if (Object.values(health).some(Boolean) && !data.healthNotes) {
    errors.healthNotes = 'Has respondido "Sí" a alguna pregunta: explica brevemente los detalles';
  }

  const checksIn = obj(body.checks);
  const checks: Checks = {
    read: checksIn.read === true,
    privacy: checksIn.privacy === true,
    marketing: checksIn.marketing === true,
    images: checksIn.images === true,
  };
  if (!checks.read) errors['checks.read'] = 'Debes confirmar que has leído la información';
  if (!checks.privacy) errors['checks.privacy'] = 'Debes aceptar el tratamiento de datos para continuar';
  if (checks.marketing && !data.email) errors.email = 'Para recibir promociones necesitamos tu correo';

  let minor: MinorData | null = null;
  if (age !== null && age < 18) {
    const minorIn = obj(body.minor);
    minor = {
      tutorName: str(minorIn.tutorName, 120),
      tutorDni: cleanDni(minorIn.tutorDni),
      relation: str(minorIn.relation, 40),
      maturityCert: minorIn.maturityCert === true,
    };
    if (!minor.tutorName) errors['minor.tutorName'] = 'Indica el nombre del representante legal';
    if (!DNI_RE.test(minor.tutorDni)) errors['minor.tutorDni'] = 'Documento no válido';
    if (!minor.relation) errors['minor.relation'] = 'Indica la relación';
    if (age < 16 && !minor.maturityCert) errors['minor.maturityCert'] = 'Los menores de 16 años deben aportar el certificado de madurez';
    const tErr = validateSignature(body.tutorSignature);
    if (tErr) errors.tutorSignature = tErr;
  }

  const sErr = validateSignature(body.signature);
  if (sErr) errors.signature = sErr;

  return { errors, data, health, checks, minor, age };
}

/** Todo lo que la persona ha visto y firmado. Su huella es evidence.signHash. */
export function signedPayload(studio: Studio, consent: Consent, data: ConsentFormData): Record<string, unknown> {
  return {
    studio: { id: studio.id, name: studio.name, cif: studio.cif || '' },
    client: data,
    health: consent.health,
    checks: consent.checks,
    minor: consent.minor,
    info: infoDocument(studio, consent.service),
    declarations: declarations(studio, consent.service),
    signature: consent.signature,
    tutorSignature: consent.tutorSignature,
    signedAt: consent.evidence.signedAt,
    consentVersion: consent.evidence.consentVersion,
  };
}

export interface Deps {
  store: Store;
  pdfs: PdfStorage;
}

export interface SignMeta {
  ip?: string;
  userAgent?: string | undefined;
  now?: Date;
}

async function upsertClient(store: Store, studio: Studio, data: ConsentFormData, checks: Checks, now: string): Promise<Client> {
  const existing = await store.clientByDni(studio.id, data.dni);
  const client: Client = existing ?? {
    id: id('cl_'), studioId: studio.id, createdAt: now, marketing: false, marketingAt: null, marketingSource: null,
    firstName: '', lastName: '', dni: '', birthDate: '', email: '', phone: '', address: '', updatedAt: now,
  };
  Object.assign(client, {
    firstName: data.firstName, lastName: data.lastName, dni: data.dni, birthDate: data.birthDate,
    email: data.email, phone: data.phone, address: data.address, updatedAt: now,
  });
  // El consentimiento de marketing más reciente es el que vale (se puede retirar).
  if (checks.marketing !== client.marketing) {
    client.marketing = checks.marketing;
    client.marketingAt = now;
    client.marketingSource = 'formulario';
  }
  await store.saveClient(client);
  return client;
}

export type CreateResult = { errors: FormErrors } | { consent: Consent; client: Client };

export async function createConsent(deps: Deps, studio: Studio, body: unknown, meta: SignMeta = {}): Promise<CreateResult> {
  const date = meta.now ?? new Date();
  const v = validateConsent(studio, body, date);
  if (Object.keys(v.errors).length || v.age === null) return { errors: v.errors };
  const b = obj(body);

  const now = date.toISOString();
  const client = await upsertClient(deps.store, studio, v.data, v.checks, now);
  const consent: Consent = {
    id: id('cs_'),
    studioId: studio.id,
    clientId: client.id,
    createdAt: now,
    service: v.data.service as ServiceKey,
    zone: v.data.zone,
    description: v.data.description,
    artist: v.data.artist,
    ageAtSigning: v.age,
    health: v.health,
    healthNotes: v.data.healthNotes,
    checks: v.checks,
    minor: v.minor,
    signature: normalizeSignature(b.signature as Signature),
    tutorSignature: v.minor ? normalizeSignature(b.tutorSignature as Signature) : null,
    annex: null,
    publicToken: id(),
    evidence: {
      signedAt: now,
      ip: meta.ip ?? '',
      userAgent: str(meta.userAgent, 300),
      consentVersion: CONSENT_VERSION,
      signHash: '',
    },
    pdfVersion: 0,
    pdfFile: '',
    pdfHash: '',
  };
  consent.evidence.signHash = sha256(canonicalJson(signedPayload(studio, consent, v.data)));

  await renderAndStore(consent, studio, client, deps.pdfs);
  await deps.store.saveConsent(consent);
  return { consent, client };
}

/**
 * Guarda el anexo del aplicador (tintas, lotes, material) y regenera el PDF.
 * No toca nada de lo firmado: evidence.signHash se queda igual.
 */
export async function updateAnnex(deps: Deps, consent: Consent, rawBody: unknown, now = new Date()): Promise<Consent> {
  const body = obj(rawBody);
  const keys = ['brand', 'color', 'lot', 'expiry', 'aemps'] as const;
  const col = (k: string, i: number): unknown => {
    const v = body[k];
    return Array.isArray(v) ? v[i] : undefined;
  };
  const n = Math.max(0, ...keys.map((k) => { const v = body[k]; return Array.isArray(v) ? v.length : 0; }));
  const inks: Ink[] = [];
  for (let i = 0; i < n; i++) {
    const ink: Ink = {
      brand: str(col('brand', i), 60), color: str(col('color', i), 40), lot: str(col('lot', i), 40),
      expiry: str(col('expiry', i), 10), aemps: str(col('aemps', i), 40),
    };
    if (Object.values(ink).some(Boolean)) inks.push(ink);
  }
  const annex: Annex = {
    inks,
    needles: str(body.needles, 300),
    notes: str(body.notes, 1000),
    applicator: str(body.applicator, 80) || consent.artist,
    updatedAt: now.toISOString(),
  };
  const studio = await deps.store.studioById(consent.studioId);
  const client = await deps.store.clientById(consent.studioId, consent.clientId);
  if (!studio || !client) throw new Error('Consentimiento sin estudio o sin cliente');
  const updated: Consent = { ...consent, annex };
  await renderAndStore(updated, studio, client, deps.pdfs);
  await deps.store.saveConsent(updated);
  return updated;
}

/** El PDF guardado no coincide con la huella registrada: no se entrega. */
export class PdfIntegrityError extends Error {
  constructor(consentId: string) {
    super(`El PDF guardado del consentimiento ${consentId} no coincide con su huella`);
  }
}

/** Días que vale el enlace del cliente a su copia (decidido: 30). Después, la pide al estudio. */
export const PUBLIC_LINK_DAYS = 30;

export function publicLinkExpired(consent: Consent, now = new Date()): boolean {
  return now.getTime() - new Date(consent.evidence.signedAt).getTime() > PUBLIC_LINK_DAYS * 86400000;
}

/**
 * Devuelve el PDF guardado tras comprobar que coincide con su huella (pdfHash).
 * Si falta, lo genera de nuevo (como el mockup); si no coincide, lanza PdfIntegrityError.
 */
export async function consentPdf(deps: Deps, consent: Consent): Promise<Buffer> {
  const stored = await deps.pdfs.get(consent.pdfFile);
  if (stored) {
    if (sha256(stored) !== consent.pdfHash) throw new PdfIntegrityError(consent.id);
    return stored;
  }
  const studio = await deps.store.studioById(consent.studioId);
  const client = await deps.store.clientById(consent.studioId, consent.clientId);
  if (!studio || !client) throw new Error('Consentimiento sin estudio o sin cliente');
  const bytes = await renderAndStore(consent, studio, client, deps.pdfs);
  await deps.store.saveConsent(consent);
  return bytes;
}

/** ¿El PDF guardado coincide con la huella registrada? */
export async function verifyPdf(deps: Deps, consent: Consent): Promise<boolean> {
  const bytes = await deps.pdfs.get(consent.pdfFile);
  return !!bytes && sha256(bytes) === consent.pdfHash;
}

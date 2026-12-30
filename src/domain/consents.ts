// Validar lo que llega del formulario y registrar el consentimiento firmado (AF-35, AF-38).
// Lo que se firma se guarda una sola vez y no cambia: copia íntegra cifrada, su huella y su PDF, todo a la vez.
import { dict } from '../i18n/index.js';
import { buildConsentPdf } from '../pdf/consent-pdf.js';
import { tr } from '../profile/types.js';
import type { BusinessProfile, HealthQuestion, Lang, ServiceDefinition } from '../profile/types.js';
import type { PdfStorage, Store } from '../storage/store.js';
import { printLogo } from './brand.js';
import { cleanDocument, documentType } from './identity.js';
import { hasForeignLetters } from './latin.js';
import { hashOf, recordText, studioRecord } from './record.js';
import type { SignedRecord } from './record.js';
import { normalizeSignature, signatureProblem } from './signature.js';
import { artistsFor, offeredServices, signableTexts, textsVersion } from './texts.js';
import type { Client, Consent, DocumentInfo, DocumentType, Signature, Studio } from './types.js';
import { ageOn, APP_TZ, canonicalJson, fmtInstant, id, sha256, str } from './util.js';

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Errores del formulario: campo → mensaje en el idioma de la persona. */
export type FormErrors = Record<string, string>;

/** Lo que necesitan las operaciones con consentimientos. */
export interface Deps {
  store: Store;
  pdfs: PdfStorage;
  profile: BusinessProfile;
  /** Carpeta con los ficheros de la marca (negocio/marca). */
  brandDir: string;
}

export interface ConsentForm {
  lang: Lang;
  /** Firmado en la tableta del mostrador. */
  kiosk: boolean;
  age: number;
  person: { firstName: string; lastName: string; documentType: DocumentType; document: string; birthDate: string; phone: string; email: string; address: string };
  guardian: { reason: 'menor' | 'apoyo'; name: string; documentType: DocumentType; document: string; relation: string; maturityCert: boolean } | null;
  service: ServiceDefinition;
  artist: string;
  zone: string;
  description: string;
  fields: Array<{ key: string; question: string; answer: string }>;
  health: Array<{ question: HealthQuestion; yes: boolean; detail: string }>;
  marketing: boolean;
  images: boolean;
  signature: Signature;
  guardianSignature: Signature | null;
}

type Body = Record<string, unknown>;
export const obj = (v: unknown): Body => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Body) : {});
/** Los campos que se repiten llegan como lista; si solo hay uno, puede venir suelto. */
export const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined ? [] : [v]);

export function formLang(profile: BusinessProfile, rawBody: unknown): Lang {
  const wanted = obj(rawBody).lang;
  return profile.languages.find((l) => l === wanted) ?? profile.languages[0] ?? 'es';
}

export function validateConsent(profile: BusinessProfile, studio: Studio, rawBody: unknown, now = new Date()): { errors: FormErrors } | { form: ConsentForm } {
  const body = obj(rawBody);
  const lang = formLang(profile, body);
  const t = dict(lang);
  const e = t.errors;
  const { options } = profile;
  const errors: FormErrors = {};

  // --- La persona
  const document = cleanDocument(body.document);
  const docType = documentType(document, body.documentType);
  const person = {
    firstName: str(body.firstName, 80), lastName: str(body.lastName, 120),
    documentType: docType ?? 'otro' as const, document, birthDate: str(body.birthDate, 10),
    phone: str(body.phone, 30), email: str(body.email, 160).toLowerCase(), address: options.askAddress ? str(body.address, 200) : '',
  };
  if (!person.firstName) errors.firstName = e.firstName;
  if (!person.lastName) errors.lastName = e.lastName;
  if (!docType) errors.document = !document ? e.document : body.documentType === 'otro' ? e.documentOther : e.documentDni;
  const age = ageOn(person.birthDate, now);
  if (age === null || age < 0 || age > 115) errors.birthDate = e.birthDate;
  else if (studio.adultsOnly && age < 18) errors.birthDate = e.adultsOnly;
  if (person.phone.replace(/\D/g, '').length < 9 || /[^\d\s+().-]/.test(person.phone)) errors.phone = e.phone;
  if (person.email && !EMAIL_RE.test(person.email)) errors.email = e.email;

  // --- Quien firma con ella: siempre si es menor; si es adulta, solo si lo ha indicado.
  const minor = age !== null && age < 18;
  const reason = minor ? 'menor' as const : options.supportedAdults && body.supported === true ? 'apoyo' as const : null;
  let guardian: ConsentForm['guardian'] = null;
  if (reason) {
    const g = obj(body.guardian);
    const gDocument = cleanDocument(g.document);
    const gType = documentType(gDocument, g.documentType);
    const relations = reason === 'menor' ? t.form.guardian.minorRelations : t.form.guardian.supportRelations;
    guardian = { reason, name: str(g.name, 200), documentType: gType ?? 'otro', document: gDocument, relation: str(g.relation, 60), maturityCert: g.maturityCert === true };
    if (guardian.name.split(/\s+/).length < 2) errors['guardian.name'] = e.guardianName;
    if (!gType) errors['guardian.document'] = !gDocument ? e.guardianDocument : g.documentType === 'otro' ? e.documentOther : e.documentDni;
    // El representante no puede ser la misma persona.
    else if (gDocument === document) errors['guardian.document'] = e.guardianSame;
    if (!relations.includes(guardian.relation)) errors['guardian.relation'] = e.relation;
    if (minor && age < 16 && !guardian.maturityCert) errors['guardian.maturityCert'] = e.maturityCert;
  }

  // --- El servicio
  const service = offeredServices(profile, studio).find((s) => s.key === body.service);
  if (!service) errors.service = e.service;
  else if (age !== null && age < service.minAge) errors.service = e.minAge(tr(service.label, lang), service.minAge);
  const zone = str(body.zone, 120);
  const description = str(body.description, 600);
  if (!zone) errors.zone = e.zone;
  if (service?.description.required && !description) errors.description = e.description;
  const artist = studio.artists.length ? str(body.artist, 80) : studio.name;
  if (studio.artists.length && !(service ? artistsFor(studio, service.key) : studio.artists).includes(artist)) errors.artist = e.artist;
  const fieldsIn = obj(body.fields);
  const fields = (service?.fields ?? []).map((f) => {
    const raw = str(fieldsIn[f.key], 600);
    const choice = f.type === 'opciones' ? f.options?.find((o) => o.value === raw) : undefined;
    const answer = f.type === 'opciones' ? (choice ? tr(choice.label, lang) : '') : raw;
    if (!answer && (f.required || raw)) errors[`fields.${f.key}`] = e.field;
    return { key: f.key, question: tr(f.label, lang), answer };
  });

  // --- La salud: cada pregunta, contestada; y cada «Sí», explicado.
  const healthIn = obj(body.health);
  const detailsIn = obj(body.details);
  const health = (service?.health ?? []).map((question) => {
    const answer = healthIn[question.key];
    const yes = answer === true;
    const detail = yes ? str(detailsIn[question.key], 500) : '';
    if (answer !== true && answer !== false) errors[`health.${question.key}`] = e.health;
    else if (yes && !detail) errors[`details.${question.key}`] = e.healthDetail;
    return { question, yes, detail };
  });

  // --- Lo que acepta
  const checks = obj(body.checks);
  const marketing = options.marketing && checks.marketing === true;
  const images = options.images && checks.images === true;
  if (checks.read !== true) errors['checks.read'] = e.read;
  if (checks.privacy !== true) errors['checks.privacy'] = e.privacy;
  if (marketing && !person.email) errors['checks.marketing'] = e.emailForMarketing;

  // El PDF solo puede escribir letras latinas: mejor pedirlas ahora que dejar un «?» en un documento firmado.
  const written: Array<[string, string]> = [
    ['firstName', person.firstName], ['lastName', person.lastName], ['address', person.address], ['zone', zone], ['description', description],
    ['guardian.name', guardian?.name ?? ''],
    ...fields.map((f): [string, string] => [`fields.${f.key}`, f.answer]), ...health.map((h): [string, string] => [`details.${h.question.key}`, h.detail]),
  ];
  for (const [field, value] of written) if (!errors[field] && hasForeignLetters(value)) errors[field] = e.alphabet;

  // --- Las firmas
  const problem = signatureProblem(body.signature);
  if (problem) errors.signature = e[problem];
  if (guardian) {
    const g = signatureProblem(body.guardianSignature);
    if (g) errors.guardianSignature = g === 'signature' ? e.guardianSignature : e[g];
  }

  if (Object.keys(errors).length || !service || age === null) return { errors };
  return {
    form: {
      lang, kiosk: body.kiosk === true, age, person, guardian, service, artist, zone, description, fields, health, marketing, images,
      signature: normalizeSignature(body.signature as Signature),
      guardianSignature: guardian ? normalizeSignature(body.guardianSignature as Signature) : null,
    },
  };
}

export interface SignMeta {
  ip?: string;
  userAgent?: string | undefined;
  now?: Date;
  /**
   * Huella del envío. Si el móvil pierde la conexión y reenvía lo mismo, se devuelve el consentimiento ya
   * guardado en vez de crear otro. Sin ella, cada llamada crea uno.
   */
  submission?: string;
}

/** La copia íntegra de lo que la persona ha leído, contestado y firmado. */
export function buildRecord(profile: BusinessProfile, studio: Studio, form: ConsentForm, consentId: string, meta: SignMeta & { now: Date }): SignedRecord {
  const { lang, person, guardian, service } = form;
  const texts = signableTexts(profile, studio, service, lang);
  const fullName = `${person.firstName} ${person.lastName}`;
  const common = profile.consent.sections.length;
  // El apartado para menores va antes de los comunes, donde lo enseña el formulario.
  const information = form.age < 18
    ? [...texts.information.slice(0, -common || undefined), texts.minors, ...(common ? texts.information.slice(-common) : [])]
    : texts.information;
  const at = meta.now.toISOString();
  return {
    esquema: 2,
    id: consentId,
    idioma: lang,
    version_textos: textsVersion(profile),
    estudio: studioRecord(studio),
    servicio: {
      clave: service.key, nombre: tr(service.label, lang), profesional: form.artist,
      zona: { pregunta: tr(service.zone.label, lang), respuesta: form.zone },
      descripcion: { pregunta: tr(service.description.label, lang), respuesta: form.description },
      datos: form.fields.map((f) => ({ clave: f.key, pregunta: f.question, respuesta: f.answer })),
    },
    persona: {
      nombre: person.firstName, apellidos: person.lastName, tipo_documento: person.documentType, documento: person.document,
      nacimiento: person.birthDate, edad: form.age, telefono: person.phone, correo: person.email, direccion: person.address,
    },
    representante: guardian && {
      motivo: guardian.reason, nombre: guardian.name, tipo_documento: guardian.documentType, documento: guardian.document,
      relacion: guardian.relation, escrito_madurez: guardian.maturityCert,
    },
    salud: form.health.map((h) => ({ clave: h.question.key, pregunta: tr(h.question.label, lang), respuesta: h.yes, detalle: h.detail })),
    informacion: information,
    declaraciones: [
      ...texts.declarations.map((texto, i) => ({ clave: `declaracion_${i + 1}`, texto, obligatoria: true, aceptada: true })),
      { clave: 'lectura', texto: texts.read, obligatoria: true, aceptada: true },
      { clave: 'datos_salud', texto: texts.privacy, obligatoria: true, aceptada: true },
      ...(profile.options.marketing ? [{ clave: 'promociones', texto: texts.marketing, obligatoria: false, aceptada: form.marketing }] : []),
      ...(profile.options.images ? [{ clave: 'imagenes', texto: texts.images, obligatoria: false, aceptada: form.images }] : []),
    ],
    firmas: [
      { firmante: 'persona', nombre: fullName, documento: person.document, trazo: form.signature },
      ...(guardian && form.guardianSignature ? [{ firmante: 'representante' as const, nombre: guardian.name, documento: guardian.document, trazo: form.guardianSignature }] : []),
    ],
    evidencias: {
      firmado: at, hora_local: fmtInstant(at), zona_horaria: APP_TZ, ip: meta.ip ?? '', dispositivo: str(meta.userAgent, 300),
      lugar: form.kiosk ? 'mostrador' : 'movil',
    },
  };
}

/** Ficha que se crea al firmar por primera vez. No cuenta como comprobada hasta que el equipo ve el documento. */
export function clientFromRecord(record: SignedRecord, studioId: string): Client {
  const p = record.persona;
  return {
    id: id('cl_'), studioId, firstName: p.nombre, lastName: p.apellidos, dni: p.documento, birthDate: p.nacimiento,
    email: p.correo, phone: p.telefono, address: p.direccion, lang: record.idioma,
    // El permiso de promociones no vale hasta comprobar que es quien dice ser.
    marketing: false, marketingAt: null, marketingSource: null, verifiedAt: null, blockedAt: null,
    createdAt: record.evidencias.firmado, updatedAt: record.evidencias.firmado,
  };
}

export type CreateResult = { errors: FormErrors } | { consent: Consent; record: SignedRecord; repeated: boolean };

export const submissionKey = (studioId: string, body: unknown): string => sha256(`${studioId}:${canonicalJson(body)}`);

export async function createConsent(deps: Deps, studio: Studio, body: unknown, meta: SignMeta = {}): Promise<CreateResult> {
  const now = meta.now ?? new Date();
  const v = validateConsent(deps.profile, studio, body, now);
  if ('errors' in v) return v;
  const { form } = v;

  const consentId = id('cs_');
  const record = buildRecord(deps.profile, studio, form, consentId, { ...meta, now });
  const text = recordText(record);
  const signHash = hashOf(text);
  const pdf = await buildConsentPdf(record, signHash, { accent: studio.color, logo: printLogo(deps.profile, studio, deps.brandDir) });
  const at = now.toISOString();
  const consent: Omit<Consent, 'clientId'> = {
    id: consentId, studioId: studio.id, signedAt: at, schema: 2, status: 'pendiente',
    service: form.service.key, zone: form.zone, artist: form.artist, lang: form.lang,
    signerName: `${form.person.firstName} ${form.person.lastName}`, signerDocument: form.person.document,
    ageAtSigning: form.age, represented: form.guardian?.reason ?? null,
    permissions: { marketing: form.marketing, images: form.images }, textsVersion: record.version_textos, signHash,
  };
  const name = `${consentId}.pdf`;
  const saved = await deps.store.saveSigned({
    consent, recordText: text, client: clientFromRecord(record, studio.id), submission: meta.submission ?? null,
    document: { name, kind: 'firmado', session: null, version: null, bytes: pdf, sha256: sha256(pdf) },
    // Primer eslabón: ata la copia y el PDF a una clave que no está en la base de datos.
    event: { kind: 'firmado', at, actor: null, data: { huella_datos: signHash, documento: name, huella_documento: sha256(pdf) } },
  });
  if (saved.repeated) {
    const signed = await deps.store.signedRecord(saved.consent);
    return { consent: saved.consent, record: signed?.record ?? record, repeated: true };
  }
  return { consent: saved.consent, record, repeated: false };
}

/** El PDF guardado no coincide con la huella que se anotó al guardarlo: no se entrega. */
export class PdfIntegrityError extends Error {
  constructor(readonly consentId: string, name: string) {
    super(`El documento ${name} del consentimiento ${consentId} no coincide con su huella`);
  }
}

/** Un documento guardado, tras comprobar su huella. null si no existe (nunca se vuelve a generar). */
export async function openDocument(deps: Pick<Deps, 'pdfs'>, consentId: string, name: string): Promise<Buffer | null> {
  let doc;
  try {
    doc = await deps.pdfs.get(consentId, name);
  } catch {
    // El cifrado está autenticado: si alguien ha cambiado un solo byte, no se puede descifrar.
    throw new PdfIntegrityError(consentId, name);
  }
  if (doc?.info.sha256 && sha256(doc.bytes) !== doc.info.sha256) throw new PdfIntegrityError(consentId, name);
  return doc?.bytes ?? null;
}

/**
 * El consentimiento que se entrega: el PDF con sello de tiempo si ya lo tiene y, si no, el firmado.
 * En los anteriores a la versión 1.0, la última versión que se generó.
 */
export async function signedDocument(deps: Pick<Deps, 'pdfs'>, consentId: string): Promise<DocumentInfo | null> {
  const docs = (await deps.pdfs.list(consentId)).filter((d) => d.kind !== 'justificante');
  return docs.find((d) => d.kind === 'sellado') ?? docs.at(-1) ?? null;
}

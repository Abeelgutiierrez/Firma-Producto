// Registro de cada sesión con sus productos y lotes, y justificante para la persona (AF-39, AF-41).
// Decret 90/2008: art. 5.3 (documento acreditativo) y art. 10.3 (productos y lotes por persona, 3 años).
import { buildReceiptPdf } from '../pdf/receipt-pdf.js';
import { PRODUCT_COLUMNS, tr } from '../profile/types.js';
import type { ServiceDefinition } from '../profile/types.js';
import { printLogo } from './brand.js';
import { obj } from './consents.js';
import type { Deps, FormErrors } from './consents.js';
import { hasForeignLetters } from './latin.js';
import type { SignedRecord } from './record.js';
import { serviceOf, signableTexts } from './texts.js';
import type { Actor, Consent, ConsentEvent, ConsentStatus, Product, Studio, WorkSession } from './types.js';
import { fmtDate, parseDay, sha256, str, todayIso } from './util.js';

/** Estados en los que se puede registrar o corregir una sesión. */
export const WORK_STATUSES: readonly ConsentStatus[] = ['listo', 'en_curso', 'terminado'];

export interface SessionDraft {
  session: number;
  /** 1 al registrarla; más, si es una corrección. */
  version: number;
  previous: WorkSession | null;
}

/** Qué sesión toca: corregir la que se pide o registrar la siguiente. null si no existe. */
export function draftFor(sessions: WorkSession[], wanted: number | null): SessionDraft | null {
  const latest = (n: number): WorkSession | null => sessions.filter((s) => s.session === n).at(-1) ?? null;
  if (wanted !== null) {
    const previous = latest(wanted);
    return previous ? { session: wanted, version: previous.version + 1, previous } : null;
  }
  return { session: Math.max(0, ...sessions.map((s) => s.session)) + 1, version: 1, previous: null };
}

/** El n.º de registro de la AEMPS es un número y «-PE». No impide guardar otra cosa: manda lo que ponga la etiqueta. */
export const REGISTRATION_FORMAT = '^\\d{1,6}\\s?-?\\s?PE$';
export const REGISTRATION_NOTICE = 'El n.º de registro de la AEMPS suele ser un número y «-PE», como 901-PE. Compruébalo en la etiqueta.';
export const oddRegistration = (products: Product[]): boolean => products.some((p) => p.registration && !new RegExp(REGISTRATION_FORMAT, 'i').test(p.registration));

const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined ? [] : [v]);

function readProducts(body: Record<string, unknown>, service: ServiceDefinition | null, date: string, errors: FormErrors): Product[] {
  const def = service?.work.products;
  if (!def) return [];
  const cols = Object.fromEntries(PRODUCT_COLUMNS.map((c) => [c, list(body[c])]));
  const rows = Math.min(Math.max(0, ...Object.values(cols).map((c) => c.length)), 60);
  const products: Product[] = [];
  for (let i = 0; i < rows; i++) {
    const p = Object.fromEntries(PRODUCT_COLUMNS.map((c) => [c, def.columns[c] ? str(cols[c]?.[i], 80) : ''])) as Product;
    if (!Object.values(p).some(Boolean)) continue;
    const missing = (['brand', 'name', 'lot'] as const).filter((c) => def.columns[c] && !p[c]);
    if (missing.length) errors.products = `Completa ${missing.map((c) => tr(def.columns[c] ?? { es: c }, 'es').toLowerCase()).join(' y ')} en la fila ${products.length + 1}`;
    if (p.expiry && !parseDay(p.expiry)) errors.products = `La caducidad de la fila ${products.length + 1} no es una fecha válida`;
    else if (p.expiry && date && p.expiry < date) errors.products = `«${p.name || p.brand}» caducó el ${fmtDate(p.expiry)}, antes de la sesión. Revisa la fecha`;
    products.push(p);
  }
  if (def.required && !products.length) errors.products = 'Anota al menos un producto con su lote';
  return products;
}

export type SessionResult = { errors: FormErrors } | { session: WorkSession; event: ConsentEvent; status: ConsentStatus };

export async function recordSession(
  deps: Deps, studio: Studio, consent: Consent, record: SignedRecord, draft: SessionDraft, rawBody: unknown, actor: Actor, now = new Date(),
): Promise<SessionResult> {
  const body = obj(rawBody);
  const errors: FormErrors = {};
  const service = serviceOf(deps.profile, consent.service);
  const today = todayIso(now);

  const date = str(body.date, 10);
  if (!parseDay(date)) errors.date = 'Escribe la fecha de la sesión';
  else if (date > today) errors.date = 'La fecha no puede ser posterior a hoy';
  else if (date < todayIso(new Date(consent.signedAt))) errors.date = `La sesión no puede ser anterior a la firma (${fmtDate(consent.signedAt)})`;
  const applicator = studio.artists.length ? str(body.applicator, 80) : str(body.applicator, 80) || consent.artist;
  if (!applicator || (studio.artists.length && !studio.artists.includes(applicator) && applicator !== draft.previous?.applicator)) errors.applicator = 'Elige quién lo ha hecho';
  const products = readProducts(body, service, date, errors);
  const fields = (service?.work.fields ?? []).map((f) => {
    const raw = str(body[`f_${f.key}`], 300);
    const answer = f.type === 'opciones' ? tr(f.options?.find((o) => o.value === raw)?.label ?? { es: '' }, record.idioma) : raw;
    if (f.required && !answer) errors[`f_${f.key}`] = 'Falta este dato';
    return { clave: f.key, pregunta: tr(f.label, record.idioma), respuesta: answer };
  });
  const notes = str(body.notes, 1000);
  const correction = draft.version > 1;
  const reason = str(body.reason, 300);
  if (correction && !reason) errors.reason = 'Escribe qué corriges';
  // Entre sesiones pueden pasar meses: antes de repetir hay que volver a preguntar por la salud.
  const healthOk = body.healthOk === 'on';
  if (!correction && draft.session > 1 && !healthOk) errors.healthOk = 'Pregúntale antes de cada sesión si su salud ha cambiado';
  for (const [key, value] of [['products', products.map((p) => Object.values(p).join(' ')).join(' ')], ...fields.map((f) => [`f_${f.clave}`, f.respuesta])] as Array<[string, string]>) {
    if (!errors[key] && hasForeignLetters(value)) errors[key] = 'Escríbelo con letras latinas';
  }
  if (Object.keys(errors).length) return { errors };

  const at = now.toISOString();
  const base: Omit<WorkSession, 'document'> = {
    consentId: consent.id, session: draft.session, version: draft.version, date, applicator, products, fields, notes, createdAt: at, createdBy: actor.name,
  };
  // Los consentimientos antiguos no guardaron el texto de los cuidados: se usa el del perfil.
  const withCare = record.informacion.some((s) => s.clave === 'cuidados') || !service ? record
    : { ...record, informacion: signableTexts(deps.profile, studio, service, record.idioma).information };
  const bytes = await buildReceiptPdf({ record: withCare, studio, session: base, products: service?.work.products ?? null },
    { accent: studio.color, logo: printLogo(deps.profile, studio, deps.brandDir) });
  const name = `${consent.id}-justificante-${draft.session}${correction ? `.${draft.version}` : ''}.pdf`;
  const hash = sha256(bytes);
  const session: WorkSession = { ...base, document: name };
  const status: ConsentStatus = body.more === 'si' ? 'en_curso' : 'terminado';
  const event = await deps.store.addEvent(consent, {
    from: correction ? ['en_curso', 'terminado'] : ['listo', 'en_curso'], status, session,
    documents: [{ name, kind: 'justificante', session: draft.session, version: draft.version, bytes, sha256: hash }],
    event: {
      kind: 'sesion', at, actor,
      data: {
        sesion: draft.session, version: draft.version, fecha: date, aplicador: applicator, documento: name, huella_documento: hash,
        quedan_sesiones: status === 'en_curso', ...(correction ? { correccion: reason } : {}), ...(draft.session > 1 && !correction ? { salud_sin_cambios: true } : {}),
      },
    },
  });
  return { session, event, status };
}

// Utilidades de las pruebas. Solo datos ficticios.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { after } from 'node:test';
import { birthIn, fakeDni, fakeSignature, fieldAnswers, healthAnswers } from '../scripts/seed.js';
import { KeyRing } from '../src/crypto/keys.js';
import { migrate, PgDb, PGliteDb } from '../src/db/db.js';
import type { Db } from '../src/db/db.js';
import { createConsent } from '../src/domain/consents.js';
import type { Deps, SignMeta } from '../src/domain/consents.js';
import type { Mailer, OutgoingMail } from '../src/domain/mailer.js';
import type { SignedRecord } from '../src/domain/record.js';
import { completeReview, reviewPlan } from '../src/domain/review.js';
import { DEFAULT_BIRTHDAY } from '../src/domain/studios.js';
import type { Actor, Client, Consent, MailStatus, Role, Studio, StudioUser } from '../src/domain/types.js';
import { newUser } from '../src/domain/users.js';
import { id, todayIso } from '../src/domain/util.js';
import { draftFor, recordSession } from '../src/domain/work.js';
import { csrfToken } from '../src/http/csrf.js';
import type { ServiceDefinition } from '../src/profile/types.js';
import { PgPdfStorage } from '../src/storage/pdf-storage.js';
import { PgStore } from '../src/storage/pg-store.js';
import { TEST_PROFILE } from './perfil-prueba.js';

export { birthIn, fakeDni, fakeSignature, healthAnswers } from '../scripts/seed.js';
export { TEST_PROFILE } from './perfil-prueba.js';

/** Claves de prueba, nuevas en cada ejecución. */
export const TEST_KEYS = KeyRing.parse(KeyRing.generate('test'));
/** Dirección pública en los correos y enlaces de las pruebas. */
export const TEST_URL = 'https://firma.example';

export interface TestDeps extends Deps {
  db: Db;
  store: PgStore;
  pdfs: PgPdfStorage;
  keys: KeyRing;
  baseUrl: string;
}

let sharedDb: Promise<Db> | null = null;
// Sin cerrarla, la base embebida deja un temporizador que mantiene vivo el proceso diez segundos más.
after(async () => { await (await sharedDb)?.close(); });

/**
 * Almacenamiento para las pruebas: una base por fichero de pruebas (cada fichero corre en su proceso),
 * vaciada en cada llamada, con los datos firmados y los PDF cifrados con claves de prueba.
 */
export async function testDeps(): Promise<TestDeps> {
  sharedDb ??= openTestDb();
  const db = await sharedDb;
  const store = new PgStore(db, TEST_KEYS);
  await store.reset();
  return { db, store, pdfs: new PgPdfStorage(db, TEST_KEYS), keys: TEST_KEYS, profile: TEST_PROFILE, brandDir: path.resolve('negocio/marca'), baseUrl: TEST_URL };
}

/**
 * Base de datos de pruebas con el esquema aplicado. Con TEST_DATABASE_URL (el CI) usa un Postgres real,
 * en un esquema propio para que los ficheros de prueba no se pisen; sin ella, PGlite en memoria.
 */
export async function openTestDb(): Promise<Db> {
  const db = await emptyTestDb();
  await migrate(db);
  return db;
}

/** La misma base, sin ninguna migración. */
export async function emptyTestDb(): Promise<Db> {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) return PGliteDb.open();
  const schema = 't_' + randomBytes(6).toString('hex');
  const admin = new PgDb(url);
  await admin.exec(`CREATE SCHEMA ${schema}`);
  await admin.close();
  return new PgDb(url, schema);
}

export function testStudio(overrides: Partial<Studio> = {}): Studio {
  return {
    id: id('st_'), slug: 'estudio-prueba', name: 'Estudio de Prueba', legalName: 'Titular Ficticia, S.L.', cif: 'B99999999', authorization: 'AUT-0000/2026',
    color: '#224466', services: ['tatuaje', 'piercing', 'laser'], artists: ['Artista Uno', 'Artista Dos'], artistServices: {},
    city: '00000 Ciudad', address: 'Calle Falsa, 1', phone: '900 000 000', email: 'hola@estudio.example', logo: null,
    birthday: { ...DEFAULT_BIRTHDAY }, createdAt: '2026-01-01T10:00:00.000Z', status: 'activo', dpa: null, textsApproved: null, closedAt: null, adultsOnly: false,
    ...overrides,
  };
}

/** Servicio del perfil de las pruebas. */
export function testService(key = 'tatuaje'): ServiceDefinition {
  const service = TEST_PROFILE.services.find((s) => s.key === key);
  assert.ok(service, `El perfil de las pruebas no tiene «${key}»`);
  return service;
}

export type Body = Record<string, unknown>;

/** Cuerpo de formulario válido para una persona adulta. Sin nada opcional aceptado y todo «No» en salud. */
export function validBody(overrides: Body = {}): Body {
  const service = testService(typeof overrides.service === 'string' ? overrides.service : 'tatuaje');
  return {
    lang: 'es', kiosk: false,
    firstName: 'Ana', lastName: 'Prueba Ficticia', documentType: 'dni', document: fakeDni(12345678), birthDate: birthIn(-40, 30),
    email: 'ana@persona.example', phone: '600 000 000', address: '', supported: false, guardian: null,
    service: service.key, zone: 'Antebrazo', description: 'Línea fina', artist: 'Artista Uno',
    fields: fieldAnswers(service.fields), health: healthAnswers(service), details: {},
    checks: { read: true, privacy: true, marketing: false, images: false },
    signature: fakeSignature(7), guardianSignature: null,
    ...overrides,
  };
}

/** Contesta «Sí» a esas preguntas, con su explicación. */
export const yesTo = (details: Record<string, string>, service = 'tatuaje'): Body => ({ health: healthAnswers(testService(service), Object.keys(details)), details });

export const accept = (over: { marketing?: boolean; images?: boolean }): Body => ({ checks: { read: true, privacy: true, marketing: false, images: false, ...over } });

const guardian = (over: Body): Body => ({ name: 'Tutora Ficticia', documentType: 'dni', document: fakeDni(87654321), relation: 'Madre', maturityCert: false, ...over });

/** Menor de esa edad con su representante. */
export function minorBody(age: number, guardianOver: Body = {}, overrides: Body = {}): Body {
  return validBody({ birthDate: birthIn(-40, age), guardian: guardian(guardianOver), guardianSignature: fakeSignature(11), ...overrides });
}

/** Persona adulta que firma con alguien que la apoya. */
export function supportedBody(guardianOver: Body = {}, overrides: Body = {}): Body {
  return validBody({ supported: true, guardian: guardian({ relation: 'Otra persona de apoyo', ...guardianOver }), guardianSignature: fakeSignature(11), ...overrides });
}

export interface Signed {
  consent: Consent;
  record: SignedRecord;
}

/** Firma con datos ficticios, o falla enseñando los errores del formulario. */
export async function signBody(deps: Deps, studio: Studio, body: Body, meta: SignMeta = {}): Promise<Signed> {
  const r = await createConsent(deps, studio, body, { ip: '192.0.2.10', userAgent: 'Navegador de prueba', ...meta });
  assert.ok('consent' in r, `No se ha firmado: ${JSON.stringify(r)}`);
  return { consent: r.consent, record: r.record };
}
export const sign = (deps: Deps, studio: Studio, over: Body = {}, meta: SignMeta = {}): Promise<Signed> => signBody(deps, studio, validBody(over), meta);

/** Quien trabaja en el estudio, en las pruebas que no pasan por el panel. */
export const ACTOR: Actor = { userId: null, name: 'Persona del Equipo', ip: '192.0.2.50' };

export async function clientOf(deps: Pick<Deps, 'store'>, consent: Consent): Promise<Client> {
  const client = await deps.store.clientById(consent.studioId, consent.clientId);
  assert.ok(client, 'falta la ficha');
  return client;
}

export async function current(deps: Pick<Deps, 'store'>, consent: Consent): Promise<Consent> {
  const found = await deps.store.consentById(consent.id);
  assert.ok(found, 'falta el consentimiento');
  return found;
}

/** Formulario de la comprobación con todas las casillas marcadas. */
export async function reviewBody(deps: Deps, consent: Consent): Promise<Record<string, string>> {
  const signed = await deps.store.signedRecord(consent);
  assert.ok(signed);
  const plan = reviewPlan(deps.profile, signed.record, await clientOf(deps, consent));
  return { ...Object.fromEntries(plan.items.map((i) => [i.key, 'on'])), ...(plan.yes.length ? { valoracion: 'Valoración de prueba' } : {}) };
}

/** Comprueba la identidad y la salud: el consentimiento queda listo para empezar. */
export async function review(deps: Deps, consent: Consent, over: Body = {}, now = new Date()): Promise<Consent> {
  const r = await completeReview(deps, consent, { ...(await reviewBody(deps, consent)), ...over }, ACTOR, now);
  assert.ok('event' in r, `No se ha comprobado: ${JSON.stringify(r)}`);
  return current(deps, consent);
}

/** Formulario válido de una sesión de ese servicio. */
export function sessionBody(service = 'tatuaje', over: Body = {}): Body {
  const { products, fields } = testService(service).work;
  return {
    date: todayIso(), applicator: 'Artista Uno', more: 'no', healthOk: 'on', notes: '', reason: '',
    ...(products ? { brand: ['Marca Ficticia'], name: ['Negro de prueba'], lot: ['L-001'], expiry: ['2099-01-31'], registration: ['901-PE'] } : {}),
    ...Object.fromEntries(Object.entries(fieldAnswers(fields)).map(([k, v]) => [`f_${k}`, v])),
    ...over,
  };
}

/** Registra una sesión (la siguiente, o corrige la que se diga). */
export async function work(deps: Deps, studio: Studio, consent: Consent, over: Body = {}, opts: { session?: number; now?: Date } = {}): Promise<Consent> {
  const signed = await deps.store.signedRecord(consent);
  const draft = draftFor(await deps.store.sessionsOf(consent.id), opts.session ?? null);
  assert.ok(signed && draft);
  const r = await recordSession(deps, studio, consent, signed.record, draft, sessionBody(consent.service, over), ACTOR, opts.now);
  assert.ok('session' in r, `No se ha registrado la sesión: ${JSON.stringify(r)}`);
  return current(deps, consent);
}

/** Correo de prueba: guarda lo que se habría enviado, con sus enlaces. `fail`: cuántos envíos fallan antes de funcionar. */
export class TestMailer implements Mailer {
  readonly live = true;
  readonly provider = 'prueba';
  sent: OutgoingMail[] = [];
  constructor(private fail = 0, private readonly error = 'Proveedor de prueba no disponible') {}
  async send(msg: OutgoingMail): Promise<{ status: MailStatus; error?: string }> {
    this.sent.push(msg);
    if (this.fail > 0) { this.fail--; return { status: 'error', error: this.error }; }
    return { status: 'enviado' };
  }
  get last(): OutgoingMail {
    const msg = this.sent.at(-1);
    assert.ok(msg, 'no se ha enviado ningún correo');
    return msg;
  }
  /** Ruta del último enlace de ese tipo: `link('copia')` → «/copia/…». */
  link(kind: string): string {
    const m = new RegExp(`href="https?://[^"/]+(/(?:[\\w-]+/)*${kind}/[\\w.-]+)"`).exec(this.last.html);
    assert.ok(m?.[1], `el correo no lleva ningún enlace «${kind}»`);
    return m[1];
  }
}

/** Contraseña de las cuentas de prueba. */
export const TEST_PASSWORD = 'clave-de-prueba';

/** Cuenta de prueba de un estudio (no la guarda). */
export function testUser(studio: Studio, role: Role = 'dueño', email = `${role === 'dueño' ? 'dueno' : 'empleado'}@${studio.slug}.example`): StudioUser {
  return newUser({ studioId: studio.id, email, name: role === 'dueño' ? 'Dueña Ficticia' : 'Empleado Ficticio', role, password: TEST_PASSWORD });
}

/** Añade el token CSRF de la sesión de la cookie («sid=...») a un cuerpo de formulario, como hace el navegador. */
export function csrfBody(cookie: string, body = ''): string {
  const sid = /sid=([^;]+)/.exec(cookie)?.[1] ?? '';
  const params = new URLSearchParams(body);
  params.set('_csrf', csrfToken(sid));
  return params.toString();
}

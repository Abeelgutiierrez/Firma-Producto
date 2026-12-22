// Utilidades de las pruebas. Solo datos ficticios.
import { birthIn, demoStudio, fakeDni, fakeSignature, NO_HEALTH } from '../scripts/seed.js';
import { randomBytes } from 'node:crypto';
import { migrate, PgDb, PGliteDb } from '../src/db/db.js';
import type { Db } from '../src/db/db.js';
import type { Role, Studio, StudioUser } from '../src/domain/types.js';
import { newUser } from '../src/domain/users.js';
import { csrfToken } from '../src/http/csrf.js';
import { PgPdfStorage } from '../src/storage/pdf-storage.js';
import { KeyRing } from '../src/crypto/keys.js';
import { encryptedHealth, PgStore } from '../src/storage/pg-store.js';

/** Claves de prueba, nuevas en cada ejecución. */
export const TEST_KEYS = KeyRing.parse(KeyRing.generate('test'));

let sharedDb: Promise<Db> | null = null;

/**
 * Almacenamiento para las pruebas: una base por fichero de pruebas (cada fichero corre en su proceso),
 * vaciada en cada llamada, con datos de salud y PDFs cifrados con claves de prueba.
 */
export async function testDeps(): Promise<{ db: Db; store: PgStore; pdfs: PgPdfStorage; keys: KeyRing }> {
  sharedDb ??= openTestDb();
  const db = await sharedDb;
  const store = new PgStore(db, encryptedHealth(TEST_KEYS));
  await store.reset();
  return { db, store, pdfs: new PgPdfStorage(db, TEST_KEYS), keys: TEST_KEYS };
}

export function testStudio(overrides: Partial<Studio> = {}): Studio {
  return {
    ...demoStudio({
      slug: 'estudio-prueba', name: 'Estudio de Prueba', color: '#224466', services: ['tatuaje', 'piercing'],
      artists: ['Artista Uno'], city: '00000 Ciudad', address: 'Calle Falsa, 1', cif: 'B99999999',
      phone: '900 000 000', email: 'hola@estudio.example',
    }),
    ...overrides,
  };
}

/** Cuerpo de formulario válido para una persona adulta. */
export function validBody(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    firstName: 'Ana', lastName: 'Prueba Ficticia', dni: fakeDni(12345678), birthDate: birthIn(-40, 30),
    email: 'ana@persona.example', phone: '600000000', address: '',
    service: 'tatuaje', zone: 'Antebrazo', description: 'Línea fina', artist: 'Artista Uno',
    health: { ...NO_HEALTH }, healthNotes: '',
    checks: { read: true, privacy: true, marketing: false, images: false },
    signature: fakeSignature(7),
    ...overrides,
  };
}

/** Datos del menor y su representante, con la edad indicada. */
export function minorBody(age: number, minor: Record<string, unknown> = {}): Record<string, unknown> {
  return validBody({
    birthDate: birthIn(-40, age),
    minor: { tutorName: 'Tutor Ficticio', tutorDni: fakeDni(87654321), relation: 'Madre', maturityCert: false, ...minor },
    tutorSignature: fakeSignature(11),
  });
}

/**
 * Base de datos de pruebas con el esquema aplicado. Con TEST_DATABASE_URL (el CI) usa un Postgres real,
 * en un esquema propio para que los ficheros de prueba no se pisen; sin ella, PGlite en memoria.
 */
export async function openTestDb(): Promise<Db> {
  const url = process.env.TEST_DATABASE_URL;
  let db: Db;
  if (url) {
    const schema = 't_' + randomBytes(6).toString('hex');
    const admin = new PgDb(url);
    await admin.exec(`CREATE SCHEMA ${schema}`);
    await admin.close();
    db = new PgDb(url, schema);
  } else {
    db = await PGliteDb.open();
  }
  await migrate(db);
  return db;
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

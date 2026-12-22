// Datos de demostración. TODO es ficticio: nombres, documentos, correos (dominio example) y firmas.
//   npm run seed      → borra los datos actuales y vuelve a cargar la demo
// Solo funciona con DEMO_DATA=true y en una base que solo tenga estudios de la demo (AF-11).
// Las fechas se calculan respecto a hoy para que siempre haya cumpleaños próximos.
// Es el ÚNICO sitio con datos fijos de demo: la app no tiene ninguno.
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadEnvFile, readConfig } from '../src/config.js';
import type { Config } from '../src/config.js';
import { createConsent, updateAnnex } from '../src/domain/consents.js';
import type { BirthdayConfig, HealthAnswers, MinorData, ServiceKey, Signature, Studio } from '../src/domain/types.js';
import { newUser } from '../src/domain/users.js';
import { id, madridDate } from '../src/domain/util.js';
import { openStore } from '../src/storage/open-store.js';
import type { PdfStorage, Store } from '../src/storage/store.js';

export const DEMO_SLUGS = ['aguja-fina', 'lumiere-estetica'];

/**
 * Contraseña de las cuentas de la demo: la de DEMO_PASSWORD o, si no hay, una aleatoria que se muestra
 * al cargar la demo. No hay ninguna contraseña fija en el código (AF-17).
 */
export function demoPassword(env: NodeJS.ProcessEnv = process.env): string {
  return env.DEMO_PASSWORD && env.DEMO_PASSWORD.length >= 10 ? env.DEMO_PASSWORD : crypto.randomBytes(9).toString('base64url');
}

/**
 * El script de demo borra TODOS los datos. Se niega si el entorno no es de demo o si la base
 * tiene algún estudio que no sea de la demo (señal de que es una base real).
 */
export async function assertSeedAllowed(config: Pick<Config, 'demo'>, store: Store): Promise<void> {
  if (!config.demo) throw new Error('npm run seed borra todos los datos: solo se ejecuta con DEMO_DATA=true (entorno de demo).');
  const real = (await store.listStudios()).filter((s) => !DEMO_SLUGS.includes(s.slug));
  if (real.length) throw new Error(`La base tiene ${real.length} estudio(s) que no son de la demo: no se borra nada.`);
}

/** Estudios de la demo presentes. Fuera del modo demo, la app no arranca si hay alguno. */
export async function demoStudiosPresent(store: Store): Promise<string[]> {
  return (await store.listStudios()).filter((s) => DEMO_SLUGS.includes(s.slug)).map((s) => s.slug);
}

/** Correos de las cuentas de la demo (para la pista de la pantalla de acceso). */
export async function demoEmails(store: Store): Promise<string[]> {
  const out: string[] = [];
  for (const s of await store.listStudios()) if (DEMO_SLUGS.includes(s.slug)) out.push(...(await store.usersOf(s.id)).map((u) => u.email));
  return out;
}

export const DEFAULT_BIRTHDAY: BirthdayConfig = {
  enabled: true,
  discount: 10,
  validDays: 365,
  subject: '¡Feliz cumpleaños, {nombre}! Tienes un {descuento} de regalo 🎁',
  body: 'Hoy es tu día y en {estudio} queremos celebrarlo contigo.\n\nTe regalamos un {descuento} de descuento en tu próxima sesión. Solo tienes que enseñar el código al reservar.\n\n¡Te esperamos!',
};

type StudioInput = Pick<Studio, 'slug' | 'name' | 'color' | 'services' | 'artists' | 'city' | 'address' | 'cif' | 'phone' | 'email'>;

export function demoStudio(input: StudioInput): Studio {
  return {
    id: id('st_'), ...input, logo: null,
    birthday: { ...DEFAULT_BIRTHDAY }, createdAt: new Date().toISOString(),
    status: 'activo', dpa: null, closedAt: null,
  };
}

/** DNI ficticio con letra de control válida. */
export function fakeDni(n: number): string {
  return String(n).padStart(8, '0') + 'TRWAGMYFPDXBNJZSQVHLCKE'[n % 23];
}

/** Firma sintética con aspecto manuscrito (trazos deterministas a partir de una semilla). */
export function fakeSignature(seed: number): Signature {
  let s = seed;
  const rnd = (): number => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
  const strokes: Signature['strokes'] = [];
  const main: Array<[number, number]> = [];
  const loops = 4 + Math.floor(rnd() * 3);
  const amp = 26 + rnd() * 20;
  for (let i = 0; i <= 140; i++) {
    const t = i / 140;
    const x = 60 + t * 330;
    const y = 112 - Math.sin(t * Math.PI * loops) * amp * (1 - t * 0.5) + Math.cos(t * Math.PI * loops * 2.1) * 12 - t * 18;
    main.push([x + Math.sin(t * 40) * 6, y]);
  }
  strokes.push(main);
  const cap: Array<[number, number]> = [];
  for (let i = 0; i <= 30; i++) {
    const t = i / 30;
    cap.push([48 + Math.sin(t * Math.PI * 1.6) * 18 + t * 10, 70 + t * 80]);
  }
  strokes.push(cap);
  const under: Array<[number, number]> = [];
  for (let i = 0; i <= 40; i++) {
    const t = i / 40;
    under.push([80 + t * 340, 160 + Math.sin(t * Math.PI) * 6 - t * 10 + rnd() * 2]);
  }
  strokes.push(under);
  return { w: 500, h: 210, strokes };
}

export const NO_HEALTH: HealthAnswers = { alergias: false, piel: false, diabetes: false, coagulacion: false, cardiaco: false, epilepsia: false, inmunidad: false, embarazo: false, medicacion: false, sustancias: false, desmayos: false };

const UA = [
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
  'Mozilla/5.0 (Linux; Android 15; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Mobile Safari/537.36',
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Mobile Safari/537.36',
];

const pad = (n: number): string => String(n).padStart(2, '0');

/** Fecha de nacimiento para que el cumpleaños caiga dentro de `inDays` días. */
export function birthIn(inDays: number, age: number): string {
  const m = madridDate();
  const d = new Date(m.year, m.month - 1, m.day);
  d.setDate(d.getDate() + inDays);
  return `${d.getFullYear() - age}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function daysAgo(n: number, hour: number): Date {
  const d = new Date();
  d.setDate(d.getDate() - n);
  d.setHours(hour, Math.floor((n * 37) % 60), 0, 0);
  return d;
}

type Person = [
  firstName: string, lastName: string, bdayIn: number, age: number, email: string, marketing: boolean,
  service: ServiceKey, zone: string, description: string, artist: string, ago: number, hour: number,
  health?: Partial<HealthAnswers> | null, notes?: string | null, minor?: MinorData,
];

const PEOPLE_A: Person[] = [
  ['Laura', 'Puig Serra', 0, 29, 'laura.puig@example.com', true, 'tatuaje', 'Antebrazo izquierdo', 'Ramo de lavanda fine line, 12 cm', 'Marc Soler', 2, 11],
  ['Jordi', 'Vidal Roca', 2, 34, 'jordi.vidal@example.com', true, 'tatuaje', 'Gemelo derecho', 'Brújula realista en negro y grises', 'Laia Ferrer', 5, 17],
  ['Marta', 'Casals Riera', 9, 26, 'marta.casals@example.com', true, 'piercing', 'Hélix oreja izquierda', 'Aro de titanio 8 mm', 'Àlex Mora', 1, 12],
  ['Sergi', 'Font Bosch', 15, 41, '', false, 'tatuaje', 'Espalda (omóplato)', 'Continuación de pieza japonesa, 2.ª sesión', 'Marc Soler', 12, 10, { medicacion: true }, 'Tomo ibuprofeno puntualmente por dolor lumbar. No lo he tomado hoy.'],
  ['Núria', 'Pons Martí', 22, 31, 'nuria.pons@example.com', false, 'tatuaje', 'Clavícula', 'Frase "respira" en lettering', 'Laia Ferrer', 18, 16],
  ['Pau', 'Grau Soler', 37, 23, 'pau.grau@example.com', true, 'tatuaje', 'Muñeca derecha', 'Línea de montañas minimalista', 'Laia Ferrer', 0, 10],
  ['Aina', 'Coll Vila', 48, 17, 'aina.coll@example.com', true, 'piercing', 'Lóbulo derecho (2.º agujero)', 'Pendiente de titanio', 'Àlex Mora', 7, 18, null, null, { tutorName: 'Montse Vila Prat', tutorDni: fakeDni(38291045), relation: 'Madre', maturityCert: false }],
  ['David', 'Ribas Costa', 64, 38, 'david.ribas@example.com', true, 'tatuaje', 'Brazo derecho (manga)', 'Manga blackwork, 3.ª sesión', 'Marc Soler', 25, 12, { alergias: true }, 'Alergia leve al látex. El artista usa guantes de nitrilo.'],
  ['Clara', 'Mas Ferrer', 90, 27, 'clara.mas@example.com', true, 'tatuaje', 'Costillas', 'Golondrina neotradicional a color', 'Laia Ferrer', 33, 15],
  ['Oriol', 'Sala Prat', 130, 45, 'oriol.sala@example.com', false, 'tatuaje', 'Tobillo izquierdo', 'Retoque de tatuaje antiguo', 'Marc Soler', 40, 11],
  ['Júlia', 'Torres Camps', 180, 21, 'julia.torres@example.com', true, 'piercing', 'Nostril', 'Stud de titanio 2 mm', 'Àlex Mora', 3, 19],
];

const PEOPLE_B: Person[] = [
  ['Rosa', 'Batlle Pujol', 4, 47, 'rosa.batlle@example.com', true, 'micropigmentacion', 'Cejas', 'Microblading pelo a pelo, tono castaño', 'Elena Rius', 6, 10],
  ['Anna', 'Ventura Soler', 0, 39, 'anna.ventura@example.com', true, 'micropigmentacion', 'Labios', 'Labios acuarela, tono nude', 'Elena Rius', 10, 12],
  ['Carme', 'Valls Roig', 28, 55, '', false, 'micropigmentacion', 'Eyeliner superior', 'Delineado fino', 'Elena Rius', 21, 17, { coagulacion: true, medicacion: true }, 'Tomo Adiro 100 mg. Consultado con mi médico, autoriza el tratamiento.'],
];

const INK_BRANDS: Array<[string, string]> = [['World Famous', 'Negro Lining'], ['Eternal Ink', 'Triple Black'], ['Dynamic', 'Gris medio'], ['Intenze', 'Rojo cereza']];
const PMU_INK: Array<[string, string]> = [['Perma Blend', 'Chocolate'], ['Li Pigments', 'Nude']];

async function addPeople(deps: { store: Store; pdfs: PdfStorage }, st: Studio, people: Person[], inks: Array<[string, string]>): Promise<void> {
  let n = 0;
  for (const [firstName, lastName, bdayIn, age, emailAddr, marketing, service, zone, description, artist, ago, hour, health, notes, minor] of people) {
    n++;
    const body: Record<string, unknown> = {
      firstName, lastName, dni: fakeDni(45000000 + n * 7919 + firstName.length * 131), birthDate: birthIn(bdayIn, age),
      email: emailAddr, phone: `6${String(10000000 + n * 1234567).slice(0, 8)}`, address: '',
      service, zone, description, artist,
      health: { ...NO_HEALTH, ...(health ?? {}) }, healthNotes: notes ?? '',
      checks: { read: true, privacy: true, marketing, images: n % 3 === 0 },
      signature: fakeSignature(n * 97 + firstName.length),
    };
    if (minor) {
      body.minor = minor;
      body.tutorSignature = fakeSignature(n * 13 + 5);
    }
    // IPs de un rango reservado para documentación (RFC 5737): no son de nadie.
    const r = await createConsent(deps, st, body, { ip: `192.0.2.${30 + n}`, userAgent: UA[n % UA.length], now: daysAgo(ago, hour) });
    if ('errors' in r) throw new Error(`Seed inválido para ${firstName}: ${JSON.stringify(r.errors)}`);
    // La mayoría de trabajos antiguos ya tienen las tintas anotadas.
    if (service !== 'piercing' && ago >= 3) {
      const pick = inks.slice(0, 1 + (n % inks.length));
      await updateAnnex(deps, r.consent, {
        brand: pick.map((x) => x[0]), color: pick.map((x) => x[1]),
        lot: pick.map((_, i) => `L${24 + i}${String(1000 + n * 37).slice(0, 4)}`),
        expiry: pick.map(() => `${new Date().getFullYear() + 1}-0${1 + (n % 8)}-15`),
        aemps: pick.map((_, i) => `${7810 + n + i}-TAT`),
        needles: service === 'micropigmentacion' ? 'Nanoagujas 0.18 mm, lote N2291' : 'Cartuchos 3RL y 9M1, lote C5520',
        notes: '', applicator: artist,
      });
    }
  }
}

/** Borra todo y carga los dos estudios de demostración. Devuelve la contraseña de sus cuentas. */
export async function seed(store: Store, pdfs: PdfStorage, password = demoPassword()): Promise<string> {
  await store.reset();
  await pdfs.clear();
  const a = demoStudio({
    slug: 'aguja-fina', name: 'Aguja Fina Tattoo', color: '#111111', services: ['tatuaje', 'piercing'],
    artists: ['Marc Soler', 'Laia Ferrer', 'Àlex Mora'], city: '08700 Igualada', address: 'Carrer de l’Exemple, 12',
    cif: 'B00000000', phone: '938 00 00 00', email: 'hola@agujafina.example',
  });
  const b = demoStudio({
    slug: 'lumiere-estetica', name: 'Lumière Estètica', color: '#8c5a4a', services: ['micropigmentacion'],
    artists: ['Elena Rius'], city: '08700 Igualada', address: 'Passeig de Prova, 5',
    cif: 'B11111111', phone: '938 11 11 11', email: 'info@lumiere.example',
  });
  await store.saveStudio(a);
  await store.saveStudio(b);
  // Cuentas ficticias: un dueño y una empleada en el primero, una dueña en el segundo.
  await store.saveUser(newUser({ studioId: a.id, email: 'dueno@agujafina.example', name: 'Marc Soler', role: 'dueño', password }));
  await store.saveUser(newUser({ studioId: a.id, email: 'equipo@agujafina.example', name: 'Laia Ferrer', role: 'empleado', password }));
  await store.saveUser(newUser({ studioId: b.id, email: 'duena@lumiere.example', name: 'Elena Rius', role: 'dueño', password }));
  await addPeople({ store, pdfs }, a, PEOPLE_A, INK_BRANDS);
  await addPeople({ store, pdfs }, b, PEOPLE_B, PMU_INK);
  const studios = await store.listStudios();
  let clients = 0;
  let consents = 0;
  for (const s of studios) {
    clients += (await store.clientsOf(s.id)).length;
    consents += (await store.consentsOf(s.id)).length;
  }
  console.log(`  Demo cargada: ${studios.length} estudios, ${clients} clientes, ${consents} consentimientos.`);
  console.log(`  Cuentas de la demo: ${(await demoEmails(store)).join(', ')} · contraseña: ${password}`);
  return password;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  loadEnvFile(path.resolve(process.cwd(), '.env'));
  const config = readConfig();
  (async () => {
    const { db, store, pdfs } = await openStore(config);
    await assertSeedAllowed(config, store);
    await seed(store, pdfs);
    await db.close();
  })().catch((err: unknown) => { console.error(err); process.exit(1); });
}

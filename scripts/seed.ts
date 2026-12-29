// Datos de demostración. TODO es ficticio: nombres, documentos, correos (dominio example), marcas de tinta y firmas.
//   npm run seed      → borra los datos actuales y vuelve a cargar la demo
// Solo funciona con DEMO_DATA=true y en una base que solo tenga estudios de la demo (AF-11).
// Pasa por los mismos pasos que en el estudio (firmar, comprobar, registrar sesiones, enviar la copia), así que también
// sirve para probar un perfil de negocio entero. Las fechas se calculan respecto a hoy.
// Es el ÚNICO sitio con datos fijos de demo: la app no tiene ninguno.
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { baseUrl, loadEnvFile, readConfig } from '../src/config.js';
import type { Config } from '../src/config.js';
import { applyChange } from '../src/domain/changes.js';
import { createConsent } from '../src/domain/consents.js';
import type { Deps } from '../src/domain/consents.js';
import { sendDocuments } from '../src/domain/copy.js';
import { DEMO_ANAX, DEMO_ID, isDemoStudio } from '../src/domain/demo.js';
import { SimulatedMailer } from '../src/domain/mailer.js';
import { completeReview, postpone, reviewPlan } from '../src/domain/review.js';
import { DEFAULT_BIRTHDAY } from '../src/domain/studios.js';
import { artistsFor } from '../src/domain/texts.js';
import type { Actor, Consent, ConsentStatus, Signature, Studio } from '../src/domain/types.js';
import { newAnaxUser, newUser } from '../src/domain/users.js';
import { id, madridDate, todayIso } from '../src/domain/util.js';
import { draftFor, recordSession } from '../src/domain/work.js';
import { activeProfile } from '../src/profile/active.js';
import { PRODUCT_COLUMNS } from '../src/profile/types.js';
import type { BusinessProfile, Field, Lang, ServiceDefinition } from '../src/profile/types.js';
import { openStore } from '../src/storage/open-store.js';
import type { Store } from '../src/storage/store.js';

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
  const real = (await store.listStudios()).filter((s) => !isDemoStudio(s));
  if (real.length) throw new Error(`La base tiene ${real.length} estudio(s) que no son de la demo: no se borra nada.`);
}

/** Correos de las cuentas de la demo (para la pista de la pantalla de acceso). */
export async function demoEmails(store: Store): Promise<string[]> {
  const out: string[] = [];
  for (const s of await store.listStudios()) if (isDemoStudio(s)) out.push(...(await store.usersOf(s.id)).map((u) => u.email));
  return out;
}

type StudioInput = Pick<Studio, 'slug' | 'name' | 'legalName' | 'authorization' | 'color' | 'services' | 'artists' | 'city' | 'address' | 'cif' | 'phone' | 'email'> & Partial<Pick<Studio, 'artistServices'>>;

export function demoStudio(input: StudioInput): Studio {
  return {
    id: id(DEMO_ID), artistServices: {}, ...input, logo: null,
    birthday: { ...DEFAULT_BIRTHDAY }, createdAt: new Date().toISOString(),
    status: 'activo', dpa: null, textsApproved: null, closedAt: null, adultsOnly: false,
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

/** Cuestionario con todo «No», salvo lo que se diga. */
export const healthAnswers = (service: Pick<ServiceDefinition, 'health'>, yes: string[] = []): Record<string, boolean> =>
  Object.fromEntries(service.health.map((h) => [h.key, yes.includes(h.key)]));

/** Una respuesta válida para cada campo obligatorio, sea cual sea el perfil. */
export const fieldAnswers = (fields: Field[], known: Record<string, string> = {}): Record<string, string> =>
  Object.fromEntries(fields.map((f) => [f.key, known[f.key] ?? (f.required ? (f.options?.[0]?.value ?? 'Dato de prueba') : '')]));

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

/** Hace `days` días a esa hora, sin pasar nunca de ahora mismo. */
function moment(days: number, hour: number, minutesLater = 0): Date {
  const d = new Date();
  d.setDate(d.getDate() - days);
  d.setHours(hour, ((days * 37) % 45) + minutesLater, 0, 0);
  return new Date(Math.min(d.getTime(), Date.now() - 60000));
}

interface Person {
  name: string;
  surname: string;
  /** Días que faltan para su cumpleaños. */
  birthday: number;
  age: number;
  email?: string;
  /** Acepta promociones. */
  promos?: boolean;
  lang?: Lang;
  service: string;
  zone: string;
  what: string;
  /** Hace cuántos días firmó y a qué hora. */
  ago: number;
  hour: number;
  kiosk?: boolean;
  /** Preguntas de salud contestadas «Sí», con su explicación. */
  yes?: Record<string, string>;
  /** Lo que escribe el equipo sobre esas respuestas o al aplazar. */
  note?: string;
  guardian?: { name: string; relation: string };
  /** En qué ha quedado. */
  ends: ConsentStatus;
  /** Días de cada sesión, contados desde la firma. */
  sessions?: number[];
  reaction?: { after: number; symptoms: string };
}

const PEOPLE: Person[] = [
  { name: 'Laura', surname: 'Puig Serra', birthday: 0, age: 29, email: 'laura.puig@example.com', promos: true, service: 'tatuaje', zone: 'Antebrazo izquierdo', what: 'Ramo de lavanda de línea fina, 12 cm', ago: 2, hour: 11, ends: 'terminado', sessions: [0] },
  { name: 'Jordi', surname: 'Vidal Roca', birthday: 2, age: 34, email: 'jordi.vidal@example.com', promos: true, lang: 'ca', service: 'tatuaje', zone: 'Bessó dret', what: 'Brúixola realista en negre i grisos', ago: 5, hour: 17, ends: 'terminado', sessions: [0] },
  { name: 'Marta', surname: 'Casals Riera', birthday: 9, age: 26, email: 'marta.casals@example.com', promos: true, service: 'piercing', zone: 'Hélix de la oreja izquierda', what: 'Aro de titanio de 8 mm', ago: 1, hour: 12, kiosk: true, ends: 'listo' },
  { name: 'Sergi', surname: 'Font Bosch', birthday: 15, age: 41, service: 'tatuaje', zone: 'Espalda (omóplato)', what: 'Pieza japonesa en varias sesiones', ago: 26, hour: 10, kiosk: true, yes: { medicacion: 'Ibuprofeno algún día suelto por dolor lumbar. Hoy no he tomado.' }, note: 'Puntual y hoy no ha tomado: se puede hacer.', ends: 'en_curso', sessions: [0, 21] },
  { name: 'Núria', surname: 'Pons Martí', birthday: 22, age: 31, email: 'nuria.pons@example.com', service: 'tatuaje', zone: 'Clavícula', what: 'La palabra «respira»', ago: 18, hour: 16, ends: 'terminado', sessions: [0], reaction: { after: 6, symptoms: 'Picor e hinchazón leve en la parte roja del dibujo.' } },
  { name: 'Pau', surname: 'Grau Soler', birthday: 37, age: 23, email: 'pau.grau@example.com', promos: true, service: 'tatuaje', zone: 'Muñeca derecha', what: 'Línea de montañas', ago: 0, hour: 10, ends: 'pendiente' },
  { name: 'Aina', surname: 'Coll Vila', birthday: 48, age: 17, email: 'aina.coll@example.com', lang: 'ca', service: 'piercing', zone: 'Lòbul dret (segon forat)', what: 'Arracada de titani', ago: 0, hour: 9, kiosk: true, guardian: { name: 'Montse Vila Prat', relation: 'Mare' }, ends: 'pendiente' },
  { name: 'David', surname: 'Ribas Costa', birthday: 64, age: 38, email: 'david.ribas@example.com', promos: true, service: 'tatuaje', zone: 'Brazo derecho', what: 'Manga geométrica en negro', ago: 25, hour: 12, yes: { alergias: 'Al látex, me salen ronchas.' }, note: 'Material sin látex y guantes de nitrilo.', ends: 'en_curso', sessions: [0] },
  { name: 'Clara', surname: 'Mas Ferrer', birthday: 90, age: 27, email: 'clara.mas@example.com', promos: true, service: 'tatuaje', zone: 'Costillas', what: 'Golondrina a color', ago: 33, hour: 15, ends: 'revocado' },
  { name: 'Oriol', surname: 'Sala Prat', birthday: 130, age: 45, email: 'oriol.sala@example.com', service: 'laser', zone: 'Tobillo izquierdo', what: 'Quitar un tatuaje negro de hace diez años', ago: 58, hour: 11, ends: 'en_curso', sessions: [1, 50] },
  { name: 'Júlia', surname: 'Torres Camps', birthday: 180, age: 21, email: 'julia.torres@example.com', promos: true, service: 'piercing', zone: 'Aleta de la nariz', what: 'Bola de titanio de 2 mm', ago: 3, hour: 19, ends: 'terminado', sessions: [0] },
  { name: 'Rosa', surname: 'Batlle Pujol', birthday: 4, age: 47, email: 'rosa.batlle@example.com', promos: true, lang: 'ca', service: 'micropigmentacion', zone: 'Celles', what: 'Pèl a pèl, to castany', ago: 6, hour: 10, ends: 'en_curso', sessions: [0] },
  { name: 'Anna', surname: 'Ventura Soler', birthday: 0, age: 39, email: 'anna.ventura@example.com', promos: true, service: 'micropigmentacion', zone: 'Labios', what: 'Labio completo, tono nude', ago: 0, hour: 9, yes: { herpes: 'Calenturas alguna vez en invierno.' }, ends: 'pendiente' },
  { name: 'Carme', surname: 'Valls Roig', birthday: 28, age: 55, service: 'micropigmentacion', zone: 'Párpado superior', what: 'Delineado fino en negro', ago: 4, hour: 17, kiosk: true, yes: { coagulacion: 'Tomo una pastilla para la circulación.' }, note: 'Traerá el informe de su médico antes de empezar.', ends: 'aplazado' },
];

/** Productos ficticios por servicio: [marca, nombre, registro]. */
const PRODUCTS: Record<string, Array<[string, string, string]>> = {
  tatuaje: [['Tintas Ejemplo', 'Negro línea', '901-PE'], ['Tintas Ejemplo', 'Gris medio', '902-PE'], ['Color Prueba', 'Rojo cereza', '903-PE']],
  micropigmentacion: [['Pigmentos Prueba', 'Castaño medio', '904-PE'], ['Pigmentos Prueba', 'Nude rosado', '905-PE']],
  piercing: [['Joyas Ejemplo', 'Titanio ASTM F136, 1,2 × 8 mm', '']],
};
const WORK: Record<string, string> = {
  agujas: '3RL y 9M, lote C5520', aparato: 'Láser de Prueba QS-1, n.º 00001', longitud_onda: '1064', fluencia: '3,2', punto: '4', pulsos: '2 Hz, 180 pulsos',
  reaccion: 'Blanqueamiento inmediato, sin sangrado',
};

const must = <T extends object>(result: T | { errors: Record<string, string> }, what: string): T => {
  if ('errors' in result) throw new Error(`Demo: ${what}: ${JSON.stringify(result.errors)}`);
  return result;
};

/** Cuerpo del formulario del panel que registra una sesión con productos ficticios. */
function sessionBody(service: ServiceDefinition, applicator: string, date: string, n: number, more: boolean): Record<string, unknown> {
  const { products, fields } = service.work;
  const pick = (PRODUCTS[service.key] ?? [['Marca de prueba', 'Producto de prueba', '906-PE']]).slice(0, 1 + (n % 3));
  const cells = (i: number): Record<string, string> => ({
    brand: pick[i]?.[0] ?? '', name: pick[i]?.[1] ?? '', lot: `L${24 + i}${1000 + n * 37}`, expiry: `${madridDate().year + 2}-0${1 + (n % 8)}-15`, registration: pick[i]?.[2] ?? '',
  });
  return {
    date, applicator, more: more ? 'si' : 'no', healthOk: 'on', notes: '',
    ...(products ? Object.fromEntries(PRODUCT_COLUMNS.filter((c) => products.columns[c]).map((c) => [c, pick.map((_, i) => cells(i)[c])])) : {}),
    ...Object.fromEntries(Object.entries(fieldAnswers(fields, WORK)).map(([k, v]) => [`f_${k}`, v])),
  };
}

export interface SeedDeps extends Deps {
  /** Dirección de la web, para los enlaces de los correos simulados. */
  baseUrl: string;
}

async function addPerson(deps: SeedDeps, studio: Studio, service: ServiceDefinition, p: Person, n: number): Promise<void> {
  const { profile, store } = deps;
  const team = artistsFor(studio, service.key);
  const artist = team[n % team.length] ?? studio.name;
  const lang = p.lang && profile.languages.includes(p.lang) ? p.lang : 'es';
  const yes = Object.fromEntries(Object.entries(p.yes ?? {}).filter(([k]) => service.health.some((h) => h.key === k)));
  const document = (k: number): string => fakeDni(45000000 + k * 7919);
  const body = {
    lang, kiosk: p.kiosk === true, firstName: p.name, lastName: p.surname, documentType: 'dni', document: document(n),
    birthDate: birthIn(p.birthday, p.age), phone: `6${String(10000000 + n * 1234567).slice(0, 8)}`, email: p.email ?? '', address: '', supported: false,
    ...(p.guardian ? { guardian: { ...p.guardian, documentType: 'dni', document: document(n + 500), maturityCert: p.age < 16 }, guardianSignature: fakeSignature(n * 13 + 5) } : {}),
    service: service.key, zone: p.zone, description: p.what, artist,
    fields: fieldAnswers(service.fields, { reaccion_sol: 'III', consulta_medica: 'si' }), health: healthAnswers(service, Object.keys(yes)), details: yes,
    checks: { read: true, privacy: true, marketing: p.promos === true, images: n % 3 === 0 }, signature: fakeSignature(n * 97 + p.name.length),
  };
  // IP de un rango reservado para documentación (RFC 5737): no es de nadie.
  const { consent, record } = must(await createConsent(deps, studio, body, { ip: `192.0.2.${30 + n}`, userAgent: UA[n % UA.length], now: moment(p.ago, p.hour) }), `firma de ${p.name}`);
  if (p.ends === 'pendiente') return;

  const actor: Actor = { userId: null, name: artist, ip: null };
  const after = moment(p.ago, p.hour, 12);
  const fresh = async (): Promise<Consent> => (await store.consentById(consent.id)) ?? consent;
  if (p.ends === 'aplazado') {
    must(await postpone(deps, consent, { motivo: p.note ?? 'Prefiere pensarlo mejor.' }, actor, after), `aplazar a ${p.name}`);
    return;
  }
  const before = await store.clientById(studio.id, consent.clientId);
  if (!before) throw new Error('Demo: falta la ficha');
  const checks = Object.fromEntries(reviewPlan(profile, record, before).items.map((i) => [i.key, 'on']));
  const { client } = must(await completeReview(deps, consent, { ...checks, valoracion: p.note ?? '' }, actor, after), `comprobar a ${p.name}`);
  const mail = { store, mailer: new SimulatedMailer(), profile, baseUrl: deps.baseUrl };
  if (client.email) await sendDocuments(mail, { studio, consent, record, client, actor, now: after });
  if (p.ends === 'revocado') must(await applyChange(deps, await fresh(), 'revocar', { motivo: 'Ha cambiado de idea sobre el diseño.' }, actor, moment(p.ago - 1, p.hour)), `revocación de ${p.name}`);

  for (const [i, day] of (p.sessions ?? []).entries()) {
    const at = moment(p.ago - day, p.hour, 90);
    const more = p.ends === 'en_curso' || i < (p.sessions?.length ?? 0) - 1;
    const form = sessionBody(service, artist, todayIso(at), n + i, more);
    const { session } = must(await recordSession(deps, studio, await fresh(), record, draftFor(await store.sessionsOf(consent.id), null) ?? { session: 1, version: 1, previous: null }, form, actor, at), `sesión de ${p.name}`);
    if (client.email) await sendDocuments(mail, { studio, consent, record, client, session, actor, now: at });
  }
  if (p.reaction) {
    const day = moment(p.ago - p.reaction.after, 12);
    must(await applyChange(deps, await fresh(), 'reaccion', { aparicion: todayIso(day), sintomas: p.reaction.symptoms, producto: 'Color Prueba, Rojo cereza', atencion: 'no', comunicada: '' }, actor, day), `reacción de ${p.name}`);
  }
}

/** Estudios de la demo: con el perfil de un solo negocio, el suyo; si no, dos con servicios distintos. */
function demoStudios(profile: BusinessProfile): Studio[] {
  const has = (...keys: string[]): string[] => keys.filter((k) => profile.services.some((s) => s.key === k));
  const common = { color: profile.brand.theme.colors.brand, city: '08700 Igualada', authorization: 'PROVA-0001/2026' };
  if (profile.singleStudio) {
    return [demoStudio({
      ...common, slug: profile.singleStudio, name: profile.brand.name, legalName: 'Titular Ficticio, S.L.', services: profile.services.map((s) => s.key),
      artists: ['Marc Soler', 'Laia Ferrer', 'Elena Rius'], artistServices: { 'Laia Ferrer': has('tatuaje', 'micropigmentacion'), 'Elena Rius': has('piercing', 'laser', 'micropigmentacion') }, address: 'Carrer de l’Exemple, 12', cif: 'B00000000', phone: '938 00 00 00', email: 'hola@demo.example',
    })];
  }
  const main = has('tatuaje', 'piercing', 'laser');
  const beauty = has('micropigmentacion');
  return [
    demoStudio({
      ...common, slug: 'aguja-fina', name: 'Aguja Fina Tattoo', legalName: 'Agulla Fina Exemple, S.L.', services: main.length ? main : profile.services.map((s) => s.key),
      artists: ['Marc Soler', 'Laia Ferrer', 'Àlex Mora'], artistServices: { 'Laia Ferrer': has('tatuaje'), 'Àlex Mora': has('piercing', 'laser') }, address: 'Carrer de l’Exemple, 12', cif: 'B00000000', phone: '938 00 00 00', email: 'hola@agujafina.example',
    }),
    ...(beauty.length ? [demoStudio({
      ...common, slug: 'lumiere-estetica', name: 'Lumière Estètica', legalName: 'Elena Rius', color: '#5b3a4e', services: beauty, authorization: 'PROVA-0002/2026',
      artists: ['Elena Rius'], address: 'Passeig de Prova, 5', cif: '00000000T', phone: '938 11 11 11', email: 'info@lumiere.example',
    })] : []),
  ];
}

/** Borra todo y carga la demo. Devuelve la contraseña de sus cuentas. */
export async function seed(deps: SeedDeps, password = demoPassword()): Promise<string> {
  const { store, profile } = deps;
  await store.reset();
  let n = 0;
  const totals = { clients: 0, consents: 0 };
  if (!profile.singleStudio) await store.saveAnaxUser(newAnaxUser({ email: DEMO_ANAX, name: 'Equipo ANAX', password, until: null }));
  const studios = demoStudios(profile);
  for (const [i, studio] of studios.entries()) {
    await store.saveStudio(studio);
    const domain = i === 0 ? (profile.singleStudio ? 'demo.example' : 'agujafina.example') : 'lumiere.example';
    await store.saveUser(newUser({ studioId: studio.id, email: `${i === 0 ? 'dueno' : 'duena'}@${domain}`, name: studio.artists[0] ?? 'Dueño', role: 'dueño', password }));
    if (i === 0) await store.saveUser(newUser({ studioId: studio.id, email: `equipo@${domain}`, name: studio.artists[1] ?? 'Equipo', role: 'empleado', password }));
    for (const p of PEOPLE) {
      const service = studio.services.includes(p.service) ? profile.services.find((s) => s.key === p.service) : undefined;
      if (service) await addPerson(deps, studio, service, p, ++n);
    }
    totals.clients += (await store.clientsOf(studio.id)).length;
    totals.consents += (await store.consentsOf(studio.id)).length;
  }
  console.log(`  Demo cargada: ${studios.length} estudio(s), ${totals.clients} clientes, ${totals.consents} consentimientos.`);
  console.log(`  Cuentas de la demo: ${[...await demoEmails(store), ...(await store.anaxUsers()).map((u) => `${u.email} (en /anax)`)].join(', ')} · contraseña: ${password}`);
  return password;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  loadEnvFile(path.resolve(process.cwd(), '.env'));
  const config = readConfig();
  (async () => {
    const { db, store, pdfs } = await openStore(config);
    await assertSeedAllowed(config, store);
    await seed({ store, pdfs, profile: activeProfile(config.brandDir), brandDir: config.brandDir, baseUrl: baseUrl(config) });
    await db.close();
  })().catch((err: unknown) => { console.error(err); process.exit(1); });
}

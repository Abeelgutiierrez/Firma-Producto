// El resumen de ANAX: dice qué falla y cómo va cada negocio, sin enseñar nada de sus clientes. Solo datos ficticios.
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import { readConfig } from '../../src/config.js';
import type { Config } from '../../src/config.js';
import { textsVersion } from '../../src/domain/texts.js';
import type { Studio } from '../../src/domain/types.js';
import { newAnaxUser } from '../../src/domain/users.js';
import { AlertHub } from '../../src/ops/alerts.js';
import { studioProblems, systemPieces } from '../../src/ops/status.js';
import type { Piece, SystemInput } from '../../src/ops/status.js';
import type { StudioUsage } from '../../src/storage/store.js';
import { TEST_PASSWORD, TEST_PROFILE, TestMailer, testStudio, validBody } from '../helpers.js';
import { startApp } from '../server.js';
import type { TestApp } from '../server.js';

const HOUR = 3600000;
const DAY = 24 * HOUR;
const NOW = new Date('2027-03-10T12:00:00Z');
const back = (ms: number): string => new Date(NOW.getTime() - ms).toISOString();
const texts = textsVersion(TEST_PROFILE);
const calm: StudioUsage = {
  week: 5, previousWeek: 4, month: 20, total: 90, lastSigned: back(HOUR), waiting: 0, sessions: 12, mailsSent: 20, mailsFailed: 0, people: 2, lastUse: back(HOUR), ownerUntil: null,
};
const ready = testStudio({ textsApproved: texts, legalName: 'Titular Ficticio', cif: 'B00000000', authorization: 'PRUEBA-1', createdAt: back(90 * DAY) });
const problems = (u: Partial<StudioUsage> = {}, s: Partial<Studio> = {}): string => studioProblems({ ...ready, ...s }, { ...calm, ...u }, texts, NOW).map((p) => `${p.level}: ${p.text}`).join('\n');

describe('qué hay que mirar de un negocio', () => {
  it('nada, si todo va bien o está de baja', () => {
    assert.equal(problems(), '');
    assert.equal(problems({ mailsFailed: 3 }, { status: 'baja' }), '');
  });
  it('correos que no salen, primero', () => {
    assert.match(problems({ mailsFailed: 1, waiting: 2 }), /^falla: 1 correo no ha salido[^\n]*\nrevisar: 2 firmas llevan más de 3 días sin comprobar$/);
  });
  it('sin firmas desde hace dos semanas', () => {
    assert.equal(problems({ lastSigned: back(13 * DAY) }), '');
    assert.match(problems({ lastSigned: back(15 * DAY) }), /Lleva 15 días sin firmas/);
    assert.match(problems({ lastSigned: null }), /Todavía no tiene ninguna firma/);
    assert.equal(problems({ lastSigned: null }, { createdAt: back(2 * DAY) }), '', 'recién abierto');
  });
  it('contrato, contraseña, ajustes y textos', () => {
    assert.match(problems({}, { status: 'pendiente' }), /Falta registrar el contrato/);
    assert.match(problems({ ownerUntil: back(-DAY) }), /Todavía no ha entrado/);
    assert.match(problems({ ownerUntil: back(DAY) }), /ha caducado/);
    assert.match(problems({}, { cif: '' }), /Falta en sus ajustes: NIF/);
    assert.match(problems({}, { textsApproved: 'otra' }), /textos han cambiado/);
  });
});

describe('el estado del programa', () => {
  const env = { TSA_URL: 'https://tsa.example', BACKUP_KEYS: 'x', ALERT_EMAIL: 'avisos@anax.example' };
  const config = (over: Partial<Config> = {}): Config => ({ ...readConfig({}), ...over });
  const full = config({ publicUrl: 'https://firma.example', alertEmail: env.ALERT_EMAIL, tsa: { ...readConfig({}).tsa, url: env.TSA_URL }, backup: { ...readConfig({}).backup, keys: env.BACKUP_KEYS } });
  const jobs = [
    { job: 'copia', lastStatus: 'correcta' as const, lastOk: back(5 * HOUR) }, { job: 'conservación', lastStatus: 'correcta' as const, lastOk: back(HOUR) },
    { job: 'cumpleaños', lastStatus: 'con_errores' as const, lastOk: back(HOUR / 4) },
  ];
  const service = { lastMail: back(HOUR), lastMailError: null, stamped: 90, stampsStuck: 0 };
  const see = (name: string, over: Partial<SystemInput> = {}): Piece => {
    const found = systemPieces({ config: full, profile: TEST_PROFILE, mailLive: true, jobs, service, incidents: [], ...over }, NOW).find((p) => p.name === name);
    assert.ok(found, name);
    return found;
  };

  it('en marcha, no falla nada', () => {
    for (const p of systemPieces({ config: full, profile: TEST_PROFILE, mailLive: true, jobs, service, incidents: [] }, NOW)) assert.notEqual(p.level, 'falla', p.name);
    for (const name of ['Programa', 'Correos', 'Sello de tiempo', 'Limpieza de datos']) assert.equal(see(name).level, 'bien', name);
    assert.match(see('Copias de seguridad').text, /solo están en el servidor/);
  });
  it('copias: la última ha fallado, o hace demasiado de la buena', () => {
    assert.equal(see('Copias de seguridad', { jobs: [{ job: 'copia', lastStatus: 'fallida', lastOk: back(20 * HOUR) }] }).level, 'falla');
    assert.equal(see('Copias de seguridad', { jobs: [{ job: 'copia', lastStatus: 'correcta', lastOk: back(31 * HOUR) }] }).level, 'falla');
    assert.equal(see('Copias de seguridad', { jobs: [] }).level, 'revisar');
    assert.match(see('Copias de seguridad', { config: config() }).text, /No se hacen/);
  });
  it('correos: falla solo si el último no salió', () => {
    assert.equal(see('Correos', { service: { ...service, lastMailError: back(HOUR / 2) } }).level, 'falla');
    assert.equal(see('Correos', { service: { ...service, lastMailError: back(2 * HOUR) } }).level, 'bien');
    assert.match(see('Correos', { mailLive: false }).text, /no sale ninguno/);
  });
  it('sellos atascados y errores del servidor', () => {
    assert.match(see('Sello de tiempo', { service: { ...service, stampsStuck: 1 } }).text, /^1 firma sigue sin sello/);
    const incident = (key: string, ms: number) => ({ incidents: [{ key, title: 'Prueba', times: 3, lastAt: back(ms) }] });
    assert.equal(see('Programa', incident('peticion:500', HOUR)).level, 'falla');
    assert.equal(see('Programa', incident('peticion:500', 3 * DAY)).level, 'revisar');
    assert.match(see('Programa', incident('peticion:409', 3 * DAY)).text, /no coincide con su huella/);
  });
});

describe('la pantalla', () => {
  let app: TestApp;
  let other: Studio;
  let cookie = '';
  const mailer = new TestMailer();
  const overview = async (p = '/anax'): Promise<string> => {
    const res = await app.req(p, { headers: { Cookie: cookie } });
    assert.equal(res.status, 200);
    return res.text();
  };
  before(async () => {
    app = await startApp({ mailer });
    other = testStudio({ id: 'st_otro00000001', slug: 'otro-estudio', name: 'Otro Estudio' });
    await app.deps.store.saveStudio(other);
    await app.deps.store.saveAnaxUser(newAnaxUser({ email: 'equipo@anax.example', name: 'Persona de ANAX', password: TEST_PASSWORD, until: null }));
    const res = await app.form('/anax/entrar', { email: 'equipo@anax.example', password: TEST_PASSWORD });
    cookie = /anax_sid=[^;]*/.exec(res.headers.get('set-cookie') ?? '')?.[0] ?? '';
    await app.sign(validBody());
    await app.idle();
  });
  after(() => app.close());
  beforeEach(() => app.as(''));

  it('cuenta las firmas de cada negocio por separado', async () => {
    const usage = await app.deps.store.usage(new Date(), { waitingDays: 3 });
    assert.deepEqual([usage.get(app.studio.id)?.week, usage.get(app.studio.id)?.total, usage.get(other.id)?.total], [1, 1, 0]);
    assert.ok(usage.get(app.studio.id)?.lastSigned);
    assert.deepEqual(await app.deps.store.signedByWeek(new Date(), 4), [0, 0, 0, 1]);
    assert.deepEqual(await app.deps.store.signedByWeek(new Date(Date.now() + 7 * DAY), 4), [0, 0, 1, 0]);
    const later = await app.deps.store.usage(new Date(Date.now() + 8 * DAY), { waitingDays: 3 });
    assert.deepEqual([later.get(app.studio.id)?.week, later.get(app.studio.id)?.previousWeek, later.get(app.studio.id)?.waiting], [0, 1, 1]);
  });

  it('enseña un correo que no sale, y deja de hacerlo al reenviarlo', async () => {
    const at = Date.now() - HOUR;
    const mail = (id: string, status: string, ms: number) => app.deps.db.query(
      `INSERT INTO mails (id, studio_id, client_id, consent_id, kind, recipient, subject, html, created_at, year, status, error)
       SELECT $1, studio_id, client_id, id, 'copia', 'persona@secreta.example', 'Asunto', 'Texto', $2, 2027, $3, 'rechazado: persona@secreta.example' FROM consents LIMIT 1`,
      [id, new Date(at + ms).toISOString(), status]);
    await mail('em_fallido0001', 'error', 0);
    const html = await overview();
    assert.match(html, /1 correo no ha salido/);
    assert.match(html, /cosas? que fallan?/);
    assert.ok(!html.includes('secreta.example'));
    await mail('em_reenviado01', 'enviado', 1000);
    assert.doesNotMatch(await overview(), /no ha salido/);
  });

  it('anota los fallos del programa aunque nadie reciba avisos, sin el detalle', async () => {
    const hub = new AlertHub({ email: '', webhookUrl: '', environment: 'pruebas' }, mailer, () => {}, { record: (k, t) => app.deps.store.noteIncident(k, t, new Date()) });
    for (let i = 0; i < 3; i++) await hub.alert('peticion:500', 'Errores del servidor', 'GET /panel de persona@secreta.example');
    const [incident] = await app.deps.store.incidents(new Date(Date.now() - DAY));
    assert.deepEqual([incident?.key, incident?.times], ['peticion:500', 3]);
    const html = await overview();
    assert.match(html, /3 errores en los últimos 7 días/);
    assert.ok(!html.includes('secreta.example'));
  });

  it('no enseña nada de los clientes, ni en el resumen ni en la ficha', async () => {
    const [client] = await app.deps.db.query<Record<string, string>>('SELECT id, first_name, last_name, dni, email, phone FROM clients LIMIT 1');
    const [consent] = await app.deps.db.query<{ id: string }>('SELECT id FROM consents LIMIT 1');
    assert.ok(client && consent);
    for (const p of ['/anax', `/anax/negocios/${app.studio.id}`]) {
      const html = await overview(p);
      for (const v of [...Object.values(client), consent.id]) assert.ok(!v || !html.includes(v), `${p} enseña «${v}»`);
    }
    assert.match(await overview(`/anax/negocios/${app.studio.id}`), /Firmas en total/);
  });
});

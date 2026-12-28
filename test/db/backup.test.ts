// AF-30 · Copias de seguridad: lo que se restaura es idéntico, una copia dañada no entra y las viejas se van solas.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import { readConfig } from '../../src/config.js';
import { KeyRing } from '../../src/crypto/keys.js';
import { appliedMigrations, migrate, migrationsDir, pendingMigrations, PGliteDb } from '../../src/db/db.js';
import type { Db } from '../../src/db/db.js';
import { eraseClient } from '../../src/domain/clients.js';
import { verifyConsent } from '../../src/domain/verify.js';
import { DbSessions } from '../../src/http/sessions.js';
import { BACKUP_JOB, backupsFor, inspectBackup, localBackups, makeBackup, restoreBackup, rowsOf, runBackupJob, writeBackup } from '../../src/ops/backup.js';
import type { BackupConfig } from '../../src/ops/backup.js';
import { S3Store } from '../../src/ops/s3.js';
import { HttpTsa } from '../../src/stamp/rfc3161.js';
import { stampNext } from '../../src/stamp/worker.js';
import { openStore } from '../../src/storage/open-store.js';
import { PgPdfStorage } from '../../src/storage/pdf-storage.js';
import { PgStore } from '../../src/storage/pg-store.js';
import { clientOf, emptyTestDb, review, sign, TEST_KEYS, testDeps, testStudio, testUser, work, yesTo } from '../helpers.js';
import type { TestDeps } from '../helpers.js';
import { FakeTsa } from '../tsa.js';

const KEYS = KeyRing.parse(KeyRing.generate('c1'));
let deps: TestDeps;
let dir = '';
const opened: Db[] = [];
const target = async (): Promise<Db> => { const db = await emptyTestDb(); opened.push(db); return db; };
const config = (over: Partial<BackupConfig> = {}): BackupConfig => ({ keys: KEYS, dir, days: 30, remote: null, ...over });

const names = async (db: Db): Promise<string[]> =>
  (await db.query<{ name: string }>("SELECT c.relname::text AS name FROM pg_class c WHERE c.relkind = 'r' AND c.relnamespace = current_schema()::regnamespace ORDER BY 1")).map((r) => r.name);
/** Huella de todo lo que hay en cada tabla. */
async function digests(db: Db): Promise<Record<string, string | null>> {
  const out: Record<string, string | null> = {};
  for (const t of await names(db)) {
    if (['sessions', 'rate_limits', 'schema_migrations'].includes(t)) continue;
    out[t] = (await db.query<{ d: string | null }>(`SELECT md5(string_agg(row_to_json(t)::text, '|' ORDER BY row_to_json(t)::text COLLATE "C")) AS d FROM "${t}" t`))[0]?.d ?? null;
  }
  return out;
}

before(async () => {
  deps = await testDeps();
  const studio = testStudio({ name: 'Estudio «Línea» \u2028 raro' });
  const owner = testUser(studio, 'dueño');
  await deps.store.saveStudio(studio);
  await deps.store.saveUser(owner);
  const { consent } = await sign(deps, studio, yesTo({ alergias: 'Dato ficticio\ncon salto de línea' }));
  await work(deps, studio, await review(deps, consent));
  const fake = new FakeTsa();
  await stampNext({ store: deps.store, pdfs: deps.pdfs, tsa: new HttpTsa({ url: 'https://sellos.example', trust: [fake.trust] }, fake.fetch) }, new Date());
  assert.equal((await deps.store.stampOf(consent.id))?.status, 'sellado');
  const { consent: other } = await sign(deps, studio, { firstName: 'Bloqueada', document: '00000001R' });
  await eraseClient(deps, await clientOf(deps, other), 36, new Date());
  await deps.store.logAccess({ studioId: studio.id, userId: owner.id, action: 'ver_consentimiento', target: consent.id, ip: '192.0.2.1' });
  await new DbSessions(deps.db, { secure: false }).start({ studioId: studio.id, userId: owner.id });
});
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'copias-')); });
after(async () => { for (const db of opened) await db.close(); });

describe('hacer y restaurar', () => {
  it('la base restaurada es idéntica y lo firmado se sigue pudiendo comprobar', async () => {
    const { name, summary } = await makeBackup(deps.db, config());
    const file = path.join(dir, name);
    const raw = fs.readFileSync(file).toString('latin1');
    for (const clear of ['Prueba', 'consents', 'estudio-prueba', '12345678Z']) assert.ok(!raw.includes(clear), `«${clear}» no se lee en el fichero`);
    assert.ok(rowsOf(summary) > 15 && summary.tables.consents === 2);
    assert.ok(!('sessions' in summary.tables), 'las sesiones abiertas no se copian');

    const db = await target();
    const restored = await restoreBackup(db, KEYS, file);
    assert.deepEqual(restored, summary);
    assert.deepEqual(await digests(db), await digests(deps.db));
    assert.equal((await db.query('SELECT 1 FROM sessions')).length, 0);

    const copy = { ...deps, db, store: new PgStore(db, TEST_KEYS), pdfs: new PgPdfStorage(db, TEST_KEYS) };
    const [studio] = await copy.store.listStudios();
    assert.ok(studio);
    const consents = await copy.store.consentsOf(studio.id);
    for (const c of consents) assert.ok((await verifyConsent(copy, c)).ok);
    // Y se puede seguir trabajando: los contadores siguen por donde iban y las protecciones están puestas.
    await copy.store.logAccess({ studioId: studio.id, userId: null, action: 'ver_consentimiento', target: 'cs_x', ip: '192.0.2.1' });
    await sign(copy, studio, { document: '00000002W' });
    await assert.rejects(db.query("UPDATE consent_records SET data = 'x'"), /solo se pueden añadir filas/);
  });

  it('un byte cambiado, un final cortado, otra clave u otro fichero no entran, y la base se queda vacía', async () => {
    const { name } = await makeBackup(deps.db, config());
    const good = fs.readFileSync(path.join(dir, name));
    const attempt = async (bytes: Buffer, message: RegExp, keys = KEYS): Promise<void> => {
      const file = path.join(dir, 'mala.copia');
      fs.writeFileSync(file, bytes);
      const db = await target();
      await assert.rejects(restoreBackup(db, keys, file), message);
      assert.deepEqual(await names(db), [], 'no se ha creado ni una tabla');
    };
    const changed = Buffer.from(good);
    changed[Math.floor(good.length / 2)]! ^= 1;
    await attempt(changed, /dañada o incompleta/);
    await attempt(good.subarray(0, good.length - 100), /dañada o incompleta/);
    await attempt(good, /Falta la clave «c1»/, KeyRing.parse(KeyRing.generate('c2')));
    await attempt(good, /dañada o incompleta/, KeyRing.parse(KeyRing.generate('c1')));
    await attempt(Buffer.from('%PDF-1.7\nno es una copia'), /no es una copia de ANAX Firma/);
    await attempt(Buffer.alloc(0), /no es una copia/);
  });

  it('nunca escribe encima de datos', async () => {
    const { name } = await makeBackup(deps.db, config());
    const file = path.join(dir, name);
    const before = await digests(deps.db);
    await assert.rejects(restoreBackup(deps.db, KEYS, file), /ya tiene datos/);
    assert.deepEqual(await digests(deps.db), before);
  });

  it('una copia de una versión anterior se restaura como era y luego se actualiza; una de una versión futura se rechaza', async () => {
    const all = fs.readdirSync(migrationsDir()).filter((f) => f.endsWith('.sql')).sort();
    const old = await target();
    await migrate(old, migrationsDir(), all.slice(0, 12));
    await old.exec("INSERT INTO studios (id, slug, name, services, city, address, phone, email, cif, color, artists, birthday, created_at) SELECT 'st_viejo', 'viejo', 'Estudio viejo', '{tattoo}', '', '', '', '', '', '#112233', '{}', '{}', now()");
    assert.deepEqual(await pendingMigrations(old), all.slice(12));
    const file = path.join(dir, 'vieja.copia');
    await writeBackup(old, KEYS, file, new Date());
    const db = await target();
    assert.equal((await restoreBackup(db, KEYS, file)).migrations.length, 12);
    assert.deepEqual(await migrate(db), all.slice(12));
    const current = await target();
    await migrate(current);
    await assert.rejects(restoreBackup(current, KEYS, file), /tablas de otra versión/, 'la app ya había arrancado con esa base');
    assert.equal((await db.query<{ legal_name: string }>("SELECT legal_name FROM studios WHERE id = 'st_viejo'"))[0]?.legal_name, '');

    const { name } = await makeBackup(deps.db, config());
    const shorter = path.join(dir, 'migraciones');
    fs.mkdirSync(shorter);
    for (const f of all.slice(0, 12)) fs.copyFileSync(path.join(migrationsDir(), f), path.join(shorter, f));
    await assert.rejects(restoreBackup(await target(), KEYS, path.join(dir, name), shorter), /versión más nueva/);
  });
});

describe('antes de actualizar una base con datos', () => {
  const versionOf = async (dataDir: string): Promise<number> => {
    const db = await PGliteDb.open(path.join(dataDir, 'pglite'));
    try { return (await appliedMigrations(db)).length; } finally { await db.close(); }
  };

  it('hace una copia; si no puede, no la toca y la app no arranca', async () => {
    const all = fs.readdirSync(migrationsDir()).filter((f) => f.endsWith('.sql')).sort();
    const dataDir = path.join(dir, 'datos');
    const old = await PGliteDb.open(path.join(dataDir, 'pglite'));
    await migrate(old, migrationsDir(), all.slice(0, 12));
    await old.close();
    const env = { DATA_DIR: dataDir, DATA_KEYS: KeyRing.generate('k1'), BACKUP_KEYS: KeyRing.generate('c1'), BACKUP_DIR: path.join(dir, 'copias-previas') };
    const blocked = path.join(dir, 'no-es-carpeta');
    fs.writeFileSync(blocked, '');
    await assert.rejects(openStore(readConfig({ ...env, BACKUP_DIR: blocked })));
    assert.equal(await versionOf(dataDir), 12);

    const log = console.log;
    console.log = () => {};
    try {
      await (await openStore(readConfig(env))).db.close();
      assert.equal(await versionOf(dataDir), all.length);
      const [name, ...rest] = localBackups(env.BACKUP_DIR);
      assert.ok(name && !rest.length);
      assert.equal((await inspectBackup(path.join(env.BACKUP_DIR, name), KeyRing.parse(env.BACKUP_KEYS))).migrations.length, 12, 'la copia es de como estaba');
      await (await openStore(readConfig(env))).db.close();
      assert.equal(localBackups(env.BACKUP_DIR).length, 1, 'sin nada que actualizar no hace otra');
    } finally {
      console.log = log;
    }
  });
});

describe('la copia de cada día', () => {
  const alerts: string[] = [];
  const job = (cfg: BackupConfig, now: Date): ReturnType<typeof runBackupJob> =>
    runBackupJob({ db: deps.db, store: deps.store, config: cfg, alerts: { alert: async (key) => { alerts.push(key); } }, log: () => {} }, now);
  beforeEach(async () => { alerts.length = 0; await deps.db.query('DELETE FROM job_runs'); });

  it('se hace una al día, en hora de España', async () => {
    assert.ok(await job(config(), new Date('2026-07-01T10:00:00Z')));
    assert.equal(await job(config(), new Date('2026-07-01T11:00:00Z')), null);
    assert.equal(await job(config(), new Date('2026-07-01T21:59:00Z')), null, 'en España todavía es día 1');
    assert.ok(await job(config(), new Date('2026-07-01T22:01:00Z')), 'en España ya es día 2');
    assert.equal(localBackups(dir).length, 2);
  });

  it('si falla avisa, no deja restos y lo reintenta', async () => {
    const file = path.join(dir, 'ocupado');
    fs.writeFileSync(file, '');
    assert.equal(await job(config({ dir: file }), new Date('2026-07-01T10:00:00Z')), null);
    assert.deepEqual(alerts, ['copia:fallida']);
    assert.equal((await deps.store.lastJobRun(BACKUP_JOB))?.status, 'fallida');
    assert.ok(await job(config(), new Date('2026-07-01T11:00:00Z')));
    assert.ok(fs.readdirSync(dir).every((f) => !f.endsWith('.parcial')));
  });

  it('si otra instancia la está haciendo no se repite, y si se quedó colgada sí', async () => {
    await deps.store.startJobRun(BACKUP_JOB, new Date('2026-07-01T10:00:00Z'));
    assert.equal(await job(config(), new Date('2026-07-01T11:00:00Z')), null);
    assert.ok(await job(config(), new Date('2026-07-01T12:30:00Z')));
  });

  it('borra las que han cumplido su plazo y no toca nada más', async () => {
    const put = (name: string): void => fs.writeFileSync(path.join(dir, name), '');
    put('firma-20260501T030000Z-aaaa.copia');
    put('firma-20260620T030000Z-bbbb.copia');
    put('firma-20260620T030000Z-cccc.copia.parcial');
    put('firma-notas.txt');
    await makeBackup(deps.db, config(), new Date('2026-07-01T10:00:00Z'));
    const left = fs.readdirSync(dir).sort();
    assert.equal(left.length, 3);
    assert.ok(left.includes('firma-20260620T030000Z-bbbb.copia') && left.includes('firma-notas.txt'));
  });

  it('si después de la copia alguien pide que se borren sus datos, se hace otra', async () => {
    assert.ok(await job(config(), new Date(Date.now() - 1000)));
    assert.equal(await job(config(), new Date()), null, 'la de hoy ya está');
    const studio = (await deps.store.listStudios())[0];
    assert.ok(studio);
    await deps.store.logAccess({ studioId: studio.id, userId: null, action: 'suprimir_cliente', target: 'cl_borrado', ip: null });
    assert.ok(await job(config(), new Date(Date.now() + 1000)), 'la de hoy todavía llevaba a esa persona');
    assert.equal(await job(config(), new Date(Date.now() + 2000)), null, 'y con una basta');
    assert.equal(localBackups(dir).length, 2);
  });
});

describe('fuera del servidor (S3)', () => {
  const objects = new Map<string, Buffer>();
  let server: http.Server;
  let refuse = false;
  before(async () => {
    server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c)).on('end', () => {
        const body = Buffer.concat(chunks);
        const url = new URL(req.url ?? '', 'http://x');
        const name = url.pathname.replace('/copias/', '');
        if (refuse || !/^AWS4-HMAC-SHA256 Credential=CLAVE\/\d{8}\/eu-1\/s3\/aws4_request,/.test(req.headers.authorization ?? '')
          || crypto.createHash('sha256').update(body).digest('hex') !== req.headers['x-amz-content-sha256']) {
          return void res.writeHead(403).end('<Error><Code>AccessDenied</Code></Error>');
        }
        if (req.method === 'PUT') { objects.set(name, body); return void res.end(); }
        if (req.method === 'DELETE') { objects.delete(name); return void res.writeHead(204).end(); }
        if (url.searchParams.has('list-type')) {
          // De una en una, para probar las páginas.
          const keys = [...objects.keys()].sort();
          const at = Number(url.searchParams.get('continuation-token') ?? 0);
          return void res.end(`<ListBucketResult>${keys[at] ? `<Contents><Key>${keys[at]}</Key></Contents>` : ''}${at + 1 < keys.length ? `<NextContinuationToken>${at + 1}</NextContinuationToken>` : ''}</ListBucketResult>`);
        }
        const found = objects.get(name);
        return void (found ? res.end(found) : res.writeHead(404).end('<Error><Code>NoSuchKey</Code></Error>'));
      });
    });
    await new Promise<void>((r) => { server.listen(0, '127.0.0.1', r); });
  });
  after(() => { server.close(); server.closeAllConnections(); });
  const remote = (): S3Store => new S3Store({ endpoint: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`, region: 'eu-1', bucket: 'copias', accessKey: 'CLAVE', secretKey: 'SECRETO' });

  it('sube la copia, borra las vencidas de los dos sitios y se puede recuperar desde fuera', async () => {
    objects.set('firma-20260501T030000Z-aaaa.copia', Buffer.from('vieja'));
    objects.set('firma-20260620T030000Z-bbbb.copia', Buffer.from('en plazo'));
    fs.writeFileSync(path.join(dir, 'firma-20260620T030000Z-bbbb.copia'), '');
    const { name } = await makeBackup(deps.db, config({ remote: remote() }), new Date('2026-07-01T10:00:00Z'));
    assert.deepEqual([...objects.keys()].sort(), ['firma-20260620T030000Z-bbbb.copia', name].sort());
    assert.deepEqual(localBackups(dir), [name], 'en el servidor solo se quedan las de los últimos días');
    const back = path.join(dir, 'traida.copia');
    await remote().get(name, back);
    assert.equal((await inspectBackup(back, KEYS)).tables.consents, 2);
  });

  it('si el almacén la rechaza, la copia cuenta como fallida pero queda en el servidor', async () => {
    refuse = true;
    try {
      await assert.rejects(makeBackup(deps.db, config({ remote: remote() })), /ha respondido 403 \(AccessDenied\)/);
      assert.equal(localBackups(dir).length, 1);
    } finally {
      refuse = false;
    }
  });
});

describe('configuración', () => {
  it('sin claves no hay copias; con la misma clave de los datos, no arranca', () => {
    const data = KeyRing.generate('k1');
    assert.equal(backupsFor(readConfig({})), null);
    assert.throws(() => backupsFor(readConfig({ DATA_KEYS: data, BACKUP_KEYS: data.replace('k1', 'c1') })), /distinta/);
    const cfg = backupsFor(readConfig({ DATA_KEYS: data, BACKUP_KEYS: KeyRing.generate('c1'), DATA_DIR: '/datos' }));
    assert.ok(cfg && cfg.days === 30 && cfg.remote === null && cfg.dir.endsWith('copias'));
    assert.throws(() => readConfig({ BACKUP_S3_ENDPOINT: 'https://s3.example', BACKUP_S3_REGION: 'eu-1' }), /BACKUP_S3_BUCKET, BACKUP_S3_ACCESS_KEY, BACKUP_S3_SECRET_KEY/);
  });
});

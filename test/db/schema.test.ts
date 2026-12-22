// AF-6 · El esquema se crea desde cero y protege lo firmado.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { migrate, PGliteDb } from '../../src/db/db.js';
import type { Db } from '../../src/db/db.js';
import { openTestDb } from '../helpers.js';

describe('esquema (AF-6)', () => {
  let db: Db;
  before(async () => { db = await openTestDb(); });
  after(async () => { await db.close(); });

  it('las migraciones se aplican desde cero y una sola vez', async () => {
    const fresh = await PGliteDb.open();
    assert.deepEqual(await migrate(fresh), ['001_esquema_inicial.sql', '002_pdfs_cifrados.sql']);
    assert.deepEqual(await migrate(fresh), []);
    await fresh.close();
  });

  it('crea todas las tablas', async () => {
    const tables = (await db.query<{ t: string }>(
      "SELECT table_name AS t FROM information_schema.tables WHERE table_schema = current_schema() ORDER BY 1")).map((r) => r.t);
    for (const t of ['studios', 'studio_users', 'clients', 'consents', 'consent_health', 'consent_annexes', 'mails', 'sessions', 'access_log']) {
      assert.ok(tables.includes(t), `falta la tabla ${t}`);
    }
  });

  it('toda tabla con datos de un estudio tiene studio_id obligatorio e indexado', async () => {
    const cols = await db.query<{ t: string; nullable: string }>(
      "SELECT table_name AS t, is_nullable AS nullable FROM information_schema.columns WHERE table_schema = current_schema() AND column_name = 'studio_id'");
    assert.equal(cols.length, 9);
    for (const c of cols) assert.equal(c.nullable, 'NO', `${c.t}.studio_id admite NULL`);
    const idx = await db.query<{ t: string }>("SELECT tablename AS t FROM pg_indexes WHERE schemaname = current_schema() AND indexdef LIKE '%(studio_id%'");
    const indexed = new Set(idx.map((r) => r.t));
    for (const c of cols) assert.ok(indexed.has(c.t), `${c.t}.studio_id sin índice`);
  });

  it('lo firmado no se puede modificar, pero el PDF vigente sí (anexo)', async () => {
    await db.exec(`
      INSERT INTO studios (id, slug, name, color, salt, password_hash, birthday, created_at)
        VALUES ('st_1', 'estudio', 'Estudio', '#000000', 's', 'h', '{}', now());
      INSERT INTO clients (id, studio_id, first_name, last_name, dni, birth_date, created_at, updated_at)
        VALUES ('cl_1', 'st_1', 'Ana', 'Ficticia', '00000000T', '1990-01-01', now(), now());
      INSERT INTO consents (id, studio_id, client_id, created_at, service, zone, age_at_signing, checks, signature,
        public_token, signed_at, ip, user_agent, consent_version, sign_hash, pdf_file, pdf_hash)
        VALUES ('cs_1', 'st_1', 'cl_1', now(), 'tatuaje', 'Brazo', 36, '{}', '{}', 'tok', now(), '192.0.2.1', 'UA', 'v1',
        repeat('a', 64), 'cs_1.pdf', 'h1');`);
    await db.query("UPDATE consents SET pdf_version = 2, pdf_hash = 'h2' WHERE id = 'cs_1'");
    await assert.rejects(db.query("UPDATE consents SET sign_hash = repeat('b', 64) WHERE id = 'cs_1'"), /no se puede modificar/);
    await assert.rejects(db.query("UPDATE consents SET zone = 'Pierna' WHERE id = 'cs_1'"), /no se puede modificar/);
    const [row] = await db.query<{ sign_hash: string; pdf_version: number }>("SELECT sign_hash, pdf_version FROM consents WHERE id = 'cs_1'");
    assert.equal(row?.sign_hash, 'a'.repeat(64));
    assert.equal(row?.pdf_version, 2);
  });

  it('una transacción fallida no deja nada a medias', async () => {
    await assert.rejects(db.tx(async (q) => {
      await q.query("INSERT INTO access_log (studio_id, action) VALUES ('st_1', 'prueba')");
      throw new Error('fallo a propósito');
    }));
    const [n] = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM access_log');
    assert.equal(n?.n, 0);
  });
});

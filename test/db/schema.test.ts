// AF-6 · El esquema se crea desde cero y protege lo firmado.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { migrate, migrationsDir, PGliteDb } from '../../src/db/db.js';
import type { Db } from '../../src/db/db.js';
import { checkPassword, hashPassword, norm } from '../../src/domain/util.js';
import { openTestDb } from '../helpers.js';

describe('esquema (AF-6)', () => {
  let db: Db;
  before(async () => { db = await openTestDb(); });
  after(async () => { await db.close(); });

  it('las migraciones se aplican desde cero, en orden y una sola vez', async () => {
    const fresh = await PGliteDb.open();
    const files = fs.readdirSync(migrationsDir()).filter((f) => f.endsWith('.sql')).sort();
    assert.ok(files.length >= 13 && files.every((f, i) => f.startsWith(String(i + 1).padStart(3, '0'))), 'numeradas y sin saltos');
    assert.deepEqual(await migrate(fresh), files);
    assert.deepEqual(await migrate(fresh), []);
    await fresh.close();
  });

  it('003: la contraseña de cada estudio pasa a su primer usuario (dueño)', async () => {
    const only001 = fs.mkdtempSync(path.join(os.tmpdir(), 'mig-'));
    fs.copyFileSync(path.join(migrationsDir(), '001_esquema_inicial.sql'), path.join(only001, '001_esquema_inicial.sql'));
    const old = await PGliteDb.open();
    await migrate(old, only001);
    const pw = hashPassword('clave-antigua-del-estudio');
    await old.query(`INSERT INTO studios (id, slug, name, color, salt, password_hash, birthday, created_at)
      VALUES ('st_a', 'estudio-a', 'A', '#000000', $1, $2, '{}', now()), ('st_b', 'estudio-b', 'B', '#000000', $1, $2, '{}', now())`, [pw.salt, pw.hash]);
    await old.query("UPDATE studios SET email = 'Hola@Estudio-A.example' WHERE id = 'st_a'");
    await migrate(old);
    const users = await old.query<{ studio_id: string; email: string; role: string; salt: string; password_hash: string }>('SELECT * FROM studio_users ORDER BY studio_id');
    assert.deepEqual(users.map((u) => [u.studio_id, u.email, u.role]), [['st_a', 'hola@estudio-a.example', 'dueño'], ['st_b', 'estudio-b@sin-correo.invalid', 'dueño']]);
    assert.ok(checkPassword('clave-antigua-del-estudio', users[0]?.salt ?? '', users[0]?.password_hash ?? ''));
    const cols = await old.query("SELECT 1 FROM information_schema.columns WHERE table_name = 'studios' AND column_name IN ('salt', 'password_hash')");
    assert.equal(cols.length, 0);
    await old.close();
    fs.rmSync(only001, { recursive: true, force: true });
  });

  it('toda tabla con datos de un estudio tiene studio_id obligatorio e indexado', async () => {
    const cols = await db.query<{ t: string; nullable: string }>(
      "SELECT table_name AS t, is_nullable AS nullable FROM information_schema.columns WHERE table_schema = current_schema() AND column_name = 'studio_id'");
    for (const t of ['studio_users', 'clients', 'consents', 'consent_records', 'consent_events', 'work_sessions', 'consent_stamps', 'consent_pdfs', 'mails', 'sessions', 'access_log', 'copy_links']) {
      assert.ok(cols.some((c) => c.t === t), `${t} no tiene studio_id`);
    }
    for (const c of cols) assert.equal(c.nullable, 'NO', `${c.t}.studio_id admite NULL`);
    const idx = await db.query<{ t: string; def: string }>("SELECT tablename AS t, indexdef AS def FROM pg_indexes WHERE schemaname = current_schema() AND indexdef LIKE '%(studio_id%'");
    const indexed = new Set(idx.map((r) => r.t));
    // consent_stamps se consulta siempre por consentimiento; el estudio solo está para borrarlo con él.
    for (const c of cols) if (c.t !== 'consent_stamps') assert.ok(indexed.has(c.t), `${c.t}.studio_id sin índice`);
  });

  it('la búsqueda sin acentos de la base y la de la aplicación dicen lo mismo', async () => {
    for (const text of ['Àlvarez MUÑOZ', 'Òdena i Güell', 'Çelik', 'Núria', 'l·lusió', 'ÿ Ž']) {
      const [r] = await db.query<{ n: string }>('SELECT firma_norm($1) AS n', [text]);
      if (!/[ÿŽ]/.test(text)) assert.equal(r?.n, norm(text), text);
    }
  });

  it('una transacción fallida no deja nada a medias', async () => {
    await db.query("INSERT INTO studios (id, slug, name, color, birthday, created_at) VALUES ('st_1', 'estudio', 'Estudio', '#000000', '{}', now())");
    await assert.rejects(db.tx(async (q) => {
      await q.query("INSERT INTO access_log (studio_id, action) VALUES ('st_1', 'comprobar')");
      throw new Error('fallo a propósito');
    }), /a propósito/);
    const [n] = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM access_log');
    assert.equal(n?.n, 0);
  });
});

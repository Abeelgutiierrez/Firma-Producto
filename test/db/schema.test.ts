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
    assert.deepEqual(await migrate(fresh), ['001_esquema_inicial.sql', '002_pdfs_cifrados.sql', '003_usuarios.sql', '004_limites.sql', '005_registro_accesos.sql', '006_correos.sql', '007_copia_cliente.sql', '008_contrasenas.sql', '009_baja_comercial.sql', '010_cumpleanos_fiable.sql', '011_alta_estudios.sql', '012_conservacion.sql']);
    assert.deepEqual(await migrate(fresh), []);
    await fresh.close();
  });

  it('003: la contraseña de cada estudio pasa a su primer usuario (dueño)', async () => {
    const fs = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');
    const { migrationsDir } = await import('../../src/db/db.js');
    const { hashPassword, checkPassword } = await import('../../src/domain/util.js');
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
    assert.equal(cols.length, 12);
    for (const c of cols) assert.equal(c.nullable, 'NO', `${c.t}.studio_id admite NULL`);
    const idx = await db.query<{ t: string }>("SELECT tablename AS t FROM pg_indexes WHERE schemaname = current_schema() AND indexdef LIKE '%(studio_id%'");
    const indexed = new Set(idx.map((r) => r.t));
    for (const c of cols) assert.ok(indexed.has(c.t), `${c.t}.studio_id sin índice`);
  });

  it('lo firmado no se puede modificar, pero el PDF vigente sí (anexo)', async () => {
    await db.exec(`
      INSERT INTO studios (id, slug, name, color, birthday, created_at)
        VALUES ('st_1', 'estudio', 'Estudio', '#000000', '{}', now());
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

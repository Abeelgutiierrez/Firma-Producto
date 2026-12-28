// AF-28 · Si Postgres se reinicia, la app sigue viva y se reconecta sola. Necesita Postgres real (el CI).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PgDb } from '../../src/db/db.js';
import type { Queryable } from '../../src/db/db.js';

const url = process.env.TEST_DATABASE_URL ?? '';

describe('reconexión a Postgres (AF-28)', { skip: url ? false : 'sin TEST_DATABASE_URL' }, () => {
  const pidOf = async (q: Queryable): Promise<number> => (await q.query<{ pid: number }>('SELECT pg_backend_pid() AS pid'))[0]?.pid ?? 0;
  const pause = (): Promise<void> => new Promise((r) => { setTimeout(r, 200); });

  it('una conexión en reposo cortada no cierra el proceso y la siguiente consulta funciona', async () => {
    const db = new PgDb(url);
    const admin = new PgDb(url);
    const pid = await pidOf(db);
    await admin.query('SELECT pg_terminate_backend($1)', [pid]);
    await pause();
    assert.notEqual(await pidOf(db), pid);
    await db.close();
    await admin.close();
  });

  it('una conexión cortada a mitad de una transacción da error y no se reutiliza', async () => {
    const db = new PgDb(url);
    const admin = new PgDb(url);
    let pid = 0;
    await assert.rejects(db.tx(async (q) => {
      pid = await pidOf(q);
      await admin.query('SELECT pg_terminate_backend($1)', [pid]);
      await pause();
      await q.query('SELECT 1');
    }));
    assert.notEqual(await pidOf(db), pid);
    await db.close();
    await admin.close();
  });
});

// AF-42 · Dos instancias que arrancan a la vez no aplican dos veces la misma migración.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { migrate } from '../../src/db/db.js';
import type { Db } from '../../src/db/db.js';
import { emptyTestDb } from '../helpers.js';

let db: Db;
let dir = '';

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'migraciones-'));
  fs.writeFileSync(path.join(dir, '001_uno.sql'), 'CREATE TABLE cuenta (n int); INSERT INTO cuenta VALUES (1);');
  fs.writeFileSync(path.join(dir, '002_dos.sql'), 'INSERT INTO cuenta VALUES (2);');
  db = await emptyTestDb();
});
after(async () => { await db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

describe('migraciones', () => {
  it('varias a la vez aplican cada una una sola vez', async () => {
    const runs = await Promise.all([migrate(db, dir), migrate(db, dir), migrate(db, dir)]);
    assert.deepEqual(runs.flat().sort(), ['001_uno.sql', '002_dos.sql']);
    assert.deepEqual((await db.query<{ n: number }>('SELECT n FROM cuenta ORDER BY n')).map((r) => r.n), [1, 2]);
    assert.deepEqual(await migrate(db, dir), []);
  });
});

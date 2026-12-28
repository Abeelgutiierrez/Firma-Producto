// AF-35 · Lo firmado y su historial no se pueden cambiar, y «Verificar» encuentra cualquier manipulación.
// Las pruebas atacan la base directamente, como lo haría alguien con acceso a ella pero sin las claves.
import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { applyChange } from '../../src/domain/changes.js';
import { buildDossier } from '../../src/domain/dossier.js';
import type { Consent, Studio } from '../../src/domain/types.js';
import { sha256 } from '../../src/domain/util.js';
import { statusAfter, verifyConsent } from '../../src/domain/verify.js';
import type { IntegrityReport } from '../../src/domain/verify.js';
import { ACTOR, current, fakeDni, review, sign, testDeps, testStudio, work } from '../helpers.js';
import type { TestDeps } from '../helpers.js';

let deps: TestDeps;
let studio: Studio;
let consent: Consent;

/** Cambia la base quitando antes todas las protecciones: lo que podría hacer su administrador. */
async function attack(sql: string, params: unknown[] = []): Promise<void> {
  await deps.db.tx(async (q) => {
    const tables = ['consents', 'consent_records', 'consent_events', 'work_sessions', 'consent_pdfs'];
    for (const t of tables) await q.query(`ALTER TABLE ${t} DISABLE TRIGGER USER`);
    await q.query(sql, params);
    for (const t of tables) await q.query(`ALTER TABLE ${t} ENABLE TRIGGER USER`);
  });
}
const verify = async (): Promise<IntegrityReport> => verifyConsent(deps, await current(deps, consent));
const wrong = (r: IntegrityReport): string[] => r.checks.filter((c) => c.result === 'mal').map((c) => c.name);

beforeEach(async () => {
  deps = await testDeps();
  studio = testStudio();
  await deps.store.saveStudio(studio);
  consent = await work(deps, studio, await review(deps, (await sign(deps, studio)).consent));
});

describe('lo firmado está protegido en la propia base', () => {
  it('no se puede cambiar ni borrar nada, ni desde fuera de la aplicación', async () => {
    for (const sql of [
      "UPDATE consents SET zone = 'Pierna'", "UPDATE consents SET sign_hash = repeat('b', 64)", "UPDATE consents SET signer_name = 'Otra'",
    ]) await assert.rejects(deps.db.query(sql), /no se puede modificar/, sql);
    for (const sql of [
      "UPDATE consent_records SET data = 'x'", 'DELETE FROM consent_records', "UPDATE consent_events SET user_name = 'Otra'", 'DELETE FROM consent_events WHERE seq = 2',
      "UPDATE work_sessions SET applicator = 'Otra'", 'DELETE FROM work_sessions', 'DELETE FROM consent_pdfs', 'DELETE FROM consents',
    ]) await assert.rejects(deps.db.query(sql), /solo se pueden añadir/, sql);
    assert.deepEqual(wrong(await verify()), []);
  });

  it('el permiso para cambiar la clave solo deja tocar lo cifrado', async () => {
    const rekey = (sql: string): Promise<unknown> => deps.db.tx(async (q) => {
      await q.query("SELECT set_config('firma.cambio_clave', 'on', true)");
      await q.query(sql);
    });
    await assert.rejects(rekey("UPDATE work_sessions SET applicator = 'Otra'"), /solo se pueden añadir/);
    await assert.rejects(rekey("UPDATE consent_events SET kind = 'nota'"), /solo se pueden añadir/);
    await assert.rejects(rekey('DELETE FROM consent_events'), /solo se pueden añadir/);
  });
});

describe('verificar un consentimiento', () => {
  it('sin tocar nada, todo está bien y lo que no se puede saber se dice', async () => {
    const r = await verify();
    assert.ok(r.ok);
    assert.deepEqual(r.checks.map((c) => [c.name, c.result]), [
      ['Datos firmados', 'bien'], ['Historial', 'bien'], ['PDF firmado', 'bien'], ['Justificante de la sesión 1', 'bien'], ['Sello de tiempo', 'no_consta'],
    ]);
  });

  it('encuentra cada manipulación, aunque se quiten las protecciones de la base', async () => {
    const other = (await sign(deps, studio, { document: fakeDni(2) })).consent;
    const cases: Array<[string, string, unknown[], string[]]> = [
      ['copia de lo firmado cambiada por la de otro', 'UPDATE consent_records SET data = (SELECT data FROM consent_records WHERE consent_id = $2) WHERE consent_id = $1', [consent.id, other.id], ['Datos firmados']],
      ['copia de lo firmado borrada', 'DELETE FROM consent_records WHERE consent_id = $1', [consent.id], ['Datos firmados']],
      ['huella cambiada', "UPDATE consents SET sign_hash = repeat('b', 64) WHERE id = $1", [consent.id], ['Datos firmados', 'Historial']],
      ['nombre de quien lo hizo cambiado', "UPDATE consent_events SET user_name = 'Otra persona' WHERE consent_id = $1 AND seq = 2", [consent.id], ['Historial']],
      ['fecha de un hecho cambiada', "UPDATE consent_events SET at = at - interval '1 day' WHERE consent_id = $1 AND seq = 1", [consent.id], ['Historial']],
      ['un hecho del medio borrado', 'DELETE FROM consent_events WHERE consent_id = $1 AND seq = 2', [consent.id], ['Historial']],
      ['el primer hecho borrado', 'DELETE FROM consent_events WHERE consent_id = $1 AND seq = 1', [consent.id], ['Historial', 'PDF firmado']],
      ['el último hecho borrado', 'DELETE FROM consent_events WHERE consent_id = $1 AND seq = 3', [consent.id], ['Historial', 'Justificante de la sesión 1']],
      ['estado cambiado a mano', "UPDATE consents SET status = 'revocado' WHERE id = $1", [consent.id], ['Historial']],
      ['PDF firmado borrado', "DELETE FROM consent_pdfs WHERE consent_id = $1 AND kind = 'firmado'", [consent.id], ['Documento perdido', 'PDF firmado']],
      ['justificante borrado', "DELETE FROM consent_pdfs WHERE consent_id = $1 AND kind = 'justificante'", [consent.id], ['Documento perdido']],
      ['huella de un PDF cambiada', "UPDATE consent_pdfs SET sha256 = repeat('c', 64) WHERE consent_id = $1 AND kind = 'firmado'", [consent.id], ['PDF firmado']],
    ];
    for (const [what, sql, params, expected] of cases) {
      const tables = ['consents', 'consent_records', 'consent_events', 'consent_pdfs'];
      const before = new Map<string, Array<Record<string, unknown>>>();
      for (const t of tables) before.set(t, await deps.db.query(`SELECT * FROM ${t} WHERE ${t === 'consents' ? 'id' : 'consent_id'} = $1`, [consent.id]));
      await attack(sql, params);
      assert.deepEqual(wrong(await verify()), expected, what);
      // Se deja como estaba para el siguiente caso.
      const [c] = before.get('consents')!;
      await attack('UPDATE consents SET sign_hash = $2, status = $3 WHERE id = $1', [consent.id, c!.sign_hash, c!.status]);
      for (const t of tables.slice(1)) {
        await attack(`DELETE FROM ${t} WHERE consent_id = $1`, [consent.id]);
        for (const row of before.get(t)!) {
          const cols = Object.keys(row);
          await attack(`INSERT INTO ${t} (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')})`, Object.values(row));
        }
      }
      assert.deepEqual(wrong(await verify()), [], `${what}: al deshacerlo vuelve a cuadrar`);
    }
  });

  it('borrar los últimos hechos y ajustar el estado se nota si había un documento', async () => {
    await attack('DELETE FROM consent_events WHERE consent_id = $1 AND seq = 3', [consent.id]);
    await attack("UPDATE consents SET status = 'listo' WHERE id = $1", [consent.id]);
    assert.deepEqual(wrong(await verify()), ['Justificante de la sesión 1']);
  });

  it('dos cambios a la vez quedan uno detrás de otro y la cadena cuadra', async () => {
    await Promise.all(Array.from({ length: 6 }, (_, i) => applyChange(deps, consent, 'nota', { texto: `Nota ${i}` }, ACTOR)));
    const events = await deps.store.eventsOf(consent.id);
    assert.deepEqual(events.map((e) => e.seq), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
    assert.equal(statusAfter(events), 'terminado');
    assert.deepEqual(wrong(await verify()), []);
  });
});

describe('el expediente', () => {
  it('lleva todo, con las huellas que permiten comprobarlo sin la aplicación', async () => {
    const files = new Map((await buildDossier(deps, await current(deps, consent))).files.map((f) => [f.name, Buffer.from(f.data)]));
    assert.deepEqual([...files.keys()], ['LEEME.txt', `${consent.id}.pdf`, `${consent.id}-justificante-1.pdf`, 'datos-firmados.json', 'historial.json', 'sesiones.json', 'verificacion.txt']);
    const readme = files.get('LEEME.txt')!.toString();
    assert.equal(sha256(files.get('datos-firmados.json')!), consent.signHash);
    for (const [name, data] of files) if (name !== 'LEEME.txt') assert.ok(readme.includes(`${sha256(data)}  ${name}`), name);
    assert.match(files.get('verificacion.txt')!.toString(), /^Todo cuadra\./);
    const events = JSON.parse(files.get('historial.json')!.toString()) as Array<{ hecho: string; quien: string }>;
    assert.deepEqual(events.map((e) => e.hecho), ['Firmado', 'Comprobado: se puede empezar', 'Sesión registrada']);
    assert.equal(events[1]?.quien, ACTOR.name);
  });
});

// AF-34 · Paso de la versión publicada (migraciones 001 a 012) a la 1.0: nada se pierde, lo antiguo se puede consultar,
// comprobar y seguir trabajando con ello, y la aplicación dice con claridad qué no se puede volver a calcular.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { KeyRing } from '../../src/crypto/keys.js';
import { migrate } from '../../src/db/db.js';
import type { Db } from '../../src/db/db.js';
import { clientDocuments, copyLinkExpired, hashCopyToken } from '../../src/domain/copy.js';
import { buildDossier } from '../../src/domain/dossier.js';
import type { Consent } from '../../src/domain/types.js';
import { DEFAULT_BIRTHDAY } from '../../src/domain/studios.js';
import { sha256 } from '../../src/domain/util.js';
import { verifyConsent } from '../../src/domain/verify.js';
import type { IntegrityReport } from '../../src/domain/verify.js';
import { stampNext } from '../../src/stamp/worker.js';
import { PgPdfStorage } from '../../src/storage/pdf-storage.js';
import { PgStore } from '../../src/storage/pg-store.js';
import { encryptPlainData, reencryptAll } from '../../src/storage/reencrypt.js';
import { emptyTestDb, fakeDni, fakeSignature, TEST_KEYS, TEST_PROFILE, work } from '../helpers.js';
import type { TestDeps } from '../helpers.js';

const STUDIO = 'st_aaaaaaaaaaaa';
const TATTOO = 'cs_aaaaaaaaaaa1';
const PIERCING = 'cs_aaaaaaaaaaa2';
const PENDING = 'cs_aaaaaaaaaaa3';
const TOKEN = 'T'.repeat(43);
const pdf = (what: string): Buffer => Buffer.from(`%PDF-1.7 ${what}`);

let db: Db;
let dir = '';
let deps: TestDeps;

/** Un consentimiento con las columnas y los nombres de la versión publicada. */
async function insertOld(o: { id: string; client: string; service: string; at: string; minor?: object; health: object; plainHealth?: boolean; versions: number }): Promise<void> {
  const hash = (v: number): string => sha256(pdf(`${o.id} v${v}`));
  const health = JSON.stringify(o.health);
  await db.query(
    `INSERT INTO consents (id, studio_id, client_id, created_at, service, zone, description, artist, age_at_signing, checks, minor, signature, tutor_signature,
       public_token, signed_at, ip, user_agent, consent_version, sign_hash, pdf_version, pdf_file, pdf_hash)
     VALUES ($1,$2,$3,$4,$5,'Antebrazo','Línea fina','Artista Uno',$6,$7,$8,$9,$10,'token-antiguo',$4,'192.0.2.9','Navegador antiguo','v1 · 2026-11',$11,$12,$13,$14)`,
    [o.id, STUDIO, o.client, o.at, o.service, o.minor ? 15 : 30, JSON.stringify({ read: true, privacy: true, marketing: true, images: false }),
      o.minor ? JSON.stringify(o.minor) : null, JSON.stringify(fakeSignature(3)), o.minor ? JSON.stringify(fakeSignature(5)) : null,
      sha256(o.id), o.versions, `${o.id}-v${o.versions}.pdf`, hash(o.versions)]);
  await db.query('INSERT INTO consent_health (consent_id, studio_id, payload) VALUES ($1, $2, $3)', [o.id, STUDIO, o.plainHealth ? health : TEST_KEYS.encrypt(health, `salud:${o.id}`)]);
  for (let v = 1; v <= o.versions; v++) {
    const name = `${o.id}-v${v}.pdf`;
    await db.query('INSERT INTO consent_pdfs (name, studio_id, consent_id, data) VALUES ($1, $2, $3, $4)', [name, STUDIO, o.id, TEST_KEYS.encrypt(pdf(`${o.id} v${v}`), `pdf:${name}`)]);
    if (v > 1) {
      const inks = [{ brand: 'Marca Antigua', color: 'Negro', lot: `LOTE-V${v}`, expiry: '2027-05-31', aemps: '123-PE' }];
      await db.query('INSERT INTO consent_annexes (consent_id, pdf_version, studio_id, inks, needles, notes, applicator, updated_at, pdf_hash) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
        [o.id, v, STUDIO, JSON.stringify(inks), '3RL', 'Nota antigua', 'Artista Uno', `2026-12-0${v}T18:00:00Z`, hash(v)]);
    }
  }
}

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'version-publicada-'));
  for (const f of fs.readdirSync('migrations')) if (f < '013') fs.copyFileSync(path.join('migrations', f), path.join(dir, f));
  db = await emptyTestDb();
  assert.equal((await migrate(db, dir)).length, 12);

  await db.query(
    `INSERT INTO studios (id, slug, name, color, services, artists, city, address, cif, phone, email, birthday, created_at)
     VALUES ($1, 'estudio-antiguo', 'Estudio Antiguo', '#224466', '{tatuaje,piercing}', '{Artista Uno}', '00000 Ciudad', 'Calle Falsa, 1', 'B99999999', '900000000', 'hola@antiguo.example', $2, '2026-11-01T10:00:00Z')`,
    [STUDIO, JSON.stringify(DEFAULT_BIRTHDAY)]);
  for (const [id, name, dni, birth] of [['cl_aaaaaaaaaaa1', 'Ana', fakeDni(1), '1996-03-04'], ['cl_aaaaaaaaaaa2', 'Biel', fakeDni(2), '2011-05-06']]) {
    await db.query(
      `INSERT INTO clients (id, studio_id, first_name, last_name, dni, birth_date, email, phone, marketing, marketing_at, marketing_source, created_at, updated_at)
       VALUES ($1, $2, $3, 'Antigua Ficticia', $4, $5, 'persona@antigua.example', '600000000', true, '2026-12-01T10:00:00Z', 'formulario', '2026-12-01T10:00:00Z', '2026-12-01T10:00:00Z')`,
      [id, STUDIO, name, dni, birth]);
  }
  await insertOld({ id: TATTOO, client: 'cl_aaaaaaaaaaa1', service: 'tatuaje', at: '2026-12-01T23:30:00Z', health: { answers: { alergias: true, diabetes: false }, notes: 'Alergia antigua ficticia' }, versions: 3 });
  await insertOld({
    id: PIERCING, client: 'cl_aaaaaaaaaaa2', service: 'piercing', at: '2026-12-02T10:00:00Z', health: { answers: {}, notes: '' }, plainHealth: true, versions: 1,
    minor: { tutorName: 'Tutora Antigua', tutorDni: fakeDni(3), relation: 'Madre', maturityCert: true },
  });
  await insertOld({ id: PENDING, client: 'cl_aaaaaaaaaaa1', service: 'tatuaje', at: '2026-12-03T10:00:00Z', health: { answers: {}, notes: '' }, versions: 1 });
  await db.query('INSERT INTO copy_links (token_hash, studio_id, consent_id, created_at, expires_at) VALUES ($1, $2, $3, $4, $5)',
    [hashCopyToken(TOKEN), STUDIO, TATTOO, '2026-12-01T10:00:00Z', new Date(Date.now() + 86400000).toISOString()]);

  // Lo que hace la aplicación al arrancar con la versión nueva.
  assert.deepEqual(await migrate(db), ['013_plantilla_1_0.sql', '014_quien_hace_que.sql', '015_correo_de_prueba.sql', '016_area_anax.sql', '017_resumen_anax.sql']);
  assert.equal(await encryptPlainData(db, TEST_KEYS), 3, 'una salud en claro y dos anexos');
  deps = { db, store: new PgStore(db, TEST_KEYS), pdfs: new PgPdfStorage(db, TEST_KEYS), keys: TEST_KEYS, profile: TEST_PROFILE, brandDir: path.resolve('negocio/marca'), baseUrl: 'https://firma.example' };
});
after(async () => { await db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

const get = async (id: string): Promise<Consent> => {
  const c = await deps.store.consentById(id);
  assert.ok(c);
  return c;
};
const results = (r: IntegrityReport): Array<[string, string]> => r.checks.map((c) => [c.name, c.result]);

describe('actualizar desde la versión publicada', () => {
  it('cada consentimiento queda en su sitio: hecho, o a falta de anotar los productos', async () => {
    const [a, b, c] = [await get(TATTOO), await get(PIERCING), await get(PENDING)];
    assert.deepEqual([a.status, b.status, c.status], ['terminado', 'terminado', 'listo']);
    assert.deepEqual([a.schema, a.signerName, a.signerDocument, a.represented], [1, 'Ana Antigua Ficticia', fakeDni(1), null]);
    assert.equal(b.represented, 'menor');
    assert.equal(a.signHash, sha256(TATTOO), 'la huella de lo firmado no cambia');
  });

  it('los anexos de tintas son ahora las versiones de la primera sesión', async () => {
    const versions = await deps.store.sessionsOf(TATTOO);
    assert.deepEqual(versions.map((w) => [w.session, w.version, w.date, w.applicator, w.document]), [[1, 1, '2026-12-02', 'Artista Uno', null], [1, 2, '2026-12-02', 'Artista Uno', null]],
      'el día es el de España, no el de UTC');
    assert.deepEqual(versions[1]?.products, [{ brand: 'Marca Antigua', name: 'Negro', lot: 'LOTE-V3', expiry: '2027-05-31', registration: '123-PE' }]);
    assert.deepEqual([versions[1]?.fields, versions[1]?.notes], [[{ clave: 'agujas', pregunta: 'Agujas o material', respuesta: '3RL' }], 'Nota antigua']);
    assert.deepEqual((await deps.store.register(STUDIO, { q: 'lote-v3' })).rows.map((r) => r.consentId), [TATTOO]);
    assert.equal((await db.query('SELECT 1 FROM consent_annexes')).length, 2, 'los anexos originales se conservan');
  });

  it('no queda nada de salud en claro', async () => {
    const dump = JSON.stringify(await db.query('SELECT payload FROM consent_health')) + JSON.stringify(await db.query('SELECT data FROM work_sessions'));
    for (const text of ['answers', 'Alergia', 'Nota antigua', '3RL']) assert.ok(!dump.includes(text), text);
    assert.equal(await encryptPlainData(db, TEST_KEYS), 0, 'al volver a arrancar no hay nada que hacer');
  });

  it('lo firmado se puede leer, reconstruido con los textos de entonces', async () => {
    const signed = await deps.store.signedRecord(await get(TATTOO));
    assert.ok(signed);
    assert.equal(signed.text, null, 'no es la copia exacta');
    const r = signed.record;
    assert.deepEqual([r.esquema, r.servicio.nombre, r.servicio.zona.respuesta, r.persona.nombre, r.evidencias.ip], [1, 'Tatuaje', 'Antebrazo', 'Ana', '192.0.2.9']);
    assert.deepEqual(r.salud.filter((x) => x.respuesta).map((x) => [x.clave, x.detalle]), [['alergias', ''], ['observaciones', 'Alergia antigua ficticia']]);
    assert.ok(r.informacion.length === 6 && r.declaraciones.filter((d) => d.aceptada).length === 5);
    const minor = await deps.store.signedRecord(await get(PIERCING));
    assert.deepEqual([minor?.record.representante?.nombre, minor?.record.representante?.escrito_madurez, minor?.record.firmas.length], ['Tutora Antigua', true, 2]);
  });

  it('la verificación dice qué cuadra y qué no se puede saber, sin darlo por malo', async () => {
    const report = await verifyConsent(deps, await get(TATTOO));
    assert.ok(report.ok);
    assert.deepEqual(results(report), [
      ['Datos firmados', 'no_consta'], ['Historial', 'no_consta'], ['PDF firmado, versión 1', 'no_consta'], ['PDF firmado, versión 2', 'bien'], ['PDF firmado, versión 3', 'bien'],
    ]);
    // Y un documento antiguo cambiado se sigue detectando.
    await db.tx(async (q) => {
      await q.query('ALTER TABLE consent_pdfs DISABLE TRIGGER USER');
      await q.query('UPDATE consent_pdfs SET data = $2 WHERE name = $1', [`${PENDING}-v1.pdf`, TEST_KEYS.encrypt(pdf('otro'), `pdf:${PENDING}-v1.pdf`)]);
      await q.query('ALTER TABLE consent_pdfs ENABLE TRIGGER USER');
    });
    assert.equal((await verifyConsent(deps, await get(PENDING))).ok, false);
  });

  it('el enlace que ya tenía la persona sigue valiendo y le da el último documento', async () => {
    const link = await deps.store.copyLinkByHash(hashCopyToken(TOKEN));
    assert.ok(link && !copyLinkExpired(link) && link.consentId === TATTOO);
    const docs = clientDocuments(await deps.pdfs.list(TATTOO));
    assert.deepEqual(docs.map((d) => d.name), [`${TATTOO}-v3.pdf`]);
    assert.deepEqual((await deps.pdfs.get(TATTOO, `${TATTOO}-v3.pdf`))?.bytes, pdf(`${TATTOO} v3`));
  });

  it('se puede seguir trabajando con uno antiguo: sesión, justificante e historial', async () => {
    const studio = await deps.store.studioById(STUDIO);
    assert.ok(studio);
    const c = await work(deps, studio, await get(TATTOO), { reason: 'Se completa el registro' }, { session: 1 });
    const [, , last] = await deps.store.sessionsOf(c.id);
    assert.deepEqual([last?.session, last?.version, last?.document], [1, 3, `${TATTOO}-justificante-1.3.pdf`]);
    const report = await verifyConsent(deps, await get(TATTOO));
    assert.ok(report.ok, JSON.stringify(report.checks));
    assert.deepEqual((await deps.store.eventsOf(TATTOO)).map((e) => e.kind), ['sesion']);
  });

  it('el expediente avisa de que la copia es reconstruida', async () => {
    const files = new Map((await buildDossier(deps, await get(PIERCING))).files.map((f) => [f.name, String(f.data)]));
    assert.ok(files.has('datos-reconstruidos.json') && !files.has('datos-firmados.json'));
    assert.match(files.get('LEEME.txt') ?? '', /No se puede volver a calcular/);
  });

  it('no se piden sellos de tiempo para lo antiguo', async () => {
    const tsa = { stamp: async () => { throw new Error('no debería llamarse'); } };
    assert.equal(await stampNext({ store: deps.store, pdfs: deps.pdfs, tsa: tsa as never }), false);
  });

  it('un cambio de clave alcanza también a lo antiguo', async () => {
    const rotated = KeyRing.parse(`${KeyRing.generate('nueva')},test:${TEST_KEYS.current.key.toString('base64')}`);
    const { changed, broken } = await reencryptAll(db, rotated);
    assert.deepEqual(broken, []);
    assert.equal(changed['cuestionarios de salud'], 3);
    const only = KeyRing.parse(`nueva:${rotated.current.key.toString('base64')}`);
    const store = new PgStore(db, only);
    assert.equal((await store.signedRecord(await get(TATTOO)))?.record.salud.find((x) => x.clave === 'observaciones')?.detalle, 'Alergia antigua ficticia');
    assert.equal((await store.sessionsOf(TATTOO)).length, 3);
    assert.ok(await new PgPdfStorage(db, only).get(TATTOO, `${TATTOO}-v1.pdf`));
  });

  it('lo firmado sigue sin poder cambiarse', async () => {
    await assert.rejects(db.query("UPDATE consents SET zone = 'Otra' WHERE id = $1", [TATTOO]), /Lo firmado no se puede modificar/);
    await assert.rejects(db.query('DELETE FROM work_sessions'), /solo se pueden añadir filas/);
  });
});

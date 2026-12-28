// AF-8 · El almacenamiento en Postgres guarda y devuelve exactamente lo mismo, busca bien y aísla los estudios.
import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { sendBirthday, SimulatedMailer } from '../../src/domain/email.js';
import { recordText } from '../../src/domain/record.js';
import type { Consent, Studio } from '../../src/domain/types.js';
import { searchWords } from '../../src/storage/pg-store.js';
import { ConflictError } from '../../src/storage/store.js';
import { accept, clientOf, current, fakeDni, minorBody, review, sign, signBody, testDeps, testStudio, work } from '../helpers.js';
import type { Body, TestDeps } from '../helpers.js';

let deps: TestDeps;
let studio: Studio;
let other: Studio;

const person = async (n: number, over: Body = {}, now?: Date): Promise<Consent> => (await sign(deps, studio, { document: fakeDni(n), ...over }, now ? { now } : {})).consent;
const ids = (rows: Array<{ id: string }>): string[] => rows.map((r) => r.id);

beforeEach(async () => {
  deps = await testDeps();
  studio = testStudio();
  other = testStudio({ id: 'st_otro', slug: 'otro-estudio', name: 'Otro Estudio' });
  await deps.store.saveStudio(studio);
  await deps.store.saveStudio(other);
});

describe('PgStore (AF-8)', () => {
  it('devuelve el consentimiento y lo firmado exactamente como se guardaron', async () => {
    const { consent, record } = await signBody(deps, studio, minorBody(15, { maturityCert: true }, accept({ images: true })));
    assert.deepEqual(await current(deps, consent), consent);
    const signed = await deps.store.signedRecord(consent);
    assert.equal(signed?.text, recordText(record));
    assert.deepEqual(signed?.record, record);
    assert.deepEqual(await deps.store.studioById(studio.id), studio);
  });

  it('devuelve copias: cambiar un objeto no cambia la base hasta guardarlo', async () => {
    const s = await deps.store.studioById(studio.id);
    assert.ok(s);
    s.name = 'Cambiado sin guardar';
    assert.equal((await deps.store.studioById(studio.id))?.name, studio.name);
    await deps.store.saveStudio(s);
    assert.equal((await deps.store.studioById(studio.id))?.name, 'Cambiado sin guardar');
  });

  it('aísla los estudios: ninguno ve ni pisa lo de otro', async () => {
    const consent = await work(deps, studio, await review(deps, await person(1)));
    const client = await clientOf(deps, consent);
    assert.equal(await deps.store.clientById(other.id, client.id), null);
    assert.equal(await deps.store.clientByDocument(other.id, client.dni), null);
    for (const page of [await deps.store.searchClients(other.id, {}), await deps.store.searchConsents(other.id, {}), await deps.store.register(other.id, {}), await deps.store.mailsOf(other.id)]) assert.equal(page.total, 0);
    assert.equal((await deps.store.consentStats(other.id)).total, 0);
    assert.deepEqual(await deps.store.recentProducts(other.id, 'tatuaje'), []);
    await deps.store.saveClient({ ...client, studioId: other.id, firstName: 'Intruso' });
    await deps.store.blockClient(other.id, client.id, new Date());
    await deps.store.deleteClient(other.id, client.id);
    assert.deepEqual(await clientOf(deps, consent), client);
    await assert.rejects(deps.store.addEvent({ id: consent.id, studioId: other.id }, { event: { kind: 'nota', at: new Date().toISOString(), actor: null, data: {} } }), ConflictError);
  });

  it('el mismo documento en dos estudios son dos fichas; en el mismo, una', async () => {
    const [a, b] = [await person(7), await person(7, { firstName: 'Anna' })];
    const c = (await sign(deps, other, { document: fakeDni(7) })).consent;
    assert.equal(a.clientId, b.clientId);
    assert.notEqual(a.clientId, c.clientId);
    assert.equal((await clientOf(deps, a)).firstName, 'Ana', 'firmar otra vez no cambia la ficha: eso lo hace la comprobación');
  });

  it('busca clientes sin acentos ni mayúsculas, por varias palabras, y los pagina por apellidos', async () => {
    await person(1, { firstName: 'Núria', lastName: 'Òdena Ficticia' });
    await person(2, { firstName: 'Pol', lastName: 'Àlvarez Ficticio', email: 'pol@persona.example' });
    await person(3, { firstName: 'Marta', lastName: 'Zapata Ficticia', phone: '611 222 333' });
    const find = async (q: string): Promise<string[]> => (await deps.store.searchClients(studio.id, { q })).rows.map((c) => c.firstName);
    assert.deepEqual(await find('nuria ODENA'), ['Núria']);
    assert.deepEqual(await find('ficti'), ['Pol', 'Núria', 'Marta'], 'por apellidos, sin que los acentos los descoloquen');
    assert.deepEqual(await find('611222333'), ['Marta'], 'el teléfono, con o sin espacios');
    assert.deepEqual(await find('pol@persona'), ['Pol']);
    assert.deepEqual(await find('100%'), []);
    const page = await deps.store.searchClients(studio.id, { page: 2, size: 2 });
    assert.deepEqual([page.total, page.page, page.rows.map((c) => c.firstName), page.rows[0]?.consents], [3, 2, ['Marta'], 1]);
  });

  it('busca consentimientos por persona, zona, profesional o nombre del servicio, y por estado', async () => {
    const a = await person(1, { firstName: 'Núria', zone: 'Muñeca' });
    const b = await person(2, { service: 'piercing', zone: 'Oreja' }, new Date(Date.now() + 60_000));
    const find = async (q: string, services: Array<{ word: string; keys: string[] }> = []): Promise<string[]> => ids((await deps.store.searchConsents(studio.id, { q, services })).rows);
    assert.deepEqual(ids((await deps.store.searchConsents(studio.id, {})).rows), [b.id, a.id], 'lo más reciente primero');
    assert.deepEqual(await find('nuria'), [a.id]);
    assert.deepEqual(await find('muneca'), [a.id]);
    assert.deepEqual(await find(fakeDni(2)), [b.id]);
    assert.deepEqual(await find('piercing', [{ word: 'piercing', keys: ['piercing'] }]), [b.id]);
    assert.deepEqual(await find('ana piercing', [{ word: 'piercing', keys: ['piercing'] }]), [b.id]);
    await review(deps, a);
    assert.deepEqual(ids((await deps.store.searchConsents(studio.id, { statuses: ['listo'] })).rows), [a.id]);
    assert.deepEqual((await deps.store.consentStats(studio.id)).byStatus, { pendiente: 1, aplazado: 0, listo: 1, en_curso: 0, terminado: 0, revocado: 0, anulado: 0 });
  });

  it('cuenta los días en hora de España', async () => {
    const now = new Date('2026-07-01T08:00:00Z');
    await person(1, {}, new Date('2026-06-30T22:30:00Z')); // 1 de julio a las 00:30 en España
    await person(2, {}, new Date('2026-06-30T21:30:00Z')); // 30 de junio
    await person(3, {}, new Date('2026-06-20T10:00:00Z'));
    const { today, week, month, total } = await deps.store.consentStats(studio.id, now);
    assert.deepEqual({ today, week, month, total }, { today: 1, week: 2, month: 1, total: 3 });
  });

  it('el mismo envío dos veces, seguidas o a la vez, crea un solo consentimiento', async () => {
    const meta = { submission: 'a'.repeat(64) };
    const both = await Promise.all([sign(deps, studio, {}, meta), sign(deps, studio, {}, meta)]);
    const again = await sign(deps, studio, {}, meta);
    assert.equal(new Set([...both, again].map((r) => r.consent.id)).size, 1);
    assert.equal((await deps.store.consentsOf(studio.id)).length, 1);
    assert.equal((await deps.pdfs.list(again.consent.id)).length, 1);
    assert.notEqual((await sign(deps, studio, {}, { submission: 'b'.repeat(64) })).consent.id, again.consent.id);
  });

  it('recuerda los correos y las felicitaciones enviadas', async () => {
    const consent = await review(deps, (await sign(deps, studio, accept({ marketing: true }))).consent);
    const client = await clientOf(deps, consent);
    assert.ok(client.marketing);
    const r = await sendBirthday({ ...deps, mailer: new SimulatedMailer() }, studio, client);
    assert.ok('msg' in r);
    assert.deepEqual(await deps.store.mailById(studio.id, r.msg.id), r.msg);
    assert.equal(await deps.store.mailById(other.id, r.msg.id), null);
    assert.deepEqual(ids(await deps.store.mailsOfClient(studio.id, client.id)), [r.msg.id]);
  });

  it('parte lo que se busca en palabras, sin comodines que lean de más', () => {
    assert.deepEqual(searchWords('  Ana   MUÑOZ '), ['ana', 'munoz']);
    assert.deepEqual(searchWords(''), []);
  });
});

// AF-40 · Derechos de cada persona sobre sus datos: corregirlos, llevárselos y que se borren o se bloqueen.
import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { isBlocked, isBlockedConsent } from '../../src/domain/blocking.js';
import { clientFiles, correctClient, eraseClient, erasePlan, LEGAL_MONTHS } from '../../src/domain/clients.js';
import { copyLinkExpired, createLink, hashCopyToken } from '../../src/domain/copy.js';
import { hashOf } from '../../src/domain/record.js';
import { reviewPlan } from '../../src/domain/review.js';
import type { Client, Consent, Studio } from '../../src/domain/types.js';
import { todayIso } from '../../src/domain/util.js';
import { verifyConsent } from '../../src/domain/verify.js';
import { accept, birthIn, clientOf, current, fakeDni, review, sign, testDeps, testStudio, work, yesTo } from '../helpers.js';
import type { Body, TestDeps } from '../helpers.js';

let deps: TestDeps;
let studio: Studio;
const DOC = fakeDni(12345678);

beforeEach(async () => {
  deps = await testDeps();
  studio = testStudio();
  await deps.store.saveStudio(studio);
});

const monthsAgo = (n: number, days = 0): Date => {
  const d = new Date();
  d.setUTCMonth(d.getUTCMonth() - n);
  return new Date(d.getTime() - days * 86400000);
};
/** Firma, se comprueba y se hace la sesión en ese momento. */
async function done(over: Body = {}, now = new Date()): Promise<Consent> {
  const { consent } = await sign(deps, studio, over, { now });
  return work(deps, studio, await review(deps, consent, {}, now), { date: todayIso(now) }, { now });
}
const card = (c: Client, over: Body = {}): Body => ({ firstName: c.firstName, lastName: c.lastName, dni: c.dni, birthDate: c.birthDate, phone: c.phone, email: c.email, address: c.address, ...over });

describe('corregir la ficha (RGPD, art. 16)', () => {
  it('cambia la ficha y dice qué ha cambiado, sin tocar lo firmado', async () => {
    const consent = await done();
    const before = await deps.store.signedRecord(consent);
    const client = await clientOf(deps, consent);
    const r = await correctClient(deps, client, card(client, { lastName: 'Prueba Corregida', email: 'NUEVO@Persona.example', address: 'Calle Falsa, 2' }));
    assert.ok('client' in r);
    assert.deepEqual(r.changed, ['lastName', 'email', 'address']);
    const saved = await clientOf(deps, consent);
    assert.deepEqual([saved.lastName, saved.email, saved.address], ['Prueba Corregida', 'nuevo@persona.example', 'Calle Falsa, 2']);
    const after = await deps.store.signedRecord(consent);
    assert.equal(after?.text, before?.text);
    assert.equal(after?.record.persona.apellidos, 'Prueba Ficticia');
    assert.ok((await verifyConsent(deps, await current(deps, consent))).ok);
  });

  it('valida cada dato y no guarda nada si hay errores', async () => {
    await done({ document: fakeDni(5) });
    const client = await clientOf(deps, await done());
    const cases: Array<[Body, string, RegExp]> = [
      [{ firstName: '' }, 'firstName', /nombre/], [{ lastName: ' ' }, 'lastName', /apellidos/], [{ dni: '12' }, 'dni', /no es válido/],
      [{ dni: fakeDni(5) }, 'dni', /Ya hay otra ficha/], [{ birthDate: '2090-01-01' }, 'birthDate', /no es válida/],
      [{ phone: '12' }, 'phone', /no es válido/], [{ email: 'sin-arroba' }, 'email', /no es válido/],
    ];
    for (const [over, field, message] of cases) {
      const r = await correctClient(deps, client, card(client, over));
      assert.ok('errors' in r);
      assert.match(r.errors[field] ?? '', message);
    }
    assert.deepEqual(await deps.store.clientById(studio.id, client.id), client);
  });

  it('si se queda sin correo, deja de tener promociones', async () => {
    const client = await clientOf(deps, await done(accept({ marketing: true })));
    assert.equal(client.marketing, true);
    const r = await correctClient(deps, client, card(client, { email: '' }));
    assert.ok('client' in r);
    assert.deepEqual([r.client.marketing, r.client.marketingSource], [false, 'panel']);
  });
});

describe('borrar los datos (RGPD, art. 17, y LOPDGDD, art. 32)', () => {
  it('mientras la ley obliga a conservarlos no se borran: se bloquean hasta que acabe el plazo', async () => {
    const signedAt = monthsAgo(10);
    const consent = await done(accept({ marketing: true }), signedAt);
    const token = await createLink(deps, consent, new Date(Date.now() + 86400000), new Date());
    const client = await clientOf(deps, consent);
    const plan = await erasePlan(deps, client, null);
    assert.equal(plan.action, 'bloquear');
    const until = new Date(signedAt);
    until.setUTCMonth(until.getUTCMonth() + LEGAL_MONTHS);
    assert.equal(plan.action === 'bloquear' && plan.until, until.toISOString());

    assert.deepEqual(await eraseClient(deps, client, null), plan);
    const blocked = await clientOf(deps, consent);
    assert.ok(isBlocked(blocked) && isBlockedConsent(consent, blocked));
    const link = await deps.store.copyLinkByHash(hashCopyToken(token));
    assert.ok(link && copyLinkExpired(link), 'su enlace deja de valer');
    // Sigue entero, pero no sale en ningún sitio salvo que se pida.
    assert.ok((await verifyConsent(deps, consent)).ok);
    assert.equal((await deps.store.searchClients(studio.id, {})).total, 0);
    assert.equal((await deps.store.searchClients(studio.id, { blocked: true })).total, 1);
    assert.equal((await deps.store.searchConsents(studio.id, {})).total, 0);
    assert.equal((await deps.store.register(studio.id, {})).total, 0);
    assert.equal((await deps.store.register(studio.id, { blocked: true })).total, 1);
    assert.equal((await deps.store.consentStats(studio.id)).total, 0);
    assert.deepEqual(await deps.store.marketingClients(studio.id), []);
  });

  it('el plazo cuenta desde la última sesión, y manda el más largo entre la ley y el del estudio', async () => {
    const signed = monthsAgo(LEGAL_MONTHS + 2);
    const consent = await done({}, signed);
    const client = await clientOf(deps, consent);
    assert.deepEqual(await erasePlan(deps, client, null), { action: 'suprimir' });
    assert.equal((await erasePlan(deps, client, 60)).action, 'bloquear');
    // Se corrige hoy la sesión: los datos de los productos son de hoy, y vuelve a contar.
    await work(deps, studio, consent, { date: todayIso(signed), reason: 'Falta un dato' }, { session: 1 });
    assert.equal((await erasePlan(deps, client, null)).action, 'bloquear');
  });

  it('pasado el plazo se borra todo: ficha, consentimientos, historial, sesiones, documentos y correos', async () => {
    const old = await done({}, monthsAgo(LEGAL_MONTHS + 1));
    const other = await done({ document: fakeDni(6) });
    assert.deepEqual(await eraseClient(deps, await clientOf(deps, old), null), { action: 'suprimir' });
    assert.equal(await deps.store.clientById(studio.id, old.clientId), null);
    for (const t of ['consents', 'consent_records', 'consent_events', 'work_sessions', 'consent_pdfs', 'copy_links', 'mails']) {
      const column = t === 'consents' ? 'id' : 'consent_id';
      assert.equal((await deps.db.query(`SELECT 1 FROM ${t} WHERE ${column} = $1`, [old.id])).length, 0, t);
    }
    assert.ok((await verifyConsent(deps, await current(deps, other))).ok, 'los demás siguen igual');
  });
});

describe('quien vuelve después de pedir que se borraran sus datos', () => {
  it('se puede atender: la ficha se abre con lo nuevo y lo de antes sigue bloqueado', async () => {
    const old = await done({ firstName: 'Nombre Antiguo', ...yesTo({ alergias: 'Dato de salud antiguo' }) }, monthsAgo(5));
    await eraseClient(deps, await clientOf(deps, old), null);

    const { consent } = await sign(deps, studio, { firstName: 'Nombre Nuevo', email: 'nuevo@persona.example' });
    assert.equal(consent.clientId, old.clientId, 'es la misma persona: el mismo documento');
    let client = await clientOf(deps, consent);
    assert.ok(isBlocked(client), 'firmar no abre la ficha: hace falta comprobar quién es');
    assert.ok(!isBlockedConsent(consent, client) && isBlockedConsent(old, client));
    assert.deepEqual((await deps.store.searchConsents(studio.id, {})).rows.map((c) => c.id), [consent.id]);

    // Al comprobar no se enseña ninguna diferencia, porque serían los datos antiguos.
    const signed = await deps.store.signedRecord(consent);
    assert.ok(signed);
    assert.deepEqual(reviewPlan(deps.profile, signed.record, client).differences, []);
    assert.equal((await review(deps, consent, { actualizar: 'no' })).status, 'listo');

    client = await clientOf(deps, consent);
    assert.equal(isBlocked(client), false);
    assert.deepEqual([client.firstName, client.email], ['Nombre Nuevo', 'nuevo@persona.example'], 'siempre queda lo que acaba de firmar');
    assert.ok(client.blockedAt, 'consta que lo pidió');
    assert.ok(isBlockedConsent(old, client));
    assert.equal((await deps.store.searchClients(studio.id, {})).total, 1);
    assert.deepEqual((await deps.store.searchConsents(studio.id, {})).rows.map((c) => c.id), [consent.id]);
    assert.equal((await deps.store.consentStats(studio.id)).total, 1);
    await work(deps, studio, await current(deps, consent));
    assert.deepEqual((await deps.store.register(studio.id, {})).rows.map((r) => r.consentId), [consent.id]);
  });

  it('no recupera las promociones que aceptó entonces', async () => {
    const birthDate = birthIn(0, 30);
    const old = await done({ birthDate, ...accept({ marketing: true }) }, monthsAgo(5));
    await eraseClient(deps, await clientOf(deps, old), null);
    const { consent } = await sign(deps, studio, { birthDate });
    await review(deps, consent);
    assert.equal((await clientOf(deps, consent)).marketing, false);
    assert.deepEqual(await deps.store.marketingClients(studio.id), []);
  });

  it('si lo pide otra vez, se bloquea también lo nuevo', async () => {
    const old = await done({}, monthsAgo(5));
    await eraseClient(deps, await clientOf(deps, old), null, monthsAgo(4));
    const consent = await done({}, monthsAgo(1));
    assert.equal(isBlocked(await clientOf(deps, consent)), false);
    await eraseClient(deps, await clientOf(deps, consent), null);
    const client = await clientOf(deps, consent);
    assert.ok(isBlocked(client) && isBlockedConsent(consent, client));
    assert.equal((await deps.store.searchConsents(studio.id, {})).total, 0);
  });
});

describe('llevarse sus datos (RGPD, arts. 15 y 20)', () => {
  it('van la ficha, los permisos, los correos y cada consentimiento con sus documentos', async () => {
    const one = await done(yesTo({ medicacion: 'Nota de salud ficticia' }), monthsAgo(3));
    const two = await done({ service: 'piercing', zone: 'Lóbulo' });
    const files = new Map((await clientFiles(deps, await clientOf(deps, one))).map((f) => [f.name, f.data]));
    const data = JSON.parse(String(files.get('datos.json'))) as { ficha: Record<string, unknown>; consentimientos: Array<{ id: string }>; promociones: Record<string, unknown> };
    assert.equal(data.ficha.documento, DOC);
    assert.equal(data.promociones.acepta, false);
    assert.deepEqual(data.consentimientos.map((c) => c.id), [two.id, one.id]);
    for (const c of [one, two]) {
      for (const name of ['LEEME.txt', `${c.id}.pdf`, `${c.id}-justificante-1.pdf`, 'datos-firmados.json', 'historial.json', 'sesiones.json', 'verificacion.txt']) {
        assert.ok(files.has(`consentimientos/${c.id}/${name}`), `${c.id}/${name}`);
      }
      assert.equal(hashOf(String(files.get(`consentimientos/${c.id}/datos-firmados.json`))), c.signHash, 'es la copia exacta de lo firmado');
    }
    assert.ok(String(files.get(`consentimientos/${one.id}/datos-firmados.json`)).includes('Nota de salud ficticia'));
    assert.ok(String(files.get('LEEME.txt')).includes('datos de salud'));
  });
});

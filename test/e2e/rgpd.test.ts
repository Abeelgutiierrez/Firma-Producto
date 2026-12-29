// AF-40 · Lo que una persona puede pedir sobre sus datos, desde el panel: corregirlos, llevárselos, borrarlos o bloquearlos,
// y qué pasa si después vuelve.
import assert from 'node:assert/strict';
import { after, before, beforeEach, describe, it } from 'node:test';
import type { Client, Consent } from '../../src/domain/types.js';
import { todayIso } from '../../src/domain/util.js';
import type { LogEntry } from '../../src/ops/log.js';
import { accept, clientOf, current, fakeDni, review, reviewBody, sign, validBody, work, yesTo } from '../helpers.js';
import type { Body } from '../helpers.js';
import { startApp } from '../server.js';
import type { TestApp } from '../server.js';
import { unzip } from '../zip.js';

let app: TestApp;
let owner = '';
let employee = '';
const logs: LogEntry[] = [];
before(async () => {
  app = await startApp({ log: (e) => { logs.push(e); } });
  employee = await app.login('empleado');
  owner = await app.login('dueño');
});
after(() => app.close());
beforeEach(() => app.as(owner));

let n = 300;
const at = (c: Consent): string => `/panel/consentimientos/${c.id}`;
const card = (c: Client | Consent): string => `/panel/clientes/${'clientId' in c ? c.clientId : c.id}`;
async function visit(over: Body = {}, now = new Date()): Promise<Consent> {
  const { consent } = await sign(app.deps, app.studio, { document: fakeDni(++n), ...over }, { now });
  return work(app.deps, app.studio, await review(app.deps, consent, {}, now), { date: todayIso(now) }, { now });
}
const ago = (months: number): Date => { const d = new Date(); d.setUTCMonth(d.getUTCMonth() - months); return d; };
const actions = async (target: string): Promise<string[]> => (await app.deps.store.accessLogFor(app.studio.id, target)).map((e) => e.action);

describe('corregir los datos', () => {
  it('el equipo corrige la ficha; lo firmado se queda como estaba', async () => {
    app.as(employee);
    const c = await visit({ firstName: 'Clàudia' });
    const client = await clientOf(app.deps, c);
    const form = { firstName: 'Clàudia', lastName: 'Corregida Ficticia', dni: client.dni, birthDate: client.birthDate, phone: client.phone, email: 'mal', address: '' };
    const bad = await app.post(`${card(c)}/editar`, form);
    assert.equal(bad.status, 422);
    const page = await bad.text();
    assert.ok(page.includes('El correo no es válido') && page.includes('value="Corregida Ficticia"'), 'conserva lo escrito');
    assert.equal((await app.post(`${card(c)}/editar`, { ...form, email: 'claudia@persona.example' })).headers.get('location'), `${card(c)}?msg=cliente`);
    assert.ok((await app.text(card(c))).includes('Clàudia Corregida Ficticia'));
    assert.ok((await app.text(at(c))).includes('Clàudia Prueba Ficticia'), 'el consentimiento conserva el nombre con el que se firmó');
    assert.ok((await actions(c.clientId)).includes('corregir_cliente'));
  });
});

describe('llevarse los datos', () => {
  it('un ZIP con la ficha y todo lo firmado', async () => {
    const c = await visit({ firstName: 'Núria', ...yesTo({ alergias: 'Dato ficticio' }) });
    const res = await app.req(`${card(c)}/datos`);
    assert.match(res.headers.get('content-disposition') ?? '', /filename="datos-nuria-prueba-ficticia\.zip"/);
    const files = unzip(Buffer.from(await res.arrayBuffer()));
    for (const name of ['LEEME.txt', 'datos.json', `consentimientos/${c.id}/${c.id}.pdf`, `consentimientos/${c.id}/datos-firmados.json`]) assert.ok(files.has(name), name);
    assert.ok((await actions(c.clientId)).includes('exportar_cliente'));
  });
});

describe('borrar los datos', () => {
  it('con consentimientos en plazo legal se bloquean: desaparecen para el equipo y el dueño los puede consultar', async () => {
    const { id, thanks } = await app.sign(validBody({ document: fakeDni(++n), firstName: 'Bloqueada', ...accept({ marketing: true }) }));
    const c = await current(app.deps, { id } as Consent);
    await review(app.deps, c);
    const copy = `/copia/${thanks.split('/').pop()}`;
    assert.equal((await app.req(copy)).status, 200);
    const ask = await app.text(`${card(c)}/borrar`);
    assert.ok(ask.includes('Bloquear sus datos') && ask.includes('Decret 90/2008') && !ask.includes('Borrarlo todo'));

    assert.equal((await app.post(`${card(c)}/borrar`)).headers.get('location'), `${card(c)}?msg=bloqueado`);
    assert.ok((await actions(c.clientId)).includes('bloquear_cliente'));
    assert.equal((await app.req(copy)).status, 410, 'sus enlaces dejan de valer');
    for (const p of ['/panel', '/panel/clientes', '/panel/consentimientos', '/panel/registro', '/panel/cumpleanos']) assert.ok(!(await app.text(p)).includes('Bloqueada Prueba'), p);
    assert.ok((await app.text('/panel/clientes?bloqueados=1')).includes(card(c)));

    // El dueño lo consulta con un aviso y sin nada que lo cambie o lo use.
    const page = await app.text(card(c));
    assert.ok(page.includes('Ficha bloqueada') && !page.includes('/editar') && !page.includes(`${card(c)}/borrar`));
    const consent = await app.text(at(c));
    assert.ok(consent.includes('Bloqueado el') && !consent.includes(`${at(c)}/sesion`) && !consent.includes(`${at(c)}/copia`) && !consent.includes('/cambios/'));
    assert.equal((await app.req(`${at(c)}/documentos/${c.id}.pdf`)).status, 200);
    assert.equal((await app.req(`${at(c)}/expediente`)).status, 200);
    for (const p of [`${at(c)}/sesion`, `${at(c)}/copia`, `${at(c)}/cambios/nota`]) assert.equal((await app.post(p, { texto: 'x' })).headers.get('location'), at(c), p);
    for (const p of ['editar', 'borrar', 'baja-promociones', 'cumpleanos']) assert.equal((await app.post(`${card(c)}/${p}`)).headers.get('location'), card(c), p);
    assert.deepEqual((await app.deps.store.eventsOf(c.id)).map((e) => e.kind), ['firmado', 'comprobado'], 'no se ha anotado nada más');

    // El empleado no puede ni verlo.
    app.as(employee);
    for (const p of [card(c), at(c), `${at(c)}/documentos/${c.id}.pdf`]) assert.equal((await app.req(p)).status, 404, p);
    assert.ok(!(await app.text('/panel/clientes?bloqueados=1')).includes('Bloqueada Prueba'));
  });

  it('pasado el plazo se borra del todo, avisando de que no se puede deshacer', async () => {
    const c = await visit({ firstName: 'Antigua' }, ago(40));
    const ask = await app.text(`${card(c)}/borrar`);
    assert.ok(ask.includes('No se puede deshacer') && ask.includes('Borrarlo todo'));
    assert.equal((await app.post(`${card(c)}/borrar`)).headers.get('location'), '/panel/clientes?msg=suprimido');
    assert.equal((await app.req(card(c))).status, 404);
    assert.equal((await app.req(at(c))).status, 404);
    assert.ok((await actions(c.clientId)).includes('suprimir_cliente'), 'queda constancia de quién lo borró');
    // Y fuera de la base, por si hay que restaurar una copia de antes. Solo el identificador.
    const entry = logs.find((e) => e.event === 'cliente_suprimido');
    assert.deepEqual(entry, { level: 'info', event: 'cliente_suprimido', client: c.clientId, studio: app.studio.id });
  });

  it('si el estudio conserva más tiempo que la ley, manda su plazo', async () => {
    const own = await startApp({ config: { retention: { consentimientos: 60, correos: null, registro: null } as never } });
    try {
      await own.login('dueño');
      const { consent } = await sign(own.deps, own.studio, {}, { now: ago(40) });
      assert.ok((await own.text(`/panel/clientes/${consent.clientId}/borrar`)).includes('Bloquear sus datos'));
    } finally {
      await own.close();
    }
  });
});

describe('quien vuelve después de pedir el borrado', () => {
  let old: Consent;
  let fresh: Consent;

  before(async () => {
    // La prueba anterior ha arrancado otra aplicación, que vacía la base: se empieza de cero.
    await app.close();
    app = await startApp();
    employee = await app.login('empleado');
    owner = await app.login('dueño');
    const document = fakeDni(++n);
    old = await visit({ document, firstName: 'Antes', ...yesTo({ alergias: 'Alergia de entonces' }) }, ago(6));
    await app.post(`${card(old)}/borrar`);
    const { id } = await app.sign(validBody({ document, firstName: 'Ahora', email: 'ahora@persona.example' }));
    fresh = await current(app.deps, { id } as Consent);
  });

  it('el equipo la ve en «Por comprobar» y la atiende, sin ver nada de lo antiguo', async () => {
    app.as(employee);
    assert.equal(fresh.clientId, old.clientId);
    assert.ok((await app.text('/panel')).includes(`${at(fresh)}/comprobar`));
    const page = await app.text(`${at(fresh)}/comprobar`);
    assert.ok(!page.includes('Antes') && !page.includes('Alergia de entonces') && !page.includes('name="actualizar"'));
    assert.ok(!(await app.text(at(fresh))).includes(card(fresh)), 'la ficha sigue cerrada hasta comprobar quién es');
    assert.equal((await app.post(`${at(fresh)}/copia`)).headers.get('location'), at(fresh), 'tampoco se le escribe todavía');

    assert.equal((await app.post(`${at(fresh)}/comprobar`, await reviewBody(app.deps, fresh))).headers.get('location'), `${at(fresh)}?msg=comprobado_correo`);
    await app.idle();
    assert.equal(app.mailer.last.to, 'ahora@persona.example');
    const client = await app.text(card(fresh));
    assert.ok(client.includes('Ahora Prueba Ficticia') && client.includes(at(fresh)));
    assert.ok(!client.includes(at(old)), 'lo que pidió borrar no lo ve');
    assert.equal((await app.req(at(old))).status, 404);
  });

  it('el dueño sí ve que hay algo bloqueado de antes', async () => {
    const client = await app.text(card(fresh));
    assert.ok(client.includes(at(old)) && client.includes('Bloqueado'));
    assert.ok((await app.text(at(old))).includes('Bloqueado el'));
    assert.ok(!(await app.text('/panel/consentimientos')).includes(at(old)));
  });
});

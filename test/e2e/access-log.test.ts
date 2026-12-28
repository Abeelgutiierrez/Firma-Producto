// AF-22 · Registro de accesos: quién ve, descarga o cambia cada consentimiento, sin datos de salud y sin poder borrarlo.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { Consent, StudioUser } from '../../src/domain/types.js';
import { accept, clientOf, current, reviewBody, sessionBody, sign, validBody, yesTo } from '../helpers.js';
import { startApp } from '../server.js';
import type { FormData, TestApp } from '../server.js';

let app: TestApp;
let consent: Consent;
let owner: StudioUser;
let employee: StudioUser;
let ownerCookie = '';
let employeeCookie = '';

const at = (): string => `/panel/consentimientos/${consent.id}`;
const actions = async (target: string): Promise<string[]> => (await app.deps.store.accessLogFor(app.studio.id, target)).map((e) => e.action).reverse();

before(async () => {
  app = await startApp();
  owner = await app.user('dueño');
  employee = await app.user('empleado');
  consent = (await sign(app.deps, app.studio, { ...yesTo({ medicacion: 'Observación de salud ficticia' }), ...accept({ marketing: true }) })).consent;
  ownerCookie = await app.login('dueño');
  employeeCookie = await app.login('empleado');
});
after(() => app.close());

describe('registro de accesos (AF-22)', () => {
  it('registra cada cosa que se hace con un consentimiento, con persona, IP y hora', async () => {
    app.as(employeeCookie);
    const doc = `${at()}/documentos/${consent.id}.pdf`;
    for (const p of [at(), doc, `${doc}?download=1`, `${at()}?verificar=1`, `${at()}/comprobar`]) assert.equal((await app.req(p)).status, 200, p);
    assert.equal((await app.post(`${at()}/comprobar`, await reviewBody(app.deps, consent))).status, 303);
    const session = Object.fromEntries(Object.entries(sessionBody()).map(([k, v]) => (Array.isArray(v) ? [`${k}[]`, v as string[]] : [k, String(v)]))) as FormData;
    assert.equal((await app.post(`${at()}/sesion`, session)).status, 303);
    assert.equal((await app.post(`${at()}/cambios/nota`, { texto: 'Nota ficticia del equipo' })).status, 303);
    await app.idle();
    assert.deepEqual(await actions(consent.id), [
      'ver_consentimiento', 'ver_pdf', 'descargar_pdf', 'verificar_integridad', 'ver_consentimiento', 'comprobar', 'registrar_sesion', 'cambiar_estado',
    ]);
    const [last] = await app.deps.store.accessLogFor(app.studio.id, consent.id);
    assert.equal(last?.userId, employee.id);
    assert.equal(last?.userName, employee.name);
    assert.equal(last?.ip, '127.0.0.1');
    assert.ok(Date.now() - new Date(last?.at ?? 0).getTime() < 60000);
  });

  it('una acción que no se completa no queda como hecha', async () => {
    const other = (await sign(app.deps, app.studio, { document: '22222222J' })).consent;
    app.as(employeeCookie);
    assert.equal((await app.post(`/panel/consentimientos/${other.id}/comprobar`, {})).status, 422);
    assert.deepEqual(await actions(other.id), []);
  });

  it('registra la ficha del cliente, el envío de un correo y su apertura', async () => {
    app.as(ownerCookie);
    assert.equal((await app.req(`/panel/clientes/${consent.clientId}`)).status, 200);
    const sent = await app.post(`/panel/clientes/${consent.clientId}/cumpleanos`);
    const mail = /\/panel\/correos\/(\w+)/.exec(sent.headers.get('location') ?? '')?.[1] ?? '';
    assert.equal((await app.req(`/panel/correos/${mail}`)).status, 200);
    // Los dos primeros envíos son la copia y el justificante, que salieron al comprobar y al registrar la sesión.
    assert.deepEqual(await actions(consent.clientId), ['enviar_correo', 'enviar_correo', 'ver_cliente', 'enviar_correo']);
    assert.deepEqual(await actions(mail), ['ver_correo']);
  });

  it('registra también lo que saca datos fuera de la aplicación', async () => {
    app.as(ownerCookie);
    for (const p of [`${at()}/expediente`, `/panel/clientes/${consent.clientId}/datos`, '/panel/registro', '/panel/registro.csv']) assert.equal((await app.req(p)).status, 200, p);
    assert.ok((await actions(consent.id)).includes('descargar_expediente'));
    assert.ok((await actions(consent.clientId)).includes('exportar_cliente'));
    assert.deepEqual(await actions(app.studio.id), ['ver_registro', 'descargar_registro']);
  });

  it('registra la descarga del cliente con su enlace, sin persona del estudio', async () => {
    const { id, thanks } = await app.sign(validBody({ document: '33333333P' }));
    app.as('');
    assert.equal((await (await app.open(`/copia/${thanks.split('/').pop()}`)).get(`${id}.pdf`)).status, 200);
    const [last] = await app.deps.store.accessLogFor(app.studio.id, id);
    assert.equal(last?.action, 'descarga_cliente');
    assert.equal(last?.userId, null);
  });

  it('el dueño ve el historial en el detalle; el empleado no', async () => {
    app.as(ownerCookie);
    const page = await app.text(at());
    assert.ok(page.includes('Quién lo ha consultado') && page.includes('Descargó un documento') && page.includes(employee.name));
    assert.ok((await app.text(`/panel/clientes/${consent.clientId}`)).includes('Quién lo ha consultado'));
    app.as(employeeCookie);
    assert.ok(!(await app.text(at())).includes('Quién lo ha consultado'));
    assert.ok(!(await app.text(`/panel/clientes/${consent.clientId}`)).includes('Quién lo ha consultado'));
  });

  it('no guarda datos de salud ni contenido del consentimiento', async () => {
    const rows = await app.deps.db.query('SELECT * FROM access_log');
    assert.ok(rows.length > 10);
    const dump = JSON.stringify(rows);
    assert.deepEqual(Object.keys(rows[0] ?? {}).sort(), ['action', 'at', 'id', 'ip', 'studio_id', 'target', 'user_id']);
    const client = await clientOf(app.deps, await current(app.deps, consent));
    for (const text of ['Observación de salud ficticia', client.email, client.dni, 'Nota ficticia', 'L-001']) assert.ok(!dump.includes(text), text);
  });

  it('solo se añaden entradas: ni editar ni borrar, salvo la purga de conservación (AF-25)', async () => {
    const { db } = app.deps;
    await assert.rejects(db.query("UPDATE access_log SET action = 'ver_pdf'"), /solo admite añadir/);
    await assert.rejects(db.query('DELETE FROM access_log'), /solo admite añadir/);
    await assert.rejects(db.query("INSERT INTO access_log (studio_id, action, target) VALUES ($1, 'borrar_todo', 'x')", [app.studio.id]), /access_log_action_check/);
    const before = (await db.query('SELECT id FROM access_log')).length;
    const purged = await db.tx(async (q) => {
      await q.query("SELECT set_config('firma.purga_registro', 'on', true)");
      return (await q.query("DELETE FROM access_log WHERE action = 'ver_correo' RETURNING id")).length;
    });
    assert.equal(purged, 1);
    assert.equal((await db.query('SELECT id FROM access_log')).length, before - 1);
    await assert.rejects(db.query('DELETE FROM access_log'), /solo admite añadir/);
  });

  it('el historial de un estudio no incluye accesos de otro', async () => {
    assert.deepEqual(await app.deps.store.accessLogFor('st_otro', consent.id), []);
    assert.equal(owner.studioId, app.studio.id);
  });
});

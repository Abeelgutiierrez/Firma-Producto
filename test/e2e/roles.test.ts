// AF-17 · Cuentas por persona: acceso por correo, permisos de dueño y empleado, altas y bajas.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { Client, Consent, StudioUser } from '../../src/domain/types.js';
import { accept, clientOf, reviewBody, sessionBody, sign, TEST_PASSWORD, testStudio } from '../helpers.js';
import { cookieOf, startApp } from '../server.js';
import type { FormData, TestApp } from '../server.js';

let app: TestApp;
let owner: StudioUser;
let employee: StudioUser;
let consent: Consent;
let client: Client;

before(async () => {
  app = await startApp();
  owner = await app.user('dueño');
  employee = await app.user('empleado');
  ({ consent } = await sign(app.deps, app.studio, accept({ marketing: true })));
  client = await clientOf(app.deps, consent);
});
after(() => app.close());

/** Entra con esa cuenta. '' si no puede. */
async function enter(email: string, password = TEST_PASSWORD): Promise<string> {
  app.as('');
  const res = await app.form('/panel/login', { email, password });
  return res.status === 303 ? cookieOf(res) : '';
}

describe('cuentas y permisos (AF-17)', () => {
  it('la pantalla de acceso pide correo y no lista los estudios', async () => {
    const page = await app.text('/panel/login');
    assert.match(page, /name="email"/);
    assert.ok(!page.includes(app.studio.name) && !page.includes('<select'));
  });

  it('desde la portada se entra al panel, en los dos idiomas, sin nombrar a ningún estudio', async () => {
    app.as('');
    for (const lang of ['es', 'ca']) {
      const page = await app.text(`/?lang=${lang}`);
      assert.match(page, /<form[^>]*method="post" action="\/panel\/login"[^]*name="email"[^]*name="password"/);
      assert.ok(!page.includes(app.studio.name));
      const files = [...page.matchAll(/(?:src|href)="(\/static\/[^"]+)"/g)].map((m) => m[1] ?? '');
      assert.ok(files.includes('/static/portada.css') && files.includes('/static/papeles.js') && files.includes('/static/portada.js'));
      for (const f of files) assert.equal((await app.req(f)).status, 200, f);
    }
    assert.ok(await enter(employee.email));
  });

  it('el empleado hace el trabajo del día: comprobar, registrar sesiones y consultar', async () => {
    app.as(await enter(employee.email));
    const at = `/panel/consentimientos/${consent.id}`;
    for (const p of ['/panel', '/panel/consentimientos', at, `${at}/documentos/${consent.id}.pdf`, '/panel/clientes', `/panel/clientes/${client.id}`, `/panel/clientes/${client.id}/editar`, '/panel/registro', '/panel/qr', '/panel/papel/tatuaje', '/panel/cuenta']) {
      assert.equal((await app.req(p)).status, 200, p);
    }
    assert.equal((await app.post(`${at}/comprobar`, await reviewBody(app.deps, consent))).headers.get('location'), `${at}?msg=comprobado_correo`);
    const session = Object.fromEntries(Object.entries(sessionBody()).map(([k, v]) => (Array.isArray(v) ? [`${k}[]`, v as string[]] : [k, String(v)]))) as FormData;
    assert.equal((await app.post(`${at}/sesion`, session)).headers.get('location'), `${at}?msg=sesion_correo`);
  });

  it('el empleado no entra a lo que es del dueño ni puede sacar o borrar datos', async () => {
    app.as(await enter(employee.email));
    const c = `/panel/clientes/${client.id}`;
    for (const p of ['/panel/ajustes', '/panel/usuarios', '/panel/cumpleanos', '/panel/cumpleanos/vista-previa', '/panel/correos', '/panel/registro.csv', `/panel/consentimientos/${consent.id}/expediente`, `${c}/datos`, `${c}/borrar`]) {
      const res = await app.req(p);
      assert.equal(res.status, 403, p);
      assert.match(await res.text(), /No tienes acceso/);
    }
    assert.equal((await app.post('/panel/ajustes', { name: 'Intento' })).status, 403);
    assert.equal((await app.post('/panel/usuarios', { name: 'X', email: 'x@x.example', password: 'una-clave-larga' })).status, 403);
    assert.equal((await app.post(`${c}/cumpleanos`)).status, 403);
    assert.equal((await app.post(`${c}/borrar`)).status, 403);
    assert.equal((await app.deps.store.studioById(app.studio.id))?.name, app.studio.name);
    assert.ok(await app.deps.store.clientById(app.studio.id, client.id));
    // Tampoco ve los botones ni las entradas del menú que no puede usar.
    const menu = await app.text('/panel');
    for (const href of ['/panel/ajustes', '/panel/usuarios', '/panel/correos', '/panel/cumpleanos']) assert.ok(!menu.includes(`href="${href}"`), href);
    const page = await app.text(c);
    for (const href of [`${c}/datos`, `${c}/borrar`, `${c}/cumpleanos`]) assert.ok(!page.includes(href), href);
    assert.ok(!(await app.text(`/panel/consentimientos/${consent.id}`)).includes('/expediente'));
    assert.ok(!(await app.text('/panel/registro')).includes('registro.csv'));
  });

  it('el dueño da de alta a un empleado con validaciones', async () => {
    app.as(await enter(owner.email));
    const short = await app.post('/panel/usuarios', { name: 'Nuevo', email: 'nuevo@estudio.example', password: 'corta' });
    assert.equal(short.status, 422);
    assert.match(await short.text(), /al menos 10 caracteres/);
    const dup = await app.post('/panel/usuarios', { name: 'Nuevo', email: employee.email, password: 'una-clave-larga' });
    const page = await dup.text();
    assert.match(page, /Ya hay una cuenta con ese correo/);
    assert.ok(page.includes(`value="${employee.email}"`) && !page.includes('una-clave-larga'), 'conserva lo escrito, menos la contraseña');
    assert.equal((await app.post('/panel/usuarios', { name: 'Nuevo', email: 'nuevo@estudio.example', password: 'una-clave-larga' })).status, 303);
    assert.ok(await enter('nuevo@estudio.example', 'una-clave-larga'));
  });

  it('el dueño da de baja a un empleado: pierde la sesión y ya no puede entrar', async () => {
    const employeeCookie = await enter(employee.email);
    const ownerCookie = await enter(owner.email);
    app.as(ownerCookie);
    assert.equal((await app.post(`/panel/usuarios/${employee.id}/baja`)).status, 303);
    app.as(employeeCookie);
    assert.equal((await app.req('/panel')).status, 303);
    assert.equal(await enter(employee.email), '');
    app.as(ownerCookie);
    assert.equal((await app.post(`/panel/usuarios/${employee.id}/alta`)).status, 303);
    assert.ok(await enter(employee.email));
    app.as(ownerCookie);
    assert.equal((await app.post(`/panel/usuarios/${owner.id}/baja`)).status, 404, 'el dueño no puede quitarse el acceso');
  });

  it('un usuario de otro estudio no ve ni toca nada de este', async () => {
    const other = testStudio({ slug: 'otro' });
    await app.deps.store.saveStudio(other);
    await app.login('dueño', other);
    const at = `/panel/consentimientos/${consent.id}`;
    const c = `/panel/clientes/${client.id}`;
    for (const p of [at, `${at}/comprobar`, `${at}/sesion`, `${at}/documentos/${consent.id}.pdf`, `${at}/expediente`, c, `${c}/editar`, `${c}/datos`, `${c}/borrar`]) assert.equal((await app.req(p)).status, 404, p);
    for (const p of [`${at}/comprobar`, `${at}/aplazar`, `${at}/sesion`, `${at}/copia`, `${at}/cambios/anular`, `${c}/editar`, `${c}/borrar`, `${c}/baja-promociones`, `${c}/cumpleanos`, `/panel/usuarios/${employee.id}/baja`]) {
      assert.equal((await app.post(p)).status, 404, p);
    }
    for (const p of ['/panel/consentimientos', '/panel/clientes', '/panel/registro', '/panel/correos']) {
      const page = await app.text(p);
      assert.ok(!page.includes(consent.id) && !page.includes(client.id) && !page.includes(client.email), p);
    }
    assert.ok(!(await app.text('/panel/registro.csv')).includes(client.dni));
  });
});

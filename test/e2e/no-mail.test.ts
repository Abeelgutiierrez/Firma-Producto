// Sin buzón conectado no se promete ningún correo: ni a quien firma ni al equipo. Y en Ajustes no entra un NIF mal escrito.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { SimulatedMailer } from '../../src/domain/mailer.js';
import { current, reviewBody, sessionBody, validBody } from '../helpers.js';
import { startApp } from '../server.js';
import type { TestApp } from '../server.js';

let app: TestApp;
before(async () => { app = await startApp({ mailer: new SimulatedMailer() as never }); await app.login(); });
after(() => app.close());

describe('sin correo conectado', () => {
  it('avisa de dar los documentos en papel en todo el recorrido', async () => {
    assert.ok(!(await app.text(`/s/${app.studio.slug}`)).includes('Te enviaremos aquí tu copia'));
    const { id, thanks } = await app.sign(validBody());
    const done = await app.text(thanks);
    assert.ok(done.includes('Si quieres una copia en papel') && !done.includes('te enviaremos'));

    const at = `/panel/consentimientos/${id}`;
    const checked = (await app.post(`${at}/comprobar`, await reviewBody(app.deps, await current(app.deps, { id } as never)))).headers.get('location') ?? '';
    assert.equal(checked, `${at}?msg=comprobado_sin_correo`);
    assert.match(await app.text(checked), /No le llega ninguna copia/);

    const form = await app.text(`${at}/sesion`);
    assert.ok(form.includes('imprime el justificante y dáselo') && !form.includes('Guardar y enviar'));
    const session = Object.fromEntries(Object.entries(sessionBody('tatuaje')).map(([k, v]) => (Array.isArray(v) ? [`${k}[]`, v as string[]] : [k, String(v)])));
    const saved = (await app.post(`${at}/sesion`, session)).headers.get('location') ?? '';
    assert.equal(saved, `${at}?msg=sesion_sin_correo`);
    await app.idle();
    const page = await app.text(saved);
    assert.ok(page.includes('Imprime el justificante y dáselo') && page.includes('Correo que no ha salido'));
    assert.ok(!page.includes('Enviado por correo') && !page.includes('Enviar a '));
    assert.match((await app.post(`${at}/copia`, {})).headers.get('location') ?? '', /copia_simulada$/);
  });

  it('un NIF mal escrito no se guarda en Ajustes', async () => {
    const base = { name: app.studio.name, color: '#112233', 'services[]': ['tatuaje'], 'artists[]': ['Persona Uno'], 'does[]': ['0:tatuaje'] };
    const bad = await app.post('/panel/ajustes', { ...base, cif: '123' });
    assert.equal(bad.status, 422);
    assert.match(await bad.text(), /Revisa el NIF/);
    assert.equal((await app.post('/panel/ajustes', { ...base, cif: 'b-99999997' })).status, 303);
    assert.equal((await app.deps.store.studioBySlug(app.studio.slug))?.cif, 'B99999997');
  });
});

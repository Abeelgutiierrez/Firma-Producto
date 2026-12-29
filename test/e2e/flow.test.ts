// Prueba de extremo a extremo con el servidor HTTP real:
// formulario → firma → panel → comprobar → sesión → justificante → verificar que nada ha cambiado.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { openDocument } from '../../src/domain/consents.js';
import { sha256 } from '../../src/domain/util.js';
import { accept, current, minorBody, reviewBody, sessionBody, sign, TEST_PASSWORD, testStudio, validBody, yesTo } from '../helpers.js';
import { pdfText } from '../pdf.js';
import { cookieOf, startApp } from '../server.js';
import type { FormData, TestApp } from '../server.js';

let app: TestApp;
before(async () => { app = await startApp(); });
after(() => app.close());

/** Las columnas de productos van como listas, igual que en el formulario del panel. */
const sessionForm = (over: Record<string, unknown> = {}): FormData =>
  Object.fromEntries(Object.entries(sessionBody('tatuaje', over)).map(([k, v]) => (Array.isArray(v) ? [`${k}[]`, v as string[]] : [k, String(v)])));

describe('flujo completo', () => {
  let id = '';
  let thanks = '';
  const at = (): string => `/panel/consentimientos/${id}`;
  const status = async (): Promise<string> => (await current(app.deps, { id } as never)).status;

  it('sirve el formulario público con sus scripts y cabeceras de seguridad', async () => {
    const res = await app.req(`/s/${app.studio.slug}`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    const body = await res.text();
    assert.ok(body.includes('Paso 1 de 5') && body.includes('Tus datos') && body.includes('data-step="4"'));
    assert.ok(body.includes('<script type="application/json" id="config">'));
    assert.equal((await app.req('/static/form.js')).status, 200);
    assert.equal((await app.req('/static/../package.json')).status, 404);
    assert.equal((await app.req('/s/no-existe')).status, 404);
  });

  it('rechaza un formulario incompleto con los errores por campo', async () => {
    const res = await app.send(app.studio.slug, { firstName: 'Ana' });
    assert.equal(res.status, 422);
    const { errors } = await res.json() as { errors: Record<string, string> };
    for (const key of ['document', 'birthDate', 'service', 'checks.read', 'checks.privacy', 'signature']) assert.ok(errors[key], key);
  });

  it('registra el consentimiento firmado y enseña la página de gracias', async () => {
    ({ id, thanks } = await app.sign(validBody({ ...yesTo({ alergias: 'Al níquel ficticio' }), ...accept({ marketing: true }) })));
    assert.match(thanks, new RegExp(`^/s/${app.studio.slug}/gracias/[\\w-]{43}$`));
    const page = await app.text(thanks);
    assert.ok(page.includes('¡Listo, Ana!') && page.includes('Artista Uno'));
    // Lo que acaba de firmar se puede ver en el mismo móvil.
    const documents = /href="(\/copia\/[\w-]+)"/.exec(page)?.[1] ?? '';
    assert.match(await (await (await app.open(documents)).get()).text(), new RegExp(`${documents}/${id}\\.pdf`));
    assert.equal((await app.req(`${thanks.slice(0, -43)}${'A'.repeat(43)}`)).status, 404);
    assert.equal(await status(), 'pendiente');
    assert.equal(app.mailer.sent.length, 0, 'la copia no sale hasta comprobar quién es');
  });

  it('el panel pide sesión y rechaza una contraseña incorrecta', async () => {
    const res = await app.req('/panel');
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/panel/login');
    const owner = await app.user('dueño');
    const bad = await app.form('/panel/login', { email: owner.email, password: 'contraseña-mala' });
    assert.equal(bad.status, 401);
    assert.match(await bad.text(), /Correo o contraseña incorrectos/);
    assert.equal((await app.form('/panel/login', { email: 'nadie@estudio.example', password: TEST_PASSWORD })).status, 401);
    const good = await app.form('/panel/login', { email: owner.email.toUpperCase(), password: TEST_PASSWORD });
    assert.equal(good.status, 303);
    assert.match(cookieOf(good), /^sid=[\w-]+/);
    app.as(cookieOf(good));
  });

  it('aparece en «Hoy», en la lista y en la búsqueda', async () => {
    assert.ok((await app.text('/panel')).includes(`${at()}/comprobar`));
    for (const q of ['prueba ficticia', 'PRUEBA', '12345678z', 'antebrazo', 'tatuaje']) {
      assert.ok((await app.text(`/panel/consentimientos?q=${encodeURIComponent(q)}`)).includes(at()), q);
    }
    assert.ok(!(await app.text('/panel/consentimientos?q=nadie')).includes(at()));
    assert.ok((await app.text('/panel/consentimientos?estado=pendiente')).includes(at()));
    assert.ok(!(await app.text('/panel/consentimientos?estado=terminado')).includes(at()));
  });

  it('no deja registrar la sesión sin comprobar antes a la persona', async () => {
    const res = await app.post(`${at()}/sesion`, sessionForm());
    assert.equal(res.headers.get('location'), at());
    assert.equal(await status(), 'pendiente');
  });

  it('comprobar exige todas las casillas y valorar lo que ha contestado que sí', async () => {
    const page = await app.text(`${at()}/comprobar`);
    assert.ok(page.includes('12345678Z') && page.includes('Al níquel ficticio') && page.includes('Aviso de prueba para el equipo'));
    const empty = await app.post(`${at()}/comprobar`, { identidad: 'on' });
    assert.equal(empty.status, 422);
    const text = await empty.text();
    assert.ok(text.includes('Falta esta comprobación') && text.includes('con qué precauciones'));
    assert.equal(await status(), 'pendiente');

    const res = await app.post(`${at()}/comprobar`, await reviewBody(app.deps, await current(app.deps, { id } as never)));
    assert.equal(res.headers.get('location'), `${at()}?msg=comprobado_correo`);
    await app.idle();
    assert.equal(await status(), 'listo');
    assert.equal(app.mailer.last.to, 'ana@persona.example');
    assert.ok((await (await (await app.open(app.mailer.link('copia'))).get()).text()).includes('Tu consentimiento firmado'));
  });

  it('registra la sesión con sus productos y manda el justificante', async () => {
    const page = await app.text(`${at()}/sesion`);
    assert.ok(page.includes('Tintas utilizadas') && page.includes('name="lot[]"'));
    const bad = await app.post(`${at()}/sesion`, sessionForm({ lot: [''] }));
    assert.equal(bad.status, 422);
    assert.match(await bad.text(), /Completa lote en la fila 1/);
    const res = await app.post(`${at()}/sesion`, sessionForm());
    assert.equal(res.headers.get('location'), `${at()}?msg=sesion_correo`);
    await app.idle();
    assert.equal(await status(), 'terminado');
    const receipt = `${id}-justificante-1.pdf`;
    const pdf = await (await app.open(app.mailer.link('copia'))).get(receipt);
    assert.equal(pdf.status, 200);
    const text = await pdfText(Buffer.from(await pdf.arrayBuffer()));
    for (const s of ['Justificante', 'L-001', '901-PE', 'AUT-0000/2026', 'Artista Uno']) assert.ok(text.includes(s), s);
  });

  it('abre los documentos desde el panel y coinciden con la huella registrada', async () => {
    const res = await app.req(`${at()}/documentos/${id}.pdf?download=1`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-disposition') ?? '', /^attachment; filename="consentimiento-ana-prueba-ficticia-/);
    const bytes = Buffer.from(await res.arrayBuffer());
    const [info] = await app.deps.pdfs.list(id);
    assert.equal(sha256(bytes), info?.sha256);
    assert.match((await app.req(`${at()}/documentos/${id}.pdf`)).headers.get('content-disposition') ?? '', /^inline/);
    assert.equal((await app.req(`${at()}/documentos/otro.pdf`)).status, 404);
  });

  it('la verificación da bien y el historial cuenta todo lo que ha pasado', async () => {
    const page = await app.text(`${at()}?verificar=1`);
    assert.ok(page.includes('No se ha cambiado nada'));
    for (const s of ['Firmado', 'Comprobado: se puede empezar', 'Sesión 1 registrada', 'Enviado por correo', 'La persona ha abierto su copia']) assert.ok(page.includes(s), s);
  });

  it('detecta un documento manipulado y no lo entrega', async () => {
    const other = await sign(app.deps, app.studio, { document: '22222222J' });
    const name = `${other.consent.id}.pdf`;
    const doc = await app.deps.pdfs.get(other.consent.id, name);
    assert.ok(doc);
    // Quien tuviera acceso completo a la base: quita la protección, cambia el fichero y la vuelve a poner.
    await app.deps.db.exec('ALTER TABLE consent_pdfs DISABLE TRIGGER USER');
    await app.deps.db.query("UPDATE consent_pdfs SET data = overlay(data placing 'AAAA' from 200) WHERE consent_id = $1", [other.consent.id]);
    await app.deps.db.exec('ALTER TABLE consent_pdfs ENABLE TRIGGER USER');
    await assert.rejects(openDocument(app.deps, other.consent.id, name));
    const page = await app.text(`/panel/consentimientos/${other.consent.id}?verificar=1`);
    assert.ok(page.includes('Algo no cuadra') && page.includes('No entregues estos documentos'));
    const res = await app.req(`/panel/consentimientos/${other.consent.id}/documentos/${name}`);
    assert.equal(res.status, 409);
    assert.match(await res.text(), /Este documento se ha cambiado/);
  });

  it('en la tableta del mostrador la página de gracias no enseña ningún dato', async () => {
    const kiosk = await app.sign(validBody({ kiosk: true, document: '33333333P', firstName: 'Berta' }));
    assert.equal(kiosk.thanks, `/s/${app.studio.slug}/gracias?modo=mostrador&lang=es`);
    const page = await app.text(kiosk.thanks);
    assert.ok(!page.includes('Berta') && !page.includes('/copia/') && page.includes('http-equiv="refresh"'));
    assert.deepEqual([...page.matchAll(/<a [^>]*href="([^"]+)"/g)].map((m) => m[1]), [`/s/${app.studio.slug}?modo=mostrador`], 'desde la tableta solo se puede volver al principio');
  });

  it('un menor de 16 firma con su representante y el escrito de madurez', async () => {
    const missing = await app.send(app.studio.slug, minorBody(15));
    assert.equal(missing.status, 422);
    assert.ok((await missing.json() as { errors: Record<string, string> }).errors['guardian.maturityCert']);
    const minor = await app.sign(minorBody(15, { maturityCert: true }, { document: '44444444A' }));
    const page = await app.text(`/panel/consentimientos/${minor.id}/comprobar`);
    assert.ok(page.includes('Tutora Ficticia') && page.includes('escrito de madurez') && page.includes('libro de familia'));
  });

  it('el resto de las pantallas se abren y los ajustes se guardan', async () => {
    const qr = await app.text('/panel/qr');
    assert.ok(qr.includes(`https://firma.example/s/${app.studio.slug}`) && qr.includes('<svg'));
    for (const p of ['/panel/clientes', '/panel/registro', '/panel/cumpleanos', '/panel/cumpleanos/vista-previa', '/panel/correos', '/panel/ajustes', '/panel/usuarios', '/panel/cuenta']) await app.text(p);
    const saved = await app.post('/panel/ajustes', { name: 'Estudio Renombrado', color: '#ff0000', 'artists[]': ['Artista Uno', 'Artista Dos', ''], 'does[]': ['0:tatuaje', '1:tatuaje', '1:laser', '2:laser', '0:inventado'], 'services[]': ['tatuaje'], logo: '' });
    assert.equal(saved.headers.get('location'), '/panel/ajustes?msg=ajustes');
    const s = await app.deps.store.studioById(app.studio.id);
    assert.equal(s?.name, 'Estudio Renombrado');
    assert.deepEqual(s?.services, ['tatuaje']);
    assert.deepEqual(s?.artists, ['Artista Uno', 'Artista Dos']);
    assert.deepEqual(s?.artistServices, { 'Artista Uno': ['tatuaje'], 'Artista Dos': ['tatuaje', 'laser'] });
    const bad = await app.post('/panel/ajustes', { name: '', color: '#ff0000', 'artists[]': [''], logo: '' });
    assert.equal(bad.status, 422);
    assert.match(await bad.text(), /Escribe el nombre del estudio/);
  });

  it('en cada servicio solo se puede elegir a quien lo hace', async () => {
    const save = (services: string[], does: string[]): Promise<Response> =>
      app.post('/panel/ajustes', { name: 'Estudio Renombrado', color: '#ff0000', 'artists[]': ['Artista Uno', 'Artista Dos'], 'does[]': does, 'services[]': services, logo: '' });
    for (const [does, error] of [[['0:tatuaje'], 'Marca qué hace Artista Dos'], [['0:tatuaje', '1:tatuaje'], 'Nadie hace «Láser»']] as const) {
      const res = await save(['tatuaje', 'laser'], [...does]);
      assert.equal(res.status, 422);
      assert.ok((await res.text()).includes(error), error);
    }
    assert.equal((await save(['tatuaje', 'laser'], ['0:tatuaje', '1:laser'])).status, 303);
    const page = await app.text(`/s/${app.studio.slug}`);
    const offered = (service: string): string[] => [...(new RegExp(`<select id="${service}\\.artist"[\\s\\S]*?</select>`).exec(page)?.[0] ?? '').matchAll(/<option value="([^"]+)"/g)].map((m) => m[1] ?? '');
    assert.deepEqual([offered('tatuaje'), offered('laser')], [['Artista Uno'], ['Artista Dos']]);
    const wrong = await app.send(app.studio.slug, validBody({ document: '66666666Q', artist: 'Artista Dos' }));
    assert.ok((await wrong.json() as { errors: Record<string, string> }).errors.artist);
  });

  it('no deja ver nada de otro estudio', async () => {
    const other = testStudio({ slug: 'otro-estudio' });
    await app.deps.store.saveStudio(other);
    const { consent } = await sign(app.deps, other, { document: '11111111H' });
    for (const p of ['', '/comprobar', `/documentos/${consent.id}.pdf`, '/expediente']) assert.equal((await app.req(`/panel/consentimientos/${consent.id}${p}`)).status, 404, p);
    assert.equal((await app.post(`/panel/consentimientos/${consent.id}/cambios/nota`, { texto: 'x' })).status, 404);
    assert.equal((await app.req(`/panel/clientes/${consent.clientId}`)).status, 404);
  });

  it('cierra la sesión', async () => {
    assert.equal((await app.post('/panel/logout')).status, 303);
    assert.equal((await app.req('/panel')).status, 303);
  });
});

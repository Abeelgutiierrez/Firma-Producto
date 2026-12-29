// AF-39, AF-41 · El trabajo del día en el panel: aplazar, anotar lo que pasa, corregir una sesión, buscar en el libro de
// registro y preparar el expediente para una inspección.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { hashOf } from '../../src/domain/record.js';
import type { Consent } from '../../src/domain/types.js';
import { todayIso } from '../../src/domain/util.js';
import { accept, birthIn, current, fakeDni, review, reviewBody, sessionBody, sign, validBody, work, yesTo } from '../helpers.js';
import type { Body } from '../helpers.js';
import { pdfPages, pdfText } from '../pdf.js';
import { startApp } from '../server.js';
import type { FormData, TestApp } from '../server.js';
import { unzip } from '../zip.js';

let app: TestApp;
before(async () => {
  app = await startApp();
  await app.login('dueño');
});
after(() => app.close());

let n = 100;
const signOne = async (over: Body = {}): Promise<Consent> => (await sign(app.deps, app.studio, { document: fakeDni(++n), ...over })).consent;
const ready = async (over: Body = {}): Promise<Consent> => review(app.deps, await signOne(over));
const done = async (over: Body = {}, session: Body = {}): Promise<Consent> => work(app.deps, app.studio, await ready(over), session);
const at = (c: Consent): string => `/panel/consentimientos/${c.id}`;
const status = async (c: Consent): Promise<string> => (await current(app.deps, c)).status;
const sessionForm = (over: Body = {}): FormData =>
  Object.fromEntries(Object.entries(sessionBody('tatuaje', over)).map(([k, v]) => (Array.isArray(v) ? [`${k}[]`, v as string[]] : [k, String(v)])));

describe('antes de empezar', () => {
  it('se puede aplazar con un motivo y volver a comprobar otro día', async () => {
    const c = await signOne(yesTo({ diabetes: 'Dato ficticio' }));
    const empty = await app.post(`${at(c)}/aplazar`, { motivo: '' });
    assert.equal(empty.status, 422);
    assert.equal((await app.post(`${at(c)}/aplazar`, { motivo: 'Traerá un informe' })).headers.get('location'), `${at(c)}?msg=aplazado`);
    assert.equal(await status(c), 'aplazado');
    assert.ok((await app.text(at(c))).includes('Traerá un informe'));
    // Con «Sí» a una pregunta que pide informe, sin marcarlo no se puede empezar.
    const body = await reviewBody(app.deps, c);
    assert.ok('informe' in body);
    const rest = Object.fromEntries(Object.entries(body).filter(([k]) => k !== 'informe'));
    assert.equal((await app.post(`${at(c)}/comprobar`, rest)).status, 422);
    assert.equal((await app.post(`${at(c)}/comprobar`, body)).status, 303);
    assert.equal(await status(c), 'listo');
  });

  it('dos personas comprueban a la vez: se anota una sola vez', async () => {
    const c = await signOne({ email: '' });
    const body = await reviewBody(app.deps, c);
    const results = await Promise.all([app.post(`${at(c)}/comprobar`, body), app.post(`${at(c)}/comprobar`, body)]);
    assert.deepEqual(results.map((r) => r.status), [303, 303]);
    assert.equal((await app.deps.store.eventsOf(c.id)).filter((e) => e.kind === 'comprobado').length, 1);
  });

  it('si trae datos nuevos los enseña al lado de los de su ficha, y se puede no cambiarla', async () => {
    const document = fakeDni(++n);
    await review(app.deps, await signOne({ document, phone: '611 111 111' }));
    const again = await signOne({ document, phone: '622 222 222' });
    const page = await app.text(`${at(again)}/comprobar`);
    assert.ok(page.includes('611 111 111') && page.includes('622 222 222'));
    assert.equal((await app.post(`${at(again)}/comprobar`, { ...(await reviewBody(app.deps, again)), actualizar: 'no' })).status, 303);
    assert.equal((await app.deps.store.clientById(app.studio.id, again.clientId))?.phone, '611 111 111');
  });
});

describe('lo que puede pasar después', () => {
  it('revocar: la persona se echa atrás y ya no se puede trabajar con ese consentimiento', async () => {
    const c = await ready();
    assert.equal((await app.post(`${at(c)}/cambios/revocar`, { motivo: '' })).headers.get('location'), `${at(c)}?msg=anotado`);
    assert.equal(await status(c), 'revocado');
    const page = await app.text(at(c));
    assert.ok(page.includes('No ha querido dar el motivo') && !page.includes(`${at(c)}/sesion"`));
    assert.equal((await app.req(`${at(c)}/sesion`)).headers.get('location'), at(c));
  });

  it('anular lo firmado por error exige el motivo y deja sin valor los enlaces ya dados', async () => {
    const { id, thanks } = await app.sign(validBody({ document: fakeDni(++n) }));
    const c = await current(app.deps, { id } as Consent);
    const bad = await app.post(`${at(c)}/cambios/anular`, { motivo: '' });
    assert.equal(bad.status, 422);
    assert.match(await bad.text(), /<details open[^>]*>[\s\S]*Escribe por qué se anula/);
    assert.equal((await app.post(`${at(c)}/cambios/anular`, { motivo: 'Servicio equivocado' })).status, 303);
    assert.equal(await status(c), 'anulado');
    assert.equal((await app.req(`/copia/${thanks.split('/').pop()}`)).status, 410);
  });

  it('una reacción adversa queda en su historial y en el libro de registro, a falta de comunicarla', async () => {
    const c = await done();
    const bad = await app.post(`${at(c)}/cambios/reaccion`, { aparicion: '2099-01-01', sintomas: '' });
    assert.equal(bad.status, 422);
    const text = await bad.text();
    assert.ok(text.includes('Escribe cuándo empezó') && text.includes('Describe qué le pasa'));
    await app.post(`${at(c)}/cambios/reaccion`, { aparicion: todayIso(), sintomas: 'Picor ficticio', producto: 'Negro de prueba', atencion: 'si', comunicada: '' });
    assert.ok((await app.text(at(c))).includes('Sin comunicar al Departament de Salut'));
    const register = await app.text('/panel/registro');
    assert.ok(register.includes('Picor ficticio') && register.includes('<b>Pendiente</b>'));
    assert.equal(await status(c), 'terminado', 'no cambia el estado');
  });

  it('retirar el permiso de las fotos solo sale si lo dio, y una vez', async () => {
    const without = await ready();
    assert.ok(!(await app.text(at(without))).includes('cambios/retirar_imagenes'));
    const c = await ready(accept({ images: true }));
    assert.ok((await app.text(at(c))).includes('cambios/retirar_imagenes'));
    await app.post(`${at(c)}/cambios/retirar_imagenes`, { donde: 'Perfil ficticio' });
    const page = await app.text(at(c));
    assert.ok(page.includes('Quitadas de: Perfil ficticio') && !page.includes('cambios/retirar_imagenes'));
  });

  it('un cambio que no existe o que ya no toca no hace nada', async () => {
    const c = await done();
    assert.equal((await app.post(`${at(c)}/cambios/inventado`)).status, 404);
    assert.equal((await app.post(`${at(c)}/cambios/constructor`)).status, 404);
    assert.equal((await app.post(`${at(c)}/cambios/anular`, { motivo: 'Tarde' })).headers.get('location'), `${at(c)}?msg=conflicto`);
    assert.equal(await status(c), 'terminado');
  });
});

describe('registrar y corregir sesiones', () => {
  it('los errores conservan lo escrito, con todas las filas', async () => {
    const c = await ready();
    const res = await app.post(`${at(c)}/sesion`, sessionForm({ brand: ['Uno', 'Dos', 'Tres'], name: ['A', 'B', 'C'], lot: ['1', '', '3'], expiry: ['', '', ''], registration: ['', '', ''], notes: 'Nota ficticia' }));
    assert.equal(res.status, 422);
    const page = await res.text();
    for (const value of ['value="Uno"', 'value="Dos"', 'value="Tres"', 'Nota ficticia', 'Completa lote en la fila 2']) assert.ok(page.includes(value), value);
    assert.equal((await app.deps.store.sessionsOf(c.id)).length, 0);
  });

  it('avisa si el n.º de registro no parece de la AEMPS, y lo guarda igual', async () => {
    const c = await ready();
    assert.match(await app.text(`${at(c)}/sesion`), /role="status" data-registration="\^/);
    const saved = await app.post(`${at(c)}/sesion`, sessionForm({ registration: ['REG 77'] }));
    assert.equal(saved.headers.get('location'), `${at(c)}?msg=sesion_correo_registro`);
    const page = await app.text(saved.headers.get('location') ?? '');
    assert.ok(page.includes('suele ser un número y «-PE»') && page.includes('REG 77'));
    for (const good of ['901-PE', '901 PE', '12345-pe']) {
      const other = await ready();
      assert.equal((await app.post(`${at(other)}/sesion`, sessionForm({ registration: [good] }))).headers.get('location'), `${at(other)}?msg=sesion_correo`, good);
    }
  });

  it('corregir: sale relleno, exige el motivo y quedan las dos versiones', async () => {
    const c = await done({}, { lot: ['LOTE-VIEJO'] });
    const page = await app.text(`${at(c)}/sesion?n=1`);
    assert.ok(page.includes('value="LOTE-VIEJO"') && page.includes('name="reason"'));
    assert.equal((await app.post(`${at(c)}/sesion?n=1`, sessionForm({ lot: ['LOTE-NUEVO'] }))).status, 422);
    assert.equal((await app.post(`${at(c)}/sesion?n=1`, sessionForm({ lot: ['LOTE-NUEVO'], reason: 'Lote mal copiado' }))).status, 303);
    await app.idle();
    const detail = await app.text(at(c));
    assert.ok(detail.includes('LOTE-NUEVO') && detail.includes('Se conservan las 2 versiones') && detail.includes('Motivo: Lote mal copiado'));
    assert.ok(detail.includes('Justificante de la sesión 1, versión 2'));
    const receipt = await app.req(`${at(c)}/documentos/${c.id}-justificante-1.2.pdf`);
    assert.match(await pdfText(Buffer.from(await receipt.arrayBuffer())), /[Ss]ustituye/);
    assert.equal((await app.req(`${at(c)}/sesion?n=9`)).headers.get('location'), at(c));
  });

  it('ofrece los productos usados hace poco en ese servicio', async () => {
    await done({}, { lot: ['LOTE-RECIENTE'] });
    assert.ok((await app.text(`${at(await ready())}/sesion`)).includes('LOTE-RECIENTE'));
    const laser = await ready({ service: 'laser' });
    const page = await app.text(`${at(laser)}/sesion`);
    assert.ok(!page.includes('LOTE-RECIENTE') && !page.includes('name="lot[]"'), 'el láser no lleva productos');
  });
});

describe('libro de registro', () => {
  it('se busca por lote y por fecha, y se descarga para Excel', async () => {
    const c = await done({ firstName: 'Berta', lastName: '=SUMA(A1)' }, { lot: ['LOTE-UNICO'], notes: 'Observación ficticia' });
    const page = await app.text('/panel/registro?q=lote-unico');
    assert.ok(page.includes('LOTE-UNICO') && page.includes(at(c)));
    assert.ok(!(await app.text(`/panel/registro?q=lote-unico&hasta=2020-01-01`)).includes('LOTE-UNICO'));
    const res = await app.req(`/panel/registro.csv?q=lote-unico&desde=${todayIso()}`);
    assert.match(res.headers.get('content-disposition') ?? '', new RegExp(`libro-de-registro-${app.studio.slug}-${todayIso()}\\.csv`));
    const csv = Buffer.from(await res.arrayBuffer()).toString('utf8');
    const [header, row, ...rest] = csv.trimEnd().split('\r\n');
    assert.ok(header?.startsWith('\uFEFF') && header.includes('Lote'), 'con la marca que Excel necesita para los acentos');
    assert.ok(row?.includes('LOTE-UNICO') && row.includes('Observación ficticia') && row.includes('Artista Uno'));
    assert.equal(rest.length, 0);
    assert.doesNotMatch(csv, /;=SUMA/, 'nada se ejecuta como fórmula');
  });

  it('impreso dice de quién es, con qué autorización y qué se ha buscado', async () => {
    const page = await app.text('/panel/registro?q=lote-unico&desde=2026-01-05');
    const head = /<p class="print-only">(.*?)<\/p>/s.exec(page)?.[1] ?? '';
    const { studio } = app;
    for (const x of [studio.name, studio.legalName, studio.cif, studio.authorization, 'desde el 05/01/2026', 'con «lote-unico»']) assert.ok(head.includes(x), x);
  });

  it('las fechas que no existen se ignoran en vez de fallar', async () => {
    await app.text('/panel/registro?desde=2026-02-31&hasta=ayer&pagina=abc');
  });
});

describe('expediente para una inspección', () => {
  it('lleva los documentos, la copia exacta de lo firmado, el historial y cómo comprobarlo', async () => {
    const c = await done(yesTo({ medicacion: 'Dato de salud ficticio' }));
    const res = await app.req(`${at(c)}/expediente`);
    assert.equal(res.headers.get('content-type'), 'application/zip');
    assert.match(res.headers.get('content-disposition') ?? '', /filename="expediente-cs-[0-9a-f]{4}/);
    const files = unzip(Buffer.from(await res.arrayBuffer()));
    assert.deepEqual([...files.keys()].sort(), ['LEEME.txt', `${c.id}-justificante-1.pdf`, `${c.id}.pdf`, 'datos-firmados.json', 'historial.json', 'sesiones.json', 'verificacion.txt'].sort());
    assert.equal(hashOf(String(files.get('datos-firmados.json'))), c.signHash);
    const readme = String(files.get('LEEME.txt'));
    assert.ok(readme.includes(c.signHash) && readme.includes('certutil -hashfile datos-firmados.json SHA256'));
    assert.ok(String(files.get('verificacion.txt')).startsWith('Todo cuadra.'));
    const history = JSON.parse(String(files.get('historial.json'))) as Array<{ hecho: string; quien: string }>;
    assert.deepEqual(history.map((e) => e.hecho), ['Firmado', 'Comprobado: se puede empezar', 'Sesión registrada']);
  });
});

describe('en papel y con el código QR', () => {
  it('cada servicio que ofrece el estudio tiene su formulario, en los dos idiomas', async () => {
    const page = await app.text('/panel/qr');
    for (const service of app.studio.services) {
      assert.ok(page.includes(`/panel/papel/${service}`), service);
      for (const lang of ['es', 'ca']) {
        const res = await app.req(`/panel/papel/${service}?lang=${lang}`);
        assert.equal(res.status, 200);
        assert.match(res.headers.get('content-disposition') ?? '', new RegExp(`^inline; filename="formulario-${service}-${lang}\\.pdf"`));
        const pages = await pdfPages(Buffer.from(await res.arrayBuffer()));
        const text = pages.join(' ');
        assert.ok(text.includes(app.studio.name) && text.includes(app.studio.authorization), `${service} ${lang}`);
        assert.doesNotMatch(text, /undefined|null|\{\w+\}/);
      }
    }
  });

  it('no hay formulario de lo que el estudio no ofrece', async () => {
    await app.deps.store.saveStudio({ ...app.studio, services: ['tatuaje'] });
    assert.equal((await app.req('/panel/papel/laser')).status, 404);
    assert.equal((await app.req('/panel/papel/inventado')).status, 404);
    await app.deps.store.saveStudio(app.studio);
  });
});

describe('pantalla de «Hoy»', () => {
  it('enseña a quién hay que comprobar, con quién se puede trabajar y los próximos cumpleaños', async () => {
    const waiting = await signOne({ firstName: 'Espera', lastName: 'Ficticia' });
    const toWork = await ready({ firstName: 'Lista', lastName: 'Ficticia' });
    await ready({ firstName: 'Cumple', lastName: 'Ficticia', birthDate: birthIn(2, 30), ...accept({ marketing: true }) });
    const page = await app.text('/panel');
    assert.ok(page.includes(at(waiting)) && page.includes(at(toWork)));
    assert.match(page, /Cumpleaños de esta semana[\s\S]*Cumple Ficticia<\/a> dentro de 2 días/);
    await app.login('empleado');
    assert.ok(!(await app.text('/panel')).includes('Cumpleaños de esta semana'), 'el empleado no ve los cumpleaños');
    await app.login('dueño');
  });

  it('muchos resultados se reparten en páginas que conservan la búsqueda', async () => {
    const { total, size } = await app.deps.store.searchConsents(app.studio.id, { q: 'ficticia' });
    for (let i = total; i <= size; i++) await signOne();
    const first = await app.text('/panel/consentimientos?q=ficticia');
    assert.match(first, /href="[^"]*q=ficticia[^"]*pagina=2/);
    const second = await app.text('/panel/consentimientos?q=ficticia&pagina=2');
    assert.ok(second.includes('data-href="/panel/consentimientos/'));
    assert.equal((await app.req('/panel/consentimientos?pagina=9999')).status, 200);
  });

  it('«Ver todos» enseña justo los que esperan: los que faltan por comprobar y los aplazados', async () => {
    const link = /href="(\/panel\/consentimientos\?estado=esperando)">Ver los (\d+)</.exec(await app.text('/panel'));
    assert.ok(link?.[1]);
    assert.ok((await app.text(link[1])).includes(`${link[2]} resultados`));
  });
});

describe('correo de prueba (AF-12)', () => {
  it('el dueño se manda uno, queda anotado y no puede repetirlo sin fin', async () => {
    await app.login('dueño');
    assert.match(await app.text('/panel/correos'), /action="\/panel\/correos\/prueba"/);
    const res = await app.post('/panel/correos/prueba');
    const to = res.headers.get('location') ?? '';
    assert.match(to, /^\/panel\/correos\/\w+\?msg=prueba_ok$/);
    assert.equal(app.mailer.last.to, (await app.user('dueño')).email);
    assert.equal(app.mailer.last.fromName, app.studio.name);
    assert.match(await app.text(to), /bandeja de entrada/);
    for (let i = 0; i < 4; i++) await app.post('/panel/correos/prueba');
    const sent = app.mailer.sent.length;
    assert.equal((await app.post('/panel/correos/prueba')).headers.get('location'), '/panel/correos?msg=prueba_muchas');
    assert.equal(app.mailer.sent.length, sent);
  });

  it('el empleado no puede', async () => {
    await app.login('empleado');
    assert.equal((await app.post('/panel/correos/prueba')).status, 403);
    await app.login('dueño');
  });
});

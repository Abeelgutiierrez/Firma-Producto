// AF-37 · Quien elige catalán lo tiene todo en catalán: formulario, errores, gracias, documentos, correos y baja.
// El panel, que es para el equipo, va en castellano.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { unsubscribeToken } from '../../src/domain/unsubscribe.js';
import type { Consent } from '../../src/domain/types.js';
import { dict } from '../../src/i18n/index.js';
import { accept, current, fakeDni, minorBody, review, reviewBody, sessionBody, sign, validBody, work } from '../helpers.js';
import { pdfText, says } from '../pdf.js';
import { birthForm, startApp } from '../server.js';
import type { FormData, TestApp } from '../server.js';

let app: TestApp;
before(async () => { app = await startApp(); });
after(() => app.close());

const ca = dict('ca');
/** Lo que ve la persona: sin etiquetas, ni la configuración que lee el programa, ni el selector de idioma. */
const visible = (page: string): string => page.replace(/<script[\s\S]*?<\/script>|<head>[\s\S]*?<\/head>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
/** Palabras que en catalán no existen: si salen, hay algo sin traducir. */
const SPANISH = /\b(tus datos|siguiente|atrás|firma aquí|apellidos|correo electrónico|teléfono|fecha de|enlace|gracias|descargar|hoy|nombre|años|estudio de tatuaje|el tuyo)\b/i;
const noSpanish = (page: string, where: string): void => {
  const found = SPANISH.exec(visible(page));
  assert.equal(found, null, `${where}: «${found?.[0]}»`);
};

describe('en catalán, de principio a fin', () => {
  let id = '';

  it('el formulario sale en el idioma que se pide o en el del móvil, y lo recuerda', async () => {
    const s = `/s/${app.studio.slug}`;
    const page = await app.text(`${s}?lang=ca`);
    assert.match(page, /<html lang="ca"/);
    assert.ok(page.includes('Pas 1 de 5') && page.includes(ca.form.who.title) && page.includes(ca.form.sign.submit));
    noSpanish(page, 'formulario');
    const phone = await app.req(s, { headers: { 'Accept-Language': 'ca-ES,ca;q=0.9,es;q=0.8' } });
    assert.match(await phone.text(), /<html lang="ca"/);
    const asked = await app.req(`${s}?lang=ca`);
    const cookie = /lang=ca/.exec(asked.headers.get('set-cookie') ?? '');
    assert.ok(cookie, 'guarda la elección');
    assert.match(await (await app.req(s, { headers: { Cookie: 'lang=ca', 'Accept-Language': 'es' } })).text(), /<html lang="ca"/);
    assert.match(await (await app.req(`${s}?modo=mostrador`, { headers: { Cookie: 'lang=ca', 'Accept-Language': 'es' } })).text(), /<html lang="es"/, 'en la tableta compartida no vale la elección de la persona anterior');
  });

  it('los avisos legales también', async () => {
    for (const what of ['privacidad', 'aviso-legal']) {
      const page = await app.text(`/s/${app.studio.slug}/${what}?lang=ca`);
      assert.match(page, /<html lang="ca"/);
      noSpanish(page, what);
    }
  });

  it('los errores llegan en catalán', async () => {
    const res = await app.send(app.studio.slug, { lang: 'ca', firstName: '' });
    const { errors } = await res.json() as { errors: Record<string, string> };
    assert.equal(errors.firstName, ca.errors.firstName);
    assert.equal(errors.signature, ca.errors.signature);
    assert.ok(Object.values(errors).every((e) => !SPANISH.test(e)), JSON.stringify(errors));
  });

  it('firma, gracias y copia por correo', async () => {
    const signed = await app.sign(validBody({ lang: 'ca', ...accept({ marketing: true }) }));
    id = signed.id;
    const thanks = await app.text(signed.thanks);
    assert.ok(thanks.includes(ca.thanks.title('Ana')));
    noSpanish(thanks, 'gracias');
    const kiosk = await app.text(`/s/${app.studio.slug}/gracias?modo=mostrador&lang=ca`);
    assert.ok(kiosk.includes(ca.thanks.kioskTitle));
    noSpanish(kiosk, 'gracias en la tableta');

    await app.login('empleado');
    const at = `/panel/consentimientos/${id}`;
    const review = await app.text(`${at}/comprobar`);
    assert.match(review, /<html lang="es"/);
    assert.ok(review.includes('Comprobar'), 'el equipo trabaja en castellano');
    assert.equal((await app.post(`${at}/comprobar`, await reviewBody(app.deps, await current(app.deps, { id } as Consent)))).status, 303);
    await app.idle();
    assert.equal(app.mailer.last.subject, ca.mail.copySubject(app.studio.name));
    assert.match(app.mailer.last.html, /<html lang="ca"/);
    noSpanish(app.mailer.last.html, 'correo de la copia');
    app.as('');
    const link = app.mailer.link('copia');
    const gate = await app.text(link);
    assert.ok(gate.includes(ca.documents.openTitle) && gate.includes(ca.form.who.birth));
    noSpanish(gate, 'fecha de nacimiento');
    assert.ok((await (await app.form(link, birthForm('1950-01-01'))).text()).includes(ca.documents.openWrong));
    const opened = await app.open(link);
    const documents = await (await opened.get()).text();
    assert.ok(documents.includes(ca.documents.title) && documents.includes(ca.documents.download));
    noSpanish(documents, 'documentos');
    const pdf = await opened.get(`${id}.pdf`);
    const text = await pdfText(Buffer.from(await pdf.arrayBuffer()));
    assert.ok(says(text, 'Consentiment informat per a') && !says(text, 'Consentimiento informado'));
  });

  it('el justificante y las curas, también', async () => {
    await app.login('empleado');
    const session = Object.fromEntries(Object.entries(sessionBody()).map(([k, v]) => (Array.isArray(v) ? [`${k}[]`, v as string[]] : [k, String(v)]))) as FormData;
    assert.equal((await app.post(`/panel/consentimientos/${id}/sesion`, session)).status, 303);
    await app.idle();
    app.as('');
    assert.equal(app.mailer.last.subject, ca.mail.receiptSubject(app.studio.name));
    noSpanish(app.mailer.last.html, 'correo del justificante');
    const pdf = await (await app.open(app.mailer.link('copia'))).get(`${id}-justificante-1.pdf`);
    assert.match(pdf.headers.get('content-disposition') ?? '', /justificante-/);
    const text = await pdfText(Buffer.from(await pdf.arrayBuffer()));
    assert.ok(says(text, 'Justificant') && says(text, 'Tintes utilitzades'));
    const [event] = (await app.deps.store.eventsOf(id)).filter((e) => e.kind === 'copia_descargada');
    assert.ok(event);
  });

  it('la baja de las promociones, en el idioma de su ficha', async () => {
    const consent = await current(app.deps, { id } as Consent);
    const path = `/baja/${unsubscribeToken(app.deps.keys, { id: consent.clientId, studioId: app.studio.id })}`;
    const page = await app.text(path);
    assert.ok(page.includes(ca.unsubscribe.title) && page.includes(ca.unsubscribe.button));
    noSpanish(page, 'baja');
    const done = await (await app.form(path)).text();
    assert.ok(done.includes(ca.unsubscribe.doneText(app.studio.name).replace(/’/g, '’')));
  });

  it('un menor firma con su madre en catalán y los parentescos se entienden', async () => {
    const res = await app.send(app.studio.slug, minorBody(16, { relation: 'Madre' }, { lang: 'ca', document: fakeDni(5) }));
    assert.equal(res.status, 422, 'el parentesco tiene que ser uno de los que se ofrecen en catalán');
    const minor = await app.sign(minorBody(16, { relation: 'Mare' }, { lang: 'ca', document: fakeDni(5) }));
    const signed = await app.deps.store.signedRecord(await current(app.deps, { id: minor.id } as Consent));
    assert.equal(signed?.record.representante?.relacion, 'Mare');
  });

  it('en el panel, lo anotado en la sesión sale en castellano aunque el justificante vaya en catalán', async () => {
    const { consent } = await sign(app.deps, app.studio, { lang: 'ca', service: 'laser', document: fakeDni(6) });
    const done = await work(app.deps, app.studio, await review(app.deps, consent), { f_modo: 'suave' });
    await app.login('dueño');
    for (const path of [`/panel/consentimientos/${done.id}`, '/panel/registro', '/panel/registro.csv']) {
      const page = await app.text(path);
      assert.ok(page.includes('Aparato') && page.includes('Suave'), path);
      assert.ok(!page.includes('Aparell') && !page.includes('Suau'), path);
    }
  });

  it('un enlace que no vale lo dice en el idioma del móvil', async () => {
    const res = await app.req(`/copia/${'A'.repeat(43)}`, { headers: { 'Accept-Language': 'ca' } });
    assert.equal(res.status, 404);
    assert.ok((await res.text()).includes(ca.documents.badTitle));
  });
});

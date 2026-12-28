// AF-16, AF-39 · Documentos para el cliente: un enlace personal que caduca, nunca el PDF adjunto, y solo cuando el
// equipo ha comprobado quién es.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { hashCopyToken, sendDocuments } from '../../src/domain/copy.js';
import { BrevoMailer } from '../../src/domain/mailer.js';
import type { Mailer } from '../../src/domain/mailer.js';
import { ACTOR, clientOf, fakeDni, review, reviewBody, sign, TEST_PROFILE, TEST_URL, validBody, yesTo } from '../helpers.js';
import type { Body, Signed } from '../helpers.js';
import { startApp } from '../server.js';
import type { TestApp } from '../server.js';

let app: TestApp;
const DAYS = TEST_PROFILE.options.copyLinkDays;
before(async () => {
  app = await startApp();
  await app.login('empleado');
});
after(() => app.close());

const at = (id: string): string => `/panel/consentimientos/${id}`;
/** Firma en la web y lo comprueba una persona del estudio: entonces sale la copia. */
async function signAndReview(body: Body): Promise<string> {
  const { id } = await app.sign(validBody(body));
  const consent = await app.deps.store.consentById(id);
  assert.ok(consent);
  assert.equal((await app.post(`${at(id)}/comprobar`, await reviewBody(app.deps, consent))).status, 303);
  await app.idle();
  return id;
}
/** Envía la copia sin pasar por el panel, con otra fecha u otro proveedor de correo. */
async function sendDirect({ consent, record }: Signed, over: { mailer?: Mailer; now?: Date } = {}) {
  const deps = { ...app.deps, mailer: over.mailer ?? app.mailer };
  return sendDocuments(deps, { studio: app.studio, consent, record, client: await clientOf(app.deps, consent), actor: ACTOR, ...(over.now ? { now: over.now } : {}) });
}

describe('copia al cliente (AF-16)', () => {
  it('al comprobar le llega un enlace (no un adjunto) que da su PDF', async () => {
    const id = await signAndReview({ document: fakeDni(44444444), email: 'ana.copia@persona.example', ...yesTo({ diabetes: 'Nota de salud ficticia' }) });
    const msg = app.mailer.last;
    assert.equal(msg.to, 'ana.copia@persona.example');
    assert.equal(msg.replyTo, app.studio.email);
    const link = app.mailer.link('copia');
    assert.match(link, /^\/copia\/[\w-]{43}$/);
    // La dirección no lleva el id del consentimiento ni datos personales; el correo no lleva salud ni el PDF.
    assert.ok(!link.includes(id) && !link.includes('44444444') && !/ana/i.test(link.slice(7, 12)));
    assert.doesNotMatch(msg.html, /diabetes|Nota de salud|%PDF|44444444/i);
    assert.ok(msg.html.includes(app.studio.name));
    // Página y PDF, sin sesión del panel.
    const cookie = await app.login('empleado');
    app.as('');
    const page = await app.text(link);
    assert.ok(page.includes('Tu consentimiento firmado') && page.includes('Descargar'));
    const pdf = await app.req(`${link}/${id}.pdf`);
    assert.equal(pdf.status, 200);
    assert.equal(pdf.headers.get('content-type'), 'application/pdf');
    assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString(), '%PDF-');
    app.as(cookie);
    // Queda registrado: el correo ligado al consentimiento, sin el enlace, y la descarga.
    const [mail] = await app.deps.store.mailsOfConsent(app.studio.id, id);
    assert.equal(mail?.kind, 'copia');
    assert.equal(mail?.status, 'enviado');
    assert.ok(!mail?.html.includes(link));
    assert.ok((await app.deps.store.accessLogFor(app.studio.id, id)).some((e) => e.action === 'descarga_cliente' && e.userId === null));
  });

  it('descargarla varias veces deja un solo hecho en el historial y todas las descargas en el registro', async () => {
    const id = await signAndReview({ document: fakeDni(44444445) });
    const link = app.mailer.link('copia');
    for (let i = 0; i < 3; i++) assert.equal((await app.req(`${link}/${id}.pdf`)).status, 200);
    assert.equal((await app.deps.store.eventsOf(id)).filter((e) => e.kind === 'copia_descargada').length, 1);
    assert.equal((await app.deps.store.accessLogFor(app.studio.id, id)).filter((e) => e.action === 'descarga_cliente').length, 3);
  });

  it('el enlace caduca a los 30 días y entonces explica cómo pedir la copia al estudio', async () => {
    const signed = await sign(app.deps, app.studio, { document: fakeDni(55555555) });
    await sendDirect(signed, { now: new Date(Date.now() - DAYS * 86400000 - 1000) });
    const link = app.mailer.link('copia');
    for (const p of [link, `${link}/${signed.consent.id}.pdf`]) {
      const res = await app.req(p);
      assert.equal(res.status, 410, p);
      const text = await res.text();
      assert.match(text, /caducado/);
      assert.ok(text.includes(app.studio.phone));
      assert.doesNotMatch(text, /%PDF/);
    }
    await sendDirect(signed, { now: new Date(Date.now() - DAYS * 86400000 + 60000) });
    assert.equal((await app.req(app.mailer.link('copia'))).status, 200, 'un minuto antes todavía vale');
  });

  it('la página de gracias deja de valer al cabo de una hora', async () => {
    const { thanks } = await app.sign(validBody({ document: fakeDni(55555556) }));
    await app.deps.db.query('UPDATE copy_links SET expires_at = $2 WHERE token_hash = $1', [hashCopyToken(thanks.split('/').pop() ?? ''), new Date(Date.now() - 1000).toISOString()]);
    const res = await app.req(thanks);
    assert.equal(res.status, 410);
    assert.doesNotMatch(await res.text(), /Ana/);
  });

  it('un enlace inventado o mal formado no da nada', async () => {
    assert.equal((await app.req(`/copia/${'A'.repeat(43)}`)).status, 404);
    assert.equal((await app.req('/copia/corto')).status, 404);
    const id = await signAndReview({ document: fakeDni(55555557) });
    // Un enlace bueno solo da los documentos de su consentimiento.
    const other = await sign(app.deps, app.studio, { document: fakeDni(55555558) });
    assert.equal((await app.req(`${app.mailer.link('copia')}/${other.consent.id}.pdf`)).status, 404);
    assert.equal((await app.req(`${app.mailer.link('copia')}/${id}.pdf`)).status, 200);
  });

  it('un estudio puede reenviarla con un enlace nuevo, y el anterior deja de servir', async () => {
    const id = await signAndReview({ document: fakeDni(66666666), email: 'reenvio@persona.example' });
    const first = app.mailer.link('copia');
    const res = await app.post(`${at(id)}/copia`);
    assert.equal(res.headers.get('location'), `${at(id)}?msg=copia_ok`);
    const second = app.mailer.link('copia');
    assert.notEqual(first, second);
    assert.equal((await app.req(first)).status, 410);
    assert.equal((await app.req(second)).status, 200);
    assert.deepEqual((await app.deps.store.mailsOfConsent(app.studio.id, id)).map((m) => m.manual), [true, false]);
    assert.ok((await app.text(at(id))).includes('Enviar a reenvio@persona.example'));
    // El reenvío sin token CSRF no vale.
    const before = app.mailer.sent.length;
    assert.equal((await app.form(`${at(id)}/copia`)).status, 403);
    assert.equal(app.mailer.sent.length, before);
  });

  it('sin correo no se envía nada y el panel lo explica', async () => {
    const before = app.mailer.sent.length;
    const id = await signAndReview({ document: fakeDni(77777777), email: '' });
    assert.equal(app.mailer.sent.length, before);
    assert.deepEqual(await app.deps.store.mailsOfConsent(app.studio.id, id), []);
    assert.ok((await app.text(at(id))).includes('No ha dado su correo'));
    const res = await app.post(`${at(id)}/copia`);
    assert.equal(res.status, 422);
    assert.match(await res.text(), /no ha dado su correo/);
  });

  it('si el proveedor falla, la firma se guarda igual y el error queda a la vista', async () => {
    const signed = await sign(app.deps, app.studio, { document: fakeDni(88888888), email: 'fallo@persona.example' });
    await review(app.deps, signed.consent);
    const failing = new BrevoMailer('clave-ficticia', { email: 'a@b.example', name: 'A' }, (async () => new Response('caído', { status: 503 })) as typeof fetch);
    const sent = await sendDirect(signed, { mailer: failing });
    assert.ok('mail' in sent);
    assert.equal(sent.mail.status, 'error');
    const thrower: Mailer = { live: true, provider: 'roto', send: async () => { throw new Error('sin red'); } };
    assert.ok('mail' in await sendDirect(signed, { mailer: thrower }));
    const [last] = await app.deps.store.mailsOfConsent(app.studio.id, signed.consent.id);
    assert.equal(last?.error, 'sin red');
    const page = await app.text(at(signed.consent.id));
    assert.ok(page.includes('no ha salido'));
  });

  it('el token se guarda solo como hash', async () => {
    const token = app.mailer.link('copia').split('/').pop() ?? '';
    const rows = await app.deps.db.query<{ token_hash: string }>('SELECT token_hash FROM copy_links');
    assert.ok(rows.some((r) => r.token_hash === hashCopyToken(token)));
    assert.ok(rows.every((r) => !r.token_hash.includes(token)));
    assert.ok(app.mailer.last.html.includes(`${TEST_URL}/copia/${token}`));
  });
});

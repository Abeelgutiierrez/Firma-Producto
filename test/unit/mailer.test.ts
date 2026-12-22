// AF-12 · Envío de correos: Brevo con un fetch falso, modo simulado y registro de cada envío.
import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { createConsent } from '../../src/domain/consents.js';
import { BREVO_URL, BrevoMailer, SimulatedMailer, deliver, mailerFor } from '../../src/domain/mailer.js';
import type { Mailer } from '../../src/domain/mailer.js';
import type { Client } from '../../src/domain/types.js';
import { testDeps, testStudio, validBody } from '../helpers.js';

const deps = await testDeps();
const studio = testStudio();
let client: Client;

/** fetch falso que guarda la petición y responde lo indicado. */
function fakeFetch(status: number, body = '{"messageId":"<x@brevo>"}') {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fn = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return new Response(body, { status });
  }) as typeof fetch;
  return { fn, calls };
}

before(async () => {
  await deps.store.saveStudio(studio);
  const r = await createConsent(deps, studio, validBody());
  assert.ok('consent' in r);
  client = r.client;
});

describe('proveedor de correo (AF-12)', () => {
  it('sin clave o sin remitente queda en modo simulado; con las dos, Brevo', () => {
    assert.equal(mailerFor({ brevoApiKey: '', mailFrom: '', mailFromName: 'X' }).live, false);
    assert.equal(mailerFor({ brevoApiKey: 'clave-ficticia', mailFrom: '', mailFromName: 'X' }).live, false);
    const m = mailerFor({ brevoApiKey: 'clave-ficticia', mailFrom: 'avisos@anax.example', mailFromName: 'ANAX Firma' });
    assert.equal(m.live, true);
    assert.equal(m.provider, 'Brevo');
  });

  it('Brevo recibe remitente, destinatario, asunto, HTML, responder a y la clave en su cabecera', async () => {
    const { fn, calls } = fakeFetch(201);
    const mailer = new BrevoMailer('clave-ficticia', { email: 'avisos@anax.example', name: 'ANAX Firma' }, fn);
    assert.deepEqual(await mailer.send({ to: 'cliente@persona.example', subject: 'Hola', html: '<p>Hola</p>', replyTo: 'estudio@estudio.example' }), { status: 'enviado' });
    assert.equal(calls[0]?.url, BREVO_URL);
    assert.equal((calls[0]?.init.headers as Record<string, string>)['api-key'], 'clave-ficticia');
    assert.deepEqual(JSON.parse(String(calls[0]?.init.body)), {
      sender: { email: 'avisos@anax.example', name: 'ANAX Firma' },
      to: [{ email: 'cliente@persona.example' }],
      subject: 'Hola',
      htmlContent: '<p>Hola</p>',
      replyTo: { email: 'estudio@estudio.example' },
    });
  });

  it('Brevo recibe las cabeceras List-Unsubscribe de los correos comerciales (AF-14)', async () => {
    const { fn, calls } = fakeFetch(201);
    const mailer = new BrevoMailer('clave-ficticia', { email: 'avisos@anax.example', name: 'ANAX Firma' }, fn);
    const headers = { 'List-Unsubscribe': '<https://firma.example/baja/x>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' };
    await mailer.send({ to: 'cliente@persona.example', subject: 'Hola', html: '<p>Hola</p>', headers });
    assert.deepEqual((JSON.parse(String(calls[0]?.init.body)) as { headers: unknown }).headers, headers);
  });

  it('un rechazo o un fallo de red de Brevo se devuelve como error, sin lanzar y sin la clave', async () => {
    const rejected = await new BrevoMailer('clave-ficticia', { email: 'a@b.example', name: 'A' }, fakeFetch(401, '{"code":"unauthorized"}').fn)
      .send({ to: 'c@d.example', subject: 's', html: 'h' });
    assert.equal(rejected.status, 'error');
    assert.match(rejected.error ?? '', /Brevo 401: .*unauthorized/);
    const failing = (async () => { throw new Error('getaddrinfo ENOTFOUND'); }) as typeof fetch;
    const down = await new BrevoMailer('clave-ficticia', { email: 'a@b.example', name: 'A' }, failing).send({ to: 'c@d.example', subject: 's', html: 'h' });
    assert.equal(down.status, 'error');
    assert.match(down.error ?? '', /ENOTFOUND/);
    assert.doesNotMatch(`${rejected.error} ${down.error}`, /clave-ficticia/);
  });
});

describe('envío único y registro (AF-12)', () => {
  it('guarda cada envío con su estado: simulado, enviado y error', async () => {
    const send = (mailer: Mailer) => deliver({ store: deps.store, mailer }, {
      studioId: studio.id, clientId: client.id, kind: 'copia', to: client.email, subject: 'Tu copia', html: '<p>Copia</p>',
    });
    const sim = await send(new SimulatedMailer());
    const ok = await send(new BrevoMailer('k', { email: 'a@b.example', name: 'A' }, fakeFetch(201).fn));
    const bad = await send(new BrevoMailer('k', { email: 'a@b.example', name: 'A' }, fakeFetch(500, 'caído').fn));
    const saved = await deps.store.mailsOf(studio.id);
    assert.deepEqual([sim, ok, bad].map((m) => saved.find((s) => s.id === m.id)?.status), ['simulado', 'enviado', 'error']);
    assert.match(saved.find((s) => s.id === bad.id)?.error ?? '', /Brevo 500: caído/);
    assert.equal((await deps.store.accessLogFor(studio.id, client.id)).filter((e) => e.action === 'enviar_correo').length, 3);
  });

  it('un Mailer que lanza no rompe a quien envía: queda como error', async () => {
    const broken: Mailer = { live: true, provider: 'roto', send: async () => { throw new Error('explota'); } };
    const mail = await deliver({ store: deps.store, mailer: broken }, {
      studioId: studio.id, clientId: client.id, kind: 'copia', to: client.email, subject: 's', html: 'h',
    });
    assert.equal(mail.status, 'error');
    assert.equal(mail.error, 'explota');
  });

  it('admite correos sin cliente (invitación) y guarda el HTML indicado en lugar del enviado', async () => {
    const mail = await deliver({ store: deps.store, mailer: new SimulatedMailer() }, {
      studioId: studio.id, clientId: null, kind: 'invitacion', to: 'nuevo@estudio.example', subject: 'Invitación',
      html: '<a href="https://firma.example/entrar?token=secreto">Entrar</a>', storedHtml: '<p>[enlace de un solo uso]</p>',
    });
    const saved = await deps.store.mailById(studio.id, mail.id);
    assert.equal(saved?.clientId, null);
    assert.equal(saved?.kind, 'invitacion');
    assert.doesNotMatch(saved?.html ?? '', /secreto/);
  });
});

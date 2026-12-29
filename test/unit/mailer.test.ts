// AF-12 · Envío de correos: Brevo con un fetch falso, modo simulado y registro de cada envío.
import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { mergeEnv } from '../../scripts/correo.js';
import { readConfig } from '../../src/config.js';
import { BREVO_URL, BrevoMailer, SimulatedMailer, SmtpMailer, deliver, mailerFor, plainText } from '../../src/domain/mailer.js';
import type { Mailer } from '../../src/domain/mailer.js';
import type { Client } from '../../src/domain/types.js';
import { clientOf, sign, testDeps, testStudio } from '../helpers.js';
import { mailServer } from '../smtp.js';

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
  client = await clientOf(deps, (await sign(deps, studio)).consent);
});

describe('proveedor de correo (AF-12)', () => {
  it('sin clave o sin remitente queda en modo simulado; con las dos, Brevo', () => {
    assert.equal(mailerFor(readConfig({})).live, false);
    assert.equal(mailerFor(readConfig({ BREVO_API_KEY: 'clave-ficticia' })).live, false);
    const m = mailerFor(readConfig({ BREVO_API_KEY: 'clave-ficticia', MAIL_FROM: 'avisos@anax.example' }));
    assert.equal(m.live, true);
    assert.equal(m.provider, 'Brevo');
  });

  it('Brevo recibe remitente, destinatario, asunto, HTML, responder a y la clave en su cabecera', async () => {
    const { fn, calls } = fakeFetch(201);
    const mailer = new BrevoMailer('clave-ficticia', { email: 'avisos@anax.example', name: 'ANAX Firma' }, fn);
    assert.deepEqual(await mailer.send({ to: 'cliente@persona.example', subject: 'Hola', html: '<p>Hola</p>', replyTo: 'estudio@estudio.example', fromName: 'Tinta Ficticia' }), { status: 'enviado' });
    assert.equal(calls[0]?.url, BREVO_URL);
    assert.equal((calls[0]?.init.headers as Record<string, string>)['api-key'], 'clave-ficticia');
    assert.deepEqual(JSON.parse(String(calls[0]?.init.body)), {
      sender: { email: 'avisos@anax.example', name: 'Tinta Ficticia' },
      to: [{ email: 'cliente@persona.example' }],
      subject: 'Hola',
      htmlContent: '<p>Hola</p>',
      textContent: 'Hola',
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

describe('buzón propio por SMTP (AF-12)', () => {
  const env = (port: number, password = 'clave-ficticia') => ({ SMTP_HOST: '127.0.0.1', SMTP_PORT: String(port), SMTP_USER: 'avisos@estudio.example', SMTP_PASSWORD: password, MAIL_FROM_NAME: 'Estudio Ficticio' });

  it('entrega el mensaje con remitente, respuesta, baja, HTML y texto sin formato', async () => {
    const server = await mailServer();
    try {
      const mailer = mailerFor(readConfig(env(server.port)));
      assert.equal(mailer.live, true);
      await mailer.check();
      assert.deepEqual(await mailer.send({
        to: 'ona@persona.cat', subject: 'Tu copia está lista', html: '<p>Hola, Ona</p><a href="https://firma.example/copia/x">Ver</a>', replyTo: 'hola@estudio.example', fromName: 'Tinta Ficticia',
        headers: { 'List-Unsubscribe': '<https://firma.example/baja/x>', 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
      }), { status: 'enviado' });
      const [msg] = server.received;
      assert.equal(msg?.from, 'avisos@estudio.example');
      assert.deepEqual(msg?.to, ['ona@persona.cat']);
      for (const re of [/^From: Tinta Ficticia <avisos@estudio\.example>/m, /^Reply-To: hola@estudio\.example/m, /^List-Unsubscribe: <https:\/\/firma/m, /^List-Unsubscribe-Post: /m, /^Message-ID: /m, /text\/plain/, /text\/html/]) assert.match(msg?.raw ?? '', re);
    } finally { await server.close(); }
  });

  it('una contraseña mala o un servidor caído quedan como error, sin enseñar la contraseña', async () => {
    const server = await mailServer();
    const { port } = server;
    const wrong = mailerFor(readConfig(env(port, 'otra-clave-secreta')));
    const denied = await wrong.send({ to: 'ona@persona.cat', subject: 's', html: 'h' });
    await assert.rejects(wrong.check());
    await server.close();
    const down = await mailerFor(readConfig(env(port))).send({ to: 'ona@persona.cat', subject: 's', html: 'h' });
    assert.deepEqual([denied.status, down.status], ['error', 'error']);
    assert.doesNotMatch(`${denied.error} ${down.error}`, /clave-ficticia|otra-clave/);
    assert.match(down.error ?? '', /ECONNREFUSED/);
  });

  it('fuera de este ordenador nunca manda la contraseña ni el correo sin cifrar', async () => {
    const server = await mailServer();
    try {
      // En mayúsculas llega al mismo servidor, pero la app lo trata como a uno de fuera: exige cifrado y este no lo tiene.
      const local = await new SmtpMailer({ host: '127.0.0.1', port: server.port, user: 'avisos@estudio.example', password: 'clave-ficticia' }, { email: 'a@b.cat', name: 'A' }).send({ to: 'ona@persona.cat', subject: 's', html: 'h' });
      assert.equal(local.status, 'enviado');
      const remote = await new SmtpMailer({ host: 'LOCALHOST', port: server.port, user: 'avisos@estudio.example', password: 'clave-ficticia' }, { email: 'a@b.cat', name: 'A' }, 5000).send({ to: 'ona@persona.cat', subject: 's', html: 'h' });
      assert.equal(remote.status, 'error');
      assert.equal(server.received.length, 1);
    } finally { await server.close(); }
  });

  it('a las direcciones de ejemplo, como las de la demo, no se les escribe de verdad', async () => {
    const server = await mailServer();
    try {
      const mailer = mailerFor(readConfig(env(server.port)));
      for (const to of ['ona@persona.example', 'ona@example.com', 'ona@correo.test']) assert.deepEqual(await mailer.send({ to, subject: 's', html: 'h' }), { status: 'simulado' });
      assert.equal(server.received.length, 0);
    } finally { await server.close(); }
  });

  it('la configuración a medias no arranca, y el remitente por defecto es el del buzón', () => {
    assert.throws(() => readConfig({ SMTP_HOST: 'smtp.x.example', SMTP_USER: 'a@b.example' }), /SMTP_PASSWORD/);
    const c = readConfig({ SMTP_HOST: 'smtp.x.example', SMTP_USER: 'a@b.example', SMTP_PASSWORD: 'x' });
    assert.deepEqual([c.mailFrom, c.smtp.port], ['a@b.example', 587]);
  });

  it('el texto sin formato conserva los enlaces y quita estilos y etiquetas', () => {
    assert.equal(plainText('<html><head><title>x</title></head><body><p>Hola &amp; adiós</p><a style="a" href="https://a.example/x">Ver <b>aquí</b></a></body></html>'), 'Hola & adiós\nVer aquí (https://a.example/x)');
  });

  it('al conectar el correo se cambian solo sus líneas del .env', () => {
    assert.equal(mergeEnv('PORT=3000\nSMTP_HOST=viejo\n# nota\n', { SMTP_HOST: 'nuevo', SMTP_PORT: '587' }), 'PORT=3000\n# nota\nSMTP_HOST=nuevo\nSMTP_PORT=587\n');
  });
});

describe('envío único y registro (AF-12)', () => {
  it('guarda cada envío con su estado: simulado, enviado y error', async () => {
    const send = (mailer: Mailer) => deliver({ ...deps, mailer }, {
      studioId: studio.id, clientId: client.id, kind: 'copia', to: client.email, subject: 'Tu copia', html: '<p>Copia</p>',
    });
    const sim = await send(new SimulatedMailer());
    const ok = await send(new BrevoMailer('k', { email: 'a@b.example', name: 'A' }, fakeFetch(201).fn));
    const bad = await send(new BrevoMailer('k', { email: 'a@b.example', name: 'A' }, fakeFetch(500, 'caído').fn));
    const saved = (await deps.store.mailsOf(studio.id)).rows;
    assert.deepEqual([sim, ok, bad].map((m) => saved.find((s) => s.id === m.id)?.status), ['simulado', 'enviado', 'error']);
    assert.match(saved.find((s) => s.id === bad.id)?.error ?? '', /Brevo 500: caído/);
    assert.equal((await deps.store.accessLogFor(studio.id, client.id)).filter((e) => e.action === 'enviar_correo').length, 3);
  });

  it('un Mailer que lanza no rompe a quien envía: queda como error', async () => {
    const broken: Mailer = { live: true, provider: 'roto', send: async () => { throw new Error('explota'); } };
    const mail = await deliver({ ...deps, mailer: broken }, { studioId: studio.id, clientId: client.id, kind: 'copia', to: client.email, subject: 's', html: 'h' });
    assert.equal(mail.status, 'error');
    assert.equal(mail.error, 'explota');
  });

  it('admite correos sin cliente (invitación) y guarda el HTML indicado en lugar del enviado', async () => {
    const mail = await deliver({ ...deps, mailer: new SimulatedMailer() }, {
      studioId: studio.id, clientId: null, kind: 'invitacion', to: 'nuevo@estudio.example', subject: 'Invitación',
      html: '<a href="https://firma.example/entrar?token=secreto">Entrar</a>', storedHtml: '<p>[enlace de un solo uso]</p>',
    });
    const saved = await deps.store.mailById(studio.id, mail.id);
    assert.equal(saved?.clientId, null);
    assert.equal(saved?.kind, 'invitacion');
    assert.doesNotMatch(saved?.html ?? '', /secreto/);
  });
});

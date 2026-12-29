// AF-12 · De la firma al buzón: el correo sale por un servidor SMTP de verdad y su enlace abre la copia.
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { readConfig } from '../../src/config.js';
import { mailerFor } from '../../src/domain/mailer.js';
import type { OutgoingMail } from '../../src/domain/mailer.js';
import { reviewBody, TestMailer, validBody } from '../helpers.js';
import { startApp } from '../server.js';
import { mailServer } from '../smtp.js';

it('quien firma recibe su copia en el buzón, y el enlace la abre', async () => {
  const server = await mailServer();
  const real = mailerFor(readConfig({ SMTP_HOST: '127.0.0.1', SMTP_PORT: String(server.port), SMTP_USER: 'avisos@estudio.example', SMTP_PASSWORD: 'clave-ficticia' }));
  class Both extends TestMailer {
    override async send(msg: OutgoingMail) { await super.send(msg); return real.send(msg); }
  }
  const app = await startApp({ mailer: new Both() });
  try {
    await app.login('dueño');
    const { id } = await app.sign(validBody({ email: 'ona@persona.cat' }));
    const consent = await app.deps.store.consentById(id);
    assert.ok(consent);
    assert.equal((await app.post(`/panel/consentimientos/${id}/comprobar`, await reviewBody(app.deps, consent))).status, 303);
    await app.idle();
    const [msg] = server.received;
    assert.deepEqual(msg?.to, ['ona@persona.cat']);
    // Deshace el «quoted-printable» con el que viaja, como hace el programa de correo.
    const text = (msg?.raw ?? '').replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
    const link = /https?:\/\/[^/\s"]+(\/copia\/[\w-]+)/.exec(text)?.[1];
    assert.ok(link, 'el correo lleva el enlace');
    const page = await (await app.open(link)).get();
    assert.equal(page.status, 200);
    assert.match(await page.text(), /\.pdf/);
    assert.equal((await app.deps.store.mailsOf(app.studio.id)).rows[0]?.status, 'enviado');
  } finally {
    await app.close();
    await server.close();
  }
});

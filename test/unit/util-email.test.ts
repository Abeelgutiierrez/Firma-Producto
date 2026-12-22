import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { birthIn } from '../../scripts/seed.js';
import { SimulatedMailer, birthdayEmail, runBirthdayJob, sendBirthday } from '../../src/domain/email.js';
import { qrSvg } from '../../src/domain/qr.js';
import type { Client } from '../../src/domain/types.js';
import { ageOn, daysToBirthday, esc, fmtDate } from '../../src/domain/util.js';
import { testDeps, testStudio } from '../helpers.js';

describe('utilidades', () => {
  it('escapa el HTML', () => {
    assert.equal(esc('<a href="x">\'&'), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;');
    assert.equal(esc(null), '');
  });

  it('calcula la edad y los días al próximo cumpleaños', () => {
    const ref = new Date(2026, 11, 22);
    assert.equal(ageOn('2010-12-22', ref), 16);
    assert.equal(ageOn('2010-12-23', ref), 15);
    assert.equal(ageOn('no-es-fecha', ref), null);
    assert.equal(daysToBirthday('1990-12-22', ref), 0);
    assert.equal(daysToBirthday('1990-12-24', ref), 2);
    assert.equal(daysToBirthday('1990-12-21', ref), 364);
    assert.equal(fmtDate('2026-01-05'), '05/01/2026');
  });

  it('genera un QR en SVG', () => {
    const svg = qrSvg('https://firma.example/s/estudio');
    assert.match(svg, /^<svg[^>]+viewBox="0 0 \d+ \d+"/);
    assert.ok(svg.includes('h1v1h-1z'));
  });
});

describe('felicitación de cumpleaños', () => {
  const client = (over: Partial<Client> = {}): Client => ({
    id: 'cl_1', studioId: 'st_x', firstName: 'Ana', lastName: 'Prueba', dni: '12345678Z', birthDate: birthIn(0, 30),
    email: 'ana@persona.example', phone: '600000000', address: '', marketing: true, marketingAt: '2026-01-01T00:00:00Z', marketingSource: 'formulario',
    createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', ...over,
  });

  it('rellena las variables y escapa el contenido', () => {
    const studio = testStudio({ name: 'Estudio <b>' });
    const mail = birthdayEmail(studio, { firstName: 'Ana' }, 'https://firma.example/baja/x', new Date(2026, 0, 1));
    assert.ok(mail.subject.includes('Ana'));
    assert.ok(mail.html.includes('Estudio &lt;b&gt;'));
    assert.match(mail.code, /^CUMPLE-ANA-[0-9A-F]{4}$/);
  });

  it('no se envía sin permiso de promociones (RGPD) ni sin correo', async () => {
    const deps = { ...(await testDeps()), mailer: new SimulatedMailer(), baseUrl: 'https://firma.example' };
    const studio = testStudio();
    assert.ok('error' in (await sendBirthday(deps, studio, client({ marketing: false }))));
    assert.ok('error' in (await sendBirthday(deps, studio, client({ email: '' }))));
    assert.equal((await deps.store.mailsOf(studio.id)).length, 0);
  });

  it('la revisión automática felicita una sola vez al año', async () => {
    const deps = { ...(await testDeps()), mailer: new SimulatedMailer(), baseUrl: 'https://firma.example' };
    const studio = testStudio({ id: 'st_x' });
    await deps.store.saveStudio(studio);
    await deps.store.saveClient(client());
    await deps.store.saveClient(client({ id: 'cl_2', dni: '00000001R', marketing: false }));
    assert.deepEqual(await runBirthdayJob(deps), { sent: 1, errors: 0 });
    assert.deepEqual(await runBirthdayJob(deps), { sent: 0, errors: 0 });
    const mails = await deps.store.mailsOf(studio.id);
    assert.equal(mails.length, 1);
    assert.equal(mails[0]?.status, 'simulado');
  });
});

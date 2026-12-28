import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { birthdayEmail, runBirthdayJob, sendBirthday, SimulatedMailer } from '../../src/domain/email.js';
import { qrSvg } from '../../src/domain/qr.js';
import type { Client } from '../../src/domain/types.js';
import { ageOn, daysToBirthday, esc, fmtDate, fmtDateTime, fmtInstant, fmtLongDate, parseDay, str, todayIso } from '../../src/domain/util.js';
import { birthIn, TEST_PROFILE, TEST_URL, testDeps, testStudio } from '../helpers.js';

describe('utilidades', () => {
  it('escapa el HTML', () => {
    assert.equal(esc('<a href="x">\'&'), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;');
    assert.equal(esc(null), '');
  });

  it('limpia lo que llega de un formulario', () => {
    assert.equal(str('  a\u0000b\r\nc  '), 'a b\nc');
    assert.equal(str({ a: 1 }), '');
    assert.equal(str('x'.repeat(10), 4), 'xxxx');
    assert.equal(str('ab😀', 3), 'ab\uFFFD', 'nunca deja media letra');
    assert.equal(str('a\u0301'), 'á');
  });

  it('calcula la edad y los días al próximo cumpleaños', () => {
    const ref = new Date('2026-12-22T12:00:00Z');
    assert.equal(ageOn('2010-12-22', ref), 16);
    assert.equal(ageOn('2010-12-23', ref), 15);
    assert.equal(ageOn('no-es-fecha', ref), null);
    assert.equal(daysToBirthday('1990-12-22', ref), 0);
    assert.equal(daysToBirthday('1990-12-24', ref), 2);
    assert.equal(daysToBirthday('1990-12-21', ref), 364);
    assert.equal(fmtDate('2026-01-05'), '05/01/2026');
  });

  it('el día y la hora son los de España aunque el servidor esté en UTC (AF-42)', () => {
    // 23:30 UTC del 30 de junio: en España ya es 1 de julio (UTC+2). En invierno, UTC+1.
    assert.equal(todayIso(new Date('2026-06-30T23:30:00Z')), '2026-07-01');
    assert.equal(todayIso(new Date('2026-12-31T22:59:59Z')), '2026-12-31');
    assert.equal(fmtDateTime('2026-06-30T23:30:00Z'), '01/07/2026 01:30');
    assert.equal(fmtDate('2026-12-31T23:30:00Z'), '01/01/2027');
    assert.equal(fmtInstant('2026-06-30T23:30:05Z'), '01/07/2026 01:30:05 (UTC+02:00)');
    assert.equal(fmtInstant('2026-12-28T16:51:03.900Z'), '28/12/2026 17:51:03 (UTC+01:00)');
    assert.equal(ageOn('2010-07-01', new Date('2026-06-30T23:30:00Z')), 16, 'cumple 16 en España aunque en UTC sea la víspera');
    assert.equal(ageOn('2010-07-01', new Date('2026-06-30T21:30:00Z')), 15);
  });

  it('las fechas que no existen no son válidas', () => {
    assert.equal(parseDay('2026-02-31'), null);
    assert.equal(ageOn('2026-13-01'), null);
    assert.equal(fmtDate('2026-02-31'), '');
    assert.equal(daysToBirthday('1996-02-29', new Date('2027-02-28T12:00:00Z')), 1, 'sin 29 de febrero, el 1 de marzo');
  });

  it('escribe la fecha larga en castellano y en catalán', () => {
    assert.equal(fmtLongDate('2026-12-28'), '28 de diciembre de 2026');
    assert.equal(fmtLongDate('2026-12-28', 'ca'), '28 de desembre de 2026');
    assert.equal(fmtLongDate('2026-04-01', 'ca'), "1 d'abril de 2026");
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
    email: 'ana@persona.example', phone: '600000000', address: '', lang: 'es', marketing: true, marketingAt: '2026-01-01T00:00:00Z', marketingSource: 'formulario',
    verifiedAt: '2026-01-01T00:00:00Z', blockedAt: null, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', ...over,
  });
  const look = (studio = testStudio()) => ({ profile: TEST_PROFILE, studio, baseUrl: TEST_URL });
  const NEW_YEAR = new Date('2026-01-01T12:00:00Z');

  it('rellena las variables y escapa el contenido', () => {
    const mail = birthdayEmail(look(testStudio({ name: 'Estudio <b>' })), { firstName: 'Ana', lang: 'es' }, 'https://firma.example/baja/x', NEW_YEAR);
    assert.equal(mail.subject, 'Feliz cumpleaños, Ana: tienes un 10 % de regalo');
    assert.ok(mail.html.includes('Estudio &lt;b&gt;') && !mail.html.includes('Estudio <b>'));
    assert.match(mail.code, /^CUMPLE-ANA-[0-9A-F]{4}$/);
    assert.equal(mail.validUntil, '2027-01-01');
  });

  it('todos sus colores son los del negocio', () => {
    const { html } = birthdayEmail(look(testStudio({ color: '#aa3300' })), { firstName: 'Ana', lang: 'es' }, 'https://firma.example/baja/x', NEW_YEAR);
    const { ink, soft, paper } = TEST_PROFILE.brand.theme.colors;
    assert.deepEqual([...new Set(html.match(/#[0-9a-f]{6}\b/gi))].sort(), ['#aa3300', ink, soft, paper].sort());
  });

  it('lleva el logo del estudio sin deformarlo o, si no tiene, su nombre', () => {
    const html = (logo: string | null): string => birthdayEmail(look(testStudio({ logo })), { firstName: 'Ana', lang: 'es' }, 'https://firma.example/baja/x', NEW_YEAR).html;
    assert.match(html('data:image/png;base64,AA'), /<img src="[^"]+\/s\/estudio-prueba\/logo" alt="Estudio de Prueba"[^>]+width:auto;height:auto;max-width:220px;max-height:44px/);
    assert.match(html(null), /<span[^>]+>Estudio de Prueba<\/span>/);
  });

  it('va en el idioma del cliente y, si el estudio no lo ha traducido, entero en castellano', () => {
    const ca = birthdayEmail(look(), { firstName: 'Ona', lang: 'ca' }, 'https://firma.example/baja/x', NEW_YEAR);
    assert.match(ca.subject, /^Per molts anys, Ona/);
    assert.ok(ca.html.includes('lang="ca"') && ca.html.includes('1 de gener de 2027'));
    const birthday = { ...testStudio().birthday };
    delete birthday.translations;
    const es = birthdayEmail(look(testStudio({ birthday })), { firstName: 'Ona', lang: 'ca' }, 'https://firma.example/baja/x', NEW_YEAR);
    assert.match(es.subject, /^Feliz cumpleaños, Ona/);
    assert.ok(es.html.includes('lang="es"') && es.html.includes('1 de enero de 2027'));
  });

  it('no se envía sin permiso de promociones (RGPD), sin correo ni a una ficha bloqueada', async () => {
    const deps = { ...(await testDeps()), mailer: new SimulatedMailer() };
    const studio = testStudio();
    for (const over of [{ marketing: false }, { email: '' }, { blockedAt: '2026-01-02T00:00:00Z' }]) assert.ok('error' in (await sendBirthday(deps, studio, client(over))));
    assert.equal((await deps.store.mailsOf(studio.id)).total, 0);
  });

  it('la revisión automática felicita una sola vez al año', async () => {
    const deps = { ...(await testDeps()), mailer: new SimulatedMailer() };
    const studio = testStudio({ id: 'st_x' });
    await deps.store.saveStudio(studio);
    await deps.store.saveClient(client());
    await deps.store.saveClient(client({ id: 'cl_2', dni: '00000001R', marketing: false }));
    assert.deepEqual(await runBirthdayJob(deps), { sent: 1, errors: 0 });
    assert.deepEqual(await runBirthdayJob(deps), { sent: 0, errors: 0 });
    const mails = await deps.store.mailsOf(studio.id);
    assert.equal(mails.total, 1);
    assert.equal(mails.rows[0]?.status, 'simulado');
  });
});

// AF-14 · Baja de las promociones con un clic: enlace firmado sin datos personales, cabeceras List-Unsubscribe
// y ningún correo comercial más tras la baja, ni automático ni manual. Solo datos ficticios.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { KeyRing } from '../../src/crypto/keys.js';
import { runBirthdayJob, sendBirthday } from '../../src/domain/email.js';
import type { CommercialDeps } from '../../src/domain/email.js';
import type { Client, StudioUser } from '../../src/domain/types.js';
import { unsubscribeToken, verifyUnsubscribeToken } from '../../src/domain/unsubscribe.js';
import { accept, birthIn, clientOf, fakeDni, review, sign, TEST_KEYS, TEST_URL } from '../helpers.js';
import { startApp } from '../server.js';
import type { TestApp } from '../server.js';

let app: TestApp;
let employee: StudioUser;
let commercial: CommercialDeps;

before(async () => {
  app = await startApp();
  employee = await app.user('empleado');
  commercial = { ...app.deps, mailer: app.mailer };
});
after(() => app.close());

let n = 0;
/** Cliente ficticio, ya comprobado, que acepta promociones y cumple años hoy. */
async function newClient(): Promise<Client> {
  n++;
  const { consent } = await sign(app.deps, app.studio, { document: fakeDni(n), firstName: `Cliente${n}`, email: `cliente${n}@persona.example`, birthDate: birthIn(0, 30), ...accept({ marketing: true }) });
  await review(app.deps, consent);
  return clientOf(app.deps, consent);
}
const fresh = async (c: Client): Promise<Client> => (await app.deps.store.clientById(app.studio.id, c.id)) as Client;
const path = (c: Client): string => `/baja/${unsubscribeToken(TEST_KEYS, c)}`;
const accessActions = async (target: string): Promise<string[]> =>
  (await app.deps.db.query<{ action: string }>('SELECT action FROM access_log WHERE target = $1 ORDER BY id', [target])).map((r) => r.action);

describe('enlace de baja de las promociones (AF-14)', () => {
  it('el token va firmado, no lleva datos personales y sobrevive a una rotación de claves', async () => {
    const client = await newClient();
    const token = unsubscribeToken(TEST_KEYS, client);
    assert.deepEqual(verifyUnsubscribeToken(TEST_KEYS, token), { studioId: app.studio.id, clientId: client.id });
    for (const personal of [client.email, client.firstName, client.dni, client.lastName]) assert.ok(!token.includes(personal));
    const forged = token.replace(/.$/, (ch) => (ch === 'A' ? 'B' : 'A'));
    assert.equal(verifyUnsubscribeToken(TEST_KEYS, forged), null);
    assert.equal(verifyUnsubscribeToken(TEST_KEYS, token.replace(client.id, 'cl_000000000000')), null);
    assert.equal(verifyUnsubscribeToken(KeyRing.parse(KeyRing.generate('test')), token), null, 'otra clave con el mismo id no vale');
    const rotated = KeyRing.parse(`${KeyRing.generate('nueva')},test:${TEST_KEYS.current.key.toString('base64')}`);
    assert.ok(verifyUnsubscribeToken(rotated, token), 'los enlaces viejos siguen valiendo con la clave antigua en DATA_KEYS');
  });

  it('la felicitación lleva el enlace y las cabeceras List-Unsubscribe', async () => {
    const client = await newClient();
    assert.ok('msg' in await sendBirthday(commercial, app.studio, client, { manual: true }));
    const url = TEST_URL + app.mailer.link('baja');
    assert.equal(app.mailer.last.headers?.['List-Unsubscribe'], `<${url}>`);
    assert.equal(app.mailer.last.headers?.['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  });

  it('abrir el enlace no da de baja; el botón sí, con fecha, origen y registro', async () => {
    const client = await newClient();
    const page = await app.text(path(client));
    assert.ok(page.includes(app.studio.name) && page.includes('Darme de baja'));
    assert.ok(page.includes(app.studio.color), 'con la marca del estudio');
    assert.equal((await fresh(client)).marketing, true, 'un antivirus que abra el enlace no da de baja');

    const done = await app.form(path(client));
    assert.equal(done.status, 200);
    assert.match(await done.text(), /Ya no recibirás más promociones/);
    const after = await fresh(client);
    assert.equal(after.marketing, false);
    assert.equal(after.marketingSource, 'enlace');
    assert.ok(after.marketingAt && Date.now() - Date.parse(after.marketingAt) < 60000);
    assert.deepEqual(await accessActions(client.id), ['baja_comercial']);

    // Repetir no cambia la fecha ni duplica el registro.
    await app.form(path(client));
    assert.equal((await fresh(client)).marketingAt, after.marketingAt);
    assert.deepEqual(await accessActions(client.id), ['baja_comercial']);
    assert.ok((await app.text(path(client))).includes('Ya no recibirás más promociones'));
  });

  it('el botón de baja del programa de correo (POST de un clic desde fuera) funciona sin CSRF', async () => {
    const client = await newClient();
    const res = await app.form(path(client), { 'List-Unsubscribe': 'One-Click' }, { Origin: 'https://mail.proveedor.example', 'Sec-Fetch-Site': 'cross-site' });
    assert.equal(res.status, 200);
    const after = await fresh(client);
    assert.equal(after.marketing, false);
    assert.equal(after.marketingSource, 'cabecera');
  });

  it('un token falso o manipulado no da de baja a nadie', async () => {
    const client = await newClient();
    const token = unsubscribeToken(TEST_KEYS, client);
    for (const bad of [`${token}x`, token.slice(0, -2) + 'zz', 'test.st_x.cl_x.' + 'A'.repeat(43), 'basura']) {
      assert.equal((await app.form(`/baja/${bad}`, { 'List-Unsubscribe': 'One-Click' })).status, 404, bad);
    }
    assert.equal((await fresh(client)).marketing, true);
  });

  it('tras la baja no sale ningún correo comercial más, ni automático ni manual', async () => {
    const client = await newClient();
    await app.form(path(client), { 'List-Unsubscribe': 'One-Click' });
    const before = app.mailer.sent.length;
    await runBirthdayJob(commercial);
    assert.ok(!app.mailer.sent.slice(before).some((m) => m.to === client.email), 'la revisión automática no le escribe');

    await app.login('dueño');
    const res = await app.post(`/panel/clientes/${client.id}/cumpleanos`);
    assert.equal(res.status, 422);
    assert.match(await res.text(), /no ha aceptado recibir promociones/);
    assert.ok(!app.mailer.sent.slice(before).some((m) => m.to === client.email), 'el envío manual tampoco');
    assert.deepEqual(await app.deps.store.mailsOfClient(app.studio.id, client.id), []);
    app.as('');
  });

  it('una baja vale aunque después se compruebe un consentimiento firmado antes', async () => {
    const client = await newClient();
    const { consent } = await sign(app.deps, app.studio, { document: client.dni, birthDate: client.birthDate, ...accept({ marketing: true }) });
    await app.form(path(client));
    await review(app.deps, consent);
    assert.equal((await fresh(client)).marketing, false, 'manda la última decisión');
    // Si más tarde vuelve a marcar la casilla, sí.
    const again = await sign(app.deps, app.studio, { document: client.dni, birthDate: client.birthDate, ...accept({ marketing: true }) });
    await review(app.deps, again.consent);
    assert.equal((await fresh(client)).marketing, true);
  });

  it('la ficha muestra la baja y cuándo; el panel puede registrar una baja pedida en persona o por correo', async () => {
    const viaLink = await newClient();
    await app.form(path(viaLink));
    await app.login('empleado');
    assert.match(await app.text(`/panel/clientes/${viaLink.id}`), /No las quiere desde el \d\d\/\d\d\/\d{4}, con el enlace de baja de un correo/);

    const viaPanel = await newClient();
    assert.ok((await app.text(`/panel/clientes/${viaPanel.id}`)).includes('Dar de baja de las promociones'));
    const res = await app.post(`/panel/clientes/${viaPanel.id}/baja-promociones`);
    assert.equal(res.headers.get('location'), `/panel/clientes/${viaPanel.id}?msg=promo_baja`);
    const after = await fresh(viaPanel);
    assert.equal(after.marketing, false);
    assert.equal(after.marketingSource, 'panel');
    const rows = await app.deps.db.query<{ user_id: string | null }>("SELECT user_id FROM access_log WHERE target = $1 AND action = 'baja_comercial'", [viaPanel.id]);
    assert.deepEqual(rows.map((r) => r.user_id), [employee.id]);
  });
});

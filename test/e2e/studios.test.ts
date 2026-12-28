// AF-32 · Alta y baja de estudios por ANAX: invitación del dueño, activación con el contrato de encargado,
// baja, exportación para devolver los datos y borrado. Solo datos ficticios.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { runBirthdayJob } from '../../src/domain/email.js';
import type { MailDeps } from '../../src/domain/mailer.js';
import { activateStudio, closeStudio, createStudio, deleteStudio, exportStudio, INVITE_DAYS } from '../../src/domain/studios.js';
import type { NewStudioInput } from '../../src/domain/studios.js';
import type { Studio } from '../../src/domain/types.js';
import { DbSessions } from '../../src/http/sessions.js';
import { review, sign, testUser, validBody, work, yesTo } from '../helpers.js';
import { cookieOf, startApp } from '../server.js';
import type { TestApp } from '../server.js';

let app: TestApp;
let mailDeps: MailDeps;
let studio: Studio;
const OWNER = 'duena@tinta.example';
const PASSWORD = 'ficticia-larga-123';
const input = (over: Partial<NewStudioInput> = {}): NewStudioInput => ({
  name: 'Tinta Ficticia', slug: 'tinta-ficticia', ownerName: 'Dueña Ficticia', ownerEmail: OWNER,
  color: '#336699', services: ['tatuaje', 'piercing'], artists: ['Artista Uno'], city: '00000 Ciudad',
  legalName: 'Titular Ficticio, S.L.', cif: 'B99999990', authorization: 'PROVA-1', phone: '900000001', email: 'hola@tinta.example', ...over,
});

before(async () => {
  // El estudio que crea startApp() hace de vecino: nada de lo que se haga con el nuevo puede tocarlo.
  app = await startApp();
  await app.user('dueño');
  mailDeps = { ...app.deps, mailer: app.mailer };
});
after(() => app.close());

describe('alta y baja de estudios (AF-32)', () => {
  it('valida el alta y no crea nada si hay errores', async () => {
    const cases: Array<[Partial<NewStudioInput>, string]> = [
      [{ slug: 'Con Espacios' }, 'slug'], [{ slug: app.studio.slug }, 'slug'], [{ ownerEmail: 'no-es-correo' }, 'ownerEmail'],
      [{ ownerEmail: testUser(app.studio).email }, 'ownerEmail'], [{ color: 'rojo' }, 'color'], [{ services: ['peluqueria'] }, 'services'],
      [{ name: '' }, 'name'], [{ email: 'mal' }, 'email'],
    ];
    for (const [over, field] of cases) {
      const r = await createStudio(mailDeps, input(over));
      assert.ok('errors' in r && r.errors[field], `${field}: ${JSON.stringify(over)}`);
    }
    assert.equal((await app.deps.store.listStudios()).length, 1);
    assert.equal(app.mailer.sent.length, 0);
  });

  it('el alta crea el estudio pendiente y su dueño, que pone su contraseña con la invitación', async () => {
    const r = await createStudio(mailDeps, input());
    assert.ok('studio' in r);
    studio = r.studio;
    assert.equal(studio.status, 'pendiente');
    assert.equal(studio.dpa, null);
    assert.equal(r.owner.role, 'dueño');

    assert.equal(app.mailer.last.to, OWNER);
    assert.ok(app.mailer.last.html.includes(`${INVITE_DAYS} días`));
    const link = app.mailer.link('restablecer');
    const stored = (await app.deps.store.mailsOf(studio.id, {})).rows.find((m) => m.kind === 'invitacion');
    assert.ok(stored && !stored.html.includes(link), 'en la bandeja, sin el enlace');

    await app.text(link);
    assert.equal((await app.form(link, { password: PASSWORD, repeat: PASSWORD })).status, 303);
    const ok = await app.form('/panel/login', { email: OWNER, password: PASSWORD });
    assert.equal(ok.status, 303);
    app.as(cookieOf(ok));
    assert.ok((await app.text('/panel')).includes('El formulario todavía no recibe firmas'));
    app.as('');
    // La invitación vale varios días, no una hora como la recuperación.
    const [reset] = await app.deps.db.query<{ created_at: Date | string; expires_at: Date | string }>('SELECT created_at, expires_at FROM password_resets WHERE studio_id = $1', [studio.id]);
    assert.ok(reset);
    assert.equal(Math.round((new Date(reset.expires_at).getTime() - new Date(reset.created_at).getTime()) / 86400000), INVITE_DAYS);
  });

  it('sin contrato de encargado no recibe consentimientos ni felicita', async () => {
    const page = await app.req(`/s/${studio.slug}`);
    assert.equal(page.status, 404);
    assert.match(await page.text(), /todavía no está abierto/);
    assert.equal((await app.send(studio.slug, validBody())).status, 404);
    const before = app.mailer.sent.length;
    await runBirthdayJob({ ...mailDeps, keys: app.deps.keys });
    assert.equal(app.mailer.sent.length, before);
  });

  it('se activa al registrar el contrato, con su versión, quién y cuándo', async () => {
    await assert.rejects(activateStudio(app.deps.store, studio, { version: '', acceptedBy: 'Dueña Ficticia' }), /versión/);
    await assert.rejects(activateStudio(app.deps.store, studio, { version: 'v1', acceptedBy: '' }), /quién/);
    await activateStudio(app.deps.store, studio, { version: 'DPA-2027-01', acceptedBy: 'Dueña Ficticia', acceptedAt: new Date('2027-01-10T12:00:00Z') });
    const saved = await app.deps.store.studioBySlug(studio.slug);
    assert.ok(saved);
    assert.equal(saved.status, 'activo');
    assert.deepEqual(saved.dpa, { version: 'DPA-2027-01', acceptedBy: 'Dueña Ficticia', acceptedAt: '2027-01-10T12:00:00.000Z' });
    await app.text(`/s/${studio.slug}`);
    studio = saved;
  });

  it('la baja cierra el formulario y deja al equipo sin acceso; la exportación devuelve los datos', async () => {
    const signed = await sign(app.deps, studio, yesTo({ medicacion: 'Nota de salud ficticia' }));
    await work(app.deps, studio, await review(app.deps, signed.consent));
    const cookie = cookieOf(await app.form('/panel/login', { email: OWNER, password: PASSWORD }));

    const sessions = new DbSessions(app.deps.db, { secure: false });
    studio = await closeStudio(app.deps.store, studio, (userId) => sessions.endAllFor(userId));
    assert.equal(studio.status, 'baja');
    assert.ok(studio.closedAt);
    assert.equal((await app.req(`/s/${studio.slug}`)).status, 404);
    assert.equal((await app.req('/panel', { headers: { Cookie: cookie } })).status, 303, 'su sesión ya no vale');
    assert.equal((await app.form('/panel/login', { email: OWNER, password: PASSWORD })).status, 401);
    await assert.rejects(activateStudio(app.deps.store, studio, { version: 'v1', acceptedBy: 'X' }), /baja/);

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'export-estudio-'));
    try {
      const { id } = signed.consent;
      await app.deps.store.logAccess({ studioId: studio.id, userId: null, action: 'descarga_cliente', target: id, ip: '192.0.2.9' });
      const r = await exportStudio(app.deps, studio, dir);
      assert.deepEqual(r.problems, []);
      assert.match(fs.readFileSync(path.join(dir, 'accesos.csv'), 'utf8'), new RegExp(`descarga_cliente;${id};192\\.0\\.2\\.9`));
      assert.equal(r.clients, 1);
      assert.equal(r.consents, 1);
      const clients = fs.readFileSync(path.join(dir, 'clientes.csv'), 'utf8');
      assert.ok(clients.includes('Prueba Ficticia') && clients.includes('ana@persona.example'));
      assert.ok(fs.readFileSync(path.join(dir, 'consentimientos.csv'), 'utf8').includes(id));
      const files = fs.readdirSync(path.join(dir, 'consentimientos', id));
      assert.equal(files.length, r.files);
      for (const name of [`${id}.pdf`, `${id}-justificante-1.pdf`, 'datos-firmados.json', 'historial.json', 'sesiones.json', 'verificacion.txt']) assert.ok(files.includes(name), `${name}: ${files.join()}`);
      const read = (name: string): Buffer => fs.readFileSync(path.join(dir, 'consentimientos', id, name));
      assert.equal(read(`${id}.pdf`).subarray(0, 5).toString(), '%PDF-', 'PDF descifrado');
      assert.ok(read('datos-firmados.json').toString('utf8').includes('Nota de salud ficticia'));
      const lost = Object.create(app.deps.pdfs, { get: { value: () => Promise.resolve(null) } }) as typeof app.deps.pdfs;
      assert.deepEqual((await exportStudio({ store: app.deps.store, pdfs: lost }, studio, path.join(dir, 'otra'))).problems, [id], 'avisa si falta un documento');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('el borrado exige la baja y confirmar la dirección; borra todo el estudio y nada más', async () => {
    const { db, store } = app.deps;
    await assert.rejects(deleteStudio(store, app.studio, app.studio.slug), /baja/);
    await assert.rejects(deleteStudio(store, studio, 'otra-cosa'), /confirmar/);
    const count = async (table: string, id: string): Promise<number> =>
      Number((await db.query<{ n: number | string }>(`SELECT count(*) AS n FROM ${table} WHERE studio_id = $1`, [id]))[0]?.n);
    // El vecino, con de todo.
    await work(app.deps, app.studio, await review(app.deps, (await sign(app.deps, app.studio)).consent));
    await store.logAccess({ studioId: app.studio.id, userId: null, action: 'ver_cliente', target: 'cl_ficticio', ip: null });
    const tables = ['clients', 'consents', 'consent_records', 'consent_events', 'work_sessions', 'consent_pdfs', 'copy_links', 'mails', 'studio_users', 'access_log', 'password_resets'];
    const neighbour = await Promise.all(tables.map((t) => count(t, app.studio.id)));
    assert.ok((await count('consent_records', studio.id)) === 1 && (await count('work_sessions', studio.id)) === 1);

    await deleteStudio(store, studio, studio.slug);
    assert.equal(await store.studioBySlug(studio.slug), null);
    for (const t of tables) assert.equal(await count(t, studio.id), 0, t);
    assert.deepEqual(await Promise.all(tables.map((t) => count(t, app.studio.id))), neighbour);
    assert.ok(await store.studioBySlug(app.studio.slug));
    // Fuera de esa transacción, el registro y lo firmado siguen sin poder borrarse.
    await assert.rejects(db.query('DELETE FROM access_log'), /solo admite añadir/);
    await assert.rejects(db.query('DELETE FROM consent_records'), /solo se pueden añadir filas/);
  });

  it('la portada pública no lista estudios fuera de la demo', async () => {
    const page = await app.text('/');
    assert.ok(!page.includes(app.studio.name));
    assert.ok(!page.includes(`/s/${app.studio.slug}`));
  });
});

// AF-32 · Alta y baja de estudios por ANAX: invitación del dueño, activación con el contrato de encargado,
// baja, exportación para devolver los datos y borrado. Solo datos ficticios.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../../src/app.js';
import { readConfig } from '../../src/config.js';
import { createConsent } from '../../src/domain/consents.js';
import { runBirthdayJob } from '../../src/domain/email.js';
import type { Mailer, OutgoingMail } from '../../src/domain/mailer.js';
import { activateStudio, closeStudio, createStudio, deleteStudio, exportStudio, INVITE_DAYS } from '../../src/domain/studios.js';
import type { Studio } from '../../src/domain/types.js';
import { RateLimiter } from '../../src/http/rate-limit.js';
import { DbSessions } from '../../src/http/sessions.js';
import { testDeps, testStudio, testUser, validBody } from '../helpers.js';

class CapturingMailer implements Mailer {
  readonly live = false;
  readonly provider = 'prueba';
  sent: OutgoingMail[] = [];
  async send(msg: OutgoingMail): Promise<{ status: 'simulado' }> {
    this.sent.push(msg);
    return { status: 'simulado' };
  }
}

const BASE_URL = 'https://firma.example';
const deps = await testDeps();
const mailer = new CapturingMailer();
const mailDeps = { store: deps.store, mailer, baseUrl: BASE_URL };
const sessions = new DbSessions(deps.db, { secure: false });
const other = testStudio({ id: 'st_otro', slug: 'otro-estudio', name: 'Otro Estudio Ficticio' });
let server: http.Server;
let base = '';

const req = (p: string, init: RequestInit = {}): Promise<Response> => fetch(base + p, { redirect: 'manual', ...init });
const form = (body: string, headers: Record<string, string> = {}): RequestInit => ({
  method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Origin: base, ...headers }, body,
});
const login = async (email: string, password: string): Promise<Response> => req('/panel/login', form(new URLSearchParams({ email, password }).toString()));
const input = (over: Record<string, unknown> = {}) => ({
  name: 'Tinta Ficticia', slug: 'tinta-ficticia', ownerName: 'Dueña Ficticia', ownerEmail: 'duena@tinta.example',
  color: '#336699', services: ['tatuaje', 'piercing'], artists: ['Artista Ficticio'], city: '00000 Ciudad',
  phone: '900000001', email: 'hola@tinta.example', ...over,
});
let studio: Studio;

before(async () => {
  await deps.store.saveStudio(other);
  await deps.store.saveUser(testUser(other));
  const config = { ...readConfig({}), publicUrl: BASE_URL, publicDir: path.resolve('public') };
  const handler = createApp({ config, ...deps, mailer, sessions, limiter: new RateLimiter(deps.db), log: () => {} });
  server = http.createServer((rq, rs) => { void handler(rq, rs); });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => new Promise<void>((resolve) => server.close(() => resolve())));

describe('alta y baja de estudios (AF-32)', () => {
  it('valida el alta y no crea nada si hay errores', async () => {
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ slug: 'Con Espacios' }, 'slug'], [{ slug: other.slug }, 'slug'], [{ ownerEmail: 'no-es-correo' }, 'ownerEmail'],
      [{ ownerEmail: testUser(other).email }, 'ownerEmail'], [{ color: 'rojo' }, 'color'], [{ services: ['peluqueria'] }, 'services'],
      [{ name: '' }, 'name'],
    ];
    for (const [over, field] of cases) {
      const r = await createStudio(mailDeps, input(over));
      assert.ok('errors' in r && r.errors[field], `${field}: ${JSON.stringify(over)}`);
    }
    assert.equal((await deps.store.listStudios()).length, 1);
    assert.equal(mailer.sent.length, 0);
  });

  it('el alta crea el estudio pendiente y su dueño, que pone su contraseña con la invitación', async () => {
    const r = await createStudio(mailDeps, input());
    assert.ok('studio' in r);
    studio = r.studio;
    assert.equal(studio.status, 'pendiente');
    assert.equal(studio.dpa, null);
    assert.equal(r.owner.role, 'dueño');

    const mail = mailer.sent.at(-1);
    assert.equal(mail?.to, 'duena@tinta.example');
    const link = /href="(https:\/\/firma\.example\/panel\/restablecer\/[\w-]+)"/.exec(mail?.html ?? '')?.[1];
    assert.ok(link, 'la invitación lleva el enlace');
    assert.ok(mail?.html.includes(`${INVITE_DAYS} días`));
    const stored = (await deps.store.mailsOf(studio.id)).find((m) => m.kind === 'invitacion');
    assert.ok(stored && !stored.html.includes(new URL(link).pathname), 'en la bandeja, sin el enlace');

    const p = new URL(link).pathname;
    assert.equal((await req(p)).status, 200);
    const done = await req(p, form(new URLSearchParams({ password: 'ficticia-larga-123', repeat: 'ficticia-larga-123' }).toString()));
    assert.equal(done.status, 303);
    const ok = await login('duena@tinta.example', 'ficticia-larga-123');
    assert.equal(ok.status, 303);
    const cookie = (ok.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
    const panel = await (await req('/panel', { headers: { Cookie: cookie } })).text();
    assert.ok(panel.includes('Estudio pendiente de activar'));
    // La invitación vale varios días, no una hora como la recuperación.
    const resets = await deps.db.query<{ created_at: Date | string; expires_at: Date | string }>('SELECT created_at, expires_at FROM password_resets WHERE studio_id = $1', [studio.id]);
    assert.equal(Math.round((new Date(resets[0]!.expires_at).getTime() - new Date(resets[0]!.created_at).getTime()) / 86400000), INVITE_DAYS);
  });

  it('sin contrato de encargado no recibe consentimientos ni felicita', async () => {
    assert.equal((await req(`/s/${studio.slug}`)).status, 404);
    const api = await req(`/api/s/${studio.slug}/consents`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(validBody()) });
    assert.equal(api.status, 404);
    const before = mailer.sent.length;
    await runBirthdayJob({ ...mailDeps, keys: deps.keys });
    assert.equal(mailer.sent.length, before);
  });

  it('se activa al registrar el contrato, con su versión, quién y cuándo', async () => {
    await assert.rejects(activateStudio(deps.store, studio, { version: '', acceptedBy: 'Dueña Ficticia' }), /versión/);
    await assert.rejects(activateStudio(deps.store, studio, { version: 'v1', acceptedBy: '' }), /quién/);
    await activateStudio(deps.store, studio, { version: 'DPA-2027-01', acceptedBy: 'Dueña Ficticia', acceptedAt: new Date('2027-01-10T12:00:00Z') });
    const saved = await deps.store.studioBySlug(studio.slug);
    assert.equal(saved?.status, 'activo');
    assert.deepEqual(saved?.dpa, { version: 'DPA-2027-01', acceptedBy: 'Dueña Ficticia', acceptedAt: '2027-01-10T12:00:00.000Z' });
    assert.equal((await req(`/s/${studio.slug}`)).status, 200);
    studio = saved as Studio;
  });

  it('la baja cierra el formulario y deja al equipo sin acceso; la exportación devuelve los datos', async () => {
    const signed = await createConsent(deps, studio, validBody({ healthNotes: 'Nota de salud ficticia' }));
    assert.ok('consent' in signed);
    const ok = await login('duena@tinta.example', 'ficticia-larga-123');
    const cookie = (ok.headers.get('set-cookie') ?? '').split(';')[0] ?? '';

    studio = await closeStudio(deps.store, studio, (userId) => sessions.endAllFor(userId));
    assert.equal(studio.status, 'baja');
    assert.ok(studio.closedAt);
    assert.equal((await req(`/s/${studio.slug}`)).status, 404);
    assert.equal((await req('/panel', { headers: { Cookie: cookie } })).status, 303, 'su sesión ya no vale');
    assert.notEqual((await login('duena@tinta.example', 'ficticia-larga-123')).status, 303);
    await assert.rejects(activateStudio(deps.store, studio, { version: 'v1', acceptedBy: 'X' }), /baja/);

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'export-estudio-'));
    try {
      const r = await exportStudio(deps.store, deps.pdfs, studio, dir);
      assert.deepEqual(r, { clients: 1, consents: 1, pdfs: 1 });
      const clients = fs.readFileSync(path.join(dir, 'clientes.csv'), 'utf8');
      assert.ok(clients.includes('Prueba Ficticia') && clients.includes('ana@persona.example'));
      assert.ok(fs.readFileSync(path.join(dir, 'consentimientos.csv'), 'utf8').includes(signed.consent.id));
      const [pdf] = fs.readdirSync(path.join(dir, 'pdf'));
      assert.ok(pdf && fs.readFileSync(path.join(dir, 'pdf', pdf)).subarray(0, 5).toString() === '%PDF-', 'PDF descifrado');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('el borrado exige la baja y confirmar la dirección; borra todo el estudio y nada más', async () => {
    await assert.rejects(deleteStudio(deps.store, other, other.slug), /baja/);
    await assert.rejects(deleteStudio(deps.store, studio, 'otra-cosa'), /confirmar/);
    const count = async (table: string, id: string): Promise<number> =>
      Number((await deps.db.query<{ n: number | string }>(`SELECT count(*) AS n FROM ${table} WHERE studio_id = $1`, [id]))[0]?.n);
    assert.ok((await count('access_log', studio.id)) > 0 || (await count('mails', studio.id)) > 0);
    await deps.store.logAccess({ studioId: other.id, userId: null, action: 'ver_cliente', target: 'cl_ficticio', ip: null });
    const otherLog = await count('access_log', other.id);
    await deleteStudio(deps.store, studio, studio.slug);
    assert.equal(await deps.store.studioBySlug(studio.slug), null);
    for (const t of ['clients', 'consents', 'consent_pdfs', 'consent_health', 'mails', 'studio_users', 'access_log', 'password_resets']) {
      assert.equal(await count(t, studio.id), 0, t);
    }
    assert.ok(await deps.store.studioBySlug(other.slug));
    assert.equal(await count('access_log', other.id), otherLog);
    assert.ok(otherLog > 0);
    // Fuera de esa transacción, el registro sigue sin poder borrarse.
    await assert.rejects(deps.db.query('DELETE FROM access_log'), /solo admite añadir/);
  });

  it('la portada pública no lista estudios fuera de la demo', async () => {
    const page = await (await req('/')).text();
    assert.ok(!page.includes(other.name));
    assert.ok(!page.includes(`/s/${other.slug}`));
  });
});

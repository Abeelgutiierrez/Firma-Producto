// AF-16 · Copia al cliente: al firmar recibe un enlace personal que caduca a los 30 días, nunca el PDF adjunto.
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../../src/app.js';
import { readConfig } from '../../src/config.js';
import { createConsent } from '../../src/domain/consents.js';
import { COPY_LINK_DAYS, hashCopyToken, sendCopy } from '../../src/domain/copy.js';
import { BrevoMailer } from '../../src/domain/mailer.js';
import type { Mailer, OutgoingMail } from '../../src/domain/mailer.js';
import type { Mail } from '../../src/domain/types.js';
import { RateLimiter } from '../../src/http/rate-limit.js';
import { DbSessions } from '../../src/http/sessions.js';
import { csrfBody, TEST_PASSWORD, testDeps, testStudio, testUser, validBody } from '../helpers.js';

/** Mailer simulado que guarda lo que se habría enviado (con el enlace real). */
class CapturingMailer implements Mailer {
  readonly live = false;
  readonly provider = 'prueba';
  sent: OutgoingMail[] = [];
  async send(msg: OutgoingMail): Promise<{ status: 'simulado' }> {
    this.sent.push(msg);
    return { status: 'simulado' };
  }
}

const deps = await testDeps();
const studio = testStudio({ phone: '900000000', email: 'hola@estudio.example' });
const employee = testUser(studio, 'empleado');
const mailer = new CapturingMailer();
const pending: Array<Promise<unknown>> = [];
let server: http.Server;
let base = '';

const linkOf = (msg: OutgoingMail | undefined): string => {
  const m = /href="(https?:\/\/[^"]+\/copia\/[\w-]+)"/.exec(msg?.html ?? '');
  assert.ok(m?.[1], 'el correo lleva el enlace');
  return new URL(m[1]).pathname;
};
const req = (p: string, init: RequestInit = {}): Promise<Response> => fetch(base + p, { redirect: 'manual', ...init });
async function sign(body: Record<string, unknown>): Promise<string> {
  const res = await req(`/api/s/${studio.slug}/consents`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal(res.status, 201);
  await Promise.all(pending.splice(0));
  return /gracias\/(\w+)/.exec(((await res.json()) as { redirect: string }).redirect)?.[1] ?? '';
}
async function login(): Promise<string> {
  const res = await req('/panel/login', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ email: employee.email, password: TEST_PASSWORD }).toString() });
  return (res.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
}

before(async () => {
  await deps.store.saveStudio(studio);
  await deps.store.saveUser(employee);
  const config = { ...readConfig({}), publicUrl: 'https://firma.example', publicDir: path.resolve('public') };
  const handler = createApp({
    config, ...deps, mailer, sessions: new DbSessions(deps.db, { secure: false }), limiter: new RateLimiter(deps.db),
    log: () => {}, background: (task) => { pending.push(task); },
  });
  server = http.createServer((rq, rs) => { void handler(rq, rs); });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => new Promise<void>((resolve) => server.close(() => resolve())));

describe('copia al cliente (AF-16)', () => {
  it('al firmar con correo le llega un enlace (no un adjunto) que da su PDF', async () => {
    const id = await sign(validBody({ dni: '44444444A', email: 'ana.copia@persona.example', health: { ...validBody().health as object, diabetes: true }, healthNotes: 'Nota de salud ficticia' }));
    const msg = mailer.sent.at(-1);
    assert.equal(msg?.to, 'ana.copia@persona.example');
    assert.equal(msg?.replyTo, 'hola@estudio.example');
    const link = linkOf(msg);
    assert.match(link, /^\/copia\/[\w-]{43}$/);
    // La URL no lleva el id del consentimiento ni datos personales; el correo no lleva salud ni el PDF.
    assert.ok(!link.includes(id) && !link.includes('44444444A') && !/ana/i.test(link));
    assert.doesNotMatch(msg?.html ?? '', /diabetes|Nota de salud|%PDF/i);
    assert.match(msg?.html ?? '', new RegExp(studio.name));
    // Página y PDF
    const page = await req(link);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Descargar mi copia/);
    const pdf = await req(`${link}/pdf`);
    assert.equal(pdf.status, 200);
    assert.equal(pdf.headers.get('content-type'), 'application/pdf');
    assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString(), '%PDF-');
    // Queda registrado: el correo ligado al consentimiento, sin el enlace, y la descarga.
    const [mail] = await deps.store.mailsOfConsent(studio.id, id);
    assert.equal(mail?.kind, 'copia');
    assert.equal(mail?.status, 'simulado');
    assert.ok(!mail?.html.includes(link));
    assert.ok((await deps.store.accessLogFor(studio.id, id)).some((e) => e.action === 'descarga_cliente' && e.userId === null));
  });

  it('el enlace caduca a los 30 días y entonces explica cómo pedir la copia al estudio', async () => {
    const r = await createConsent(deps, studio, validBody({ dni: '55555555K' }));
    assert.ok('consent' in r);
    const sent = await sendCopy({ ...deps, mailer, baseUrl: 'https://firma.example' }, studio, r.consent, r.client, { now: new Date(Date.now() - (COPY_LINK_DAYS * 86400000 + 1000)) });
    assert.ok('mail' in sent);
    const link = linkOf(mailer.sent.at(-1));
    for (const p of [link, `${link}/pdf`]) {
      const res = await req(p);
      assert.equal(res.status, 410, p);
      const text = await res.text();
      assert.match(text, /caducado/);
      assert.match(text, /900000000/);
      assert.doesNotMatch(text, /%PDF/);
    }
  });

  it('un enlace inventado o mal formado no da nada', async () => {
    assert.equal((await req(`/copia/${'A'.repeat(43)}`)).status, 404);
    assert.equal((await req('/copia/corto/pdf')).status, 404);
  });

  it('un estudio puede reenviarla con un enlace nuevo, y el anterior deja de servir', async () => {
    const id = await sign(validBody({ dni: '66666666Q', email: 'reenvio@persona.example' }));
    const first = linkOf(mailer.sent.at(-1));
    const cookie = await login();
    const res = await req(`/panel/consentimientos/${id}/copia`, { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/x-www-form-urlencoded' }, body: csrfBody(cookie) });
    assert.equal(res.status, 303);
    assert.match(res.headers.get('location') ?? '', /msg=copia_ok/);
    const second = linkOf(mailer.sent.at(-1));
    assert.notEqual(first, second);
    assert.equal((await req(first)).status, 410);
    assert.equal((await req(second)).status, 200);
    const mails = await deps.store.mailsOfConsent(studio.id, id);
    assert.deepEqual(mails.map((m) => m.manual), [true, false]);
    const detail = await req(`/panel/consentimientos/${id}`, { headers: { Cookie: cookie } });
    const html = await detail.text();
    assert.match(html, /Copia al cliente/);
    assert.match(html, /reenvio@persona\.example/);
    // El reenvío sin token CSRF no vale.
    const forged = await req(`/panel/consentimientos/${id}/copia`, { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/x-www-form-urlencoded' }, body: '' });
    assert.equal(forged.status, 403);
  });

  it('sin correo no se envía nada y el panel lo explica', async () => {
    const before = mailer.sent.length;
    const id = await sign(validBody({ dni: '77777777B', email: '' }));
    assert.equal(mailer.sent.length, before);
    assert.deepEqual(await deps.store.mailsOfConsent(studio.id, id), []);
    const cookie = await login();
    const res = await req(`/panel/consentimientos/${id}/copia`, { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/x-www-form-urlencoded' }, body: csrfBody(cookie) });
    assert.equal(res.status, 200);
    assert.match(await res.text(), /no dio correo/);
  });

  it('si el proveedor falla, la firma se guarda igual y el error queda a la vista', async () => {
    const failing = new BrevoMailer('clave-ficticia', { email: 'a@b.example', name: 'A' }, (async () => new Response('caído', { status: 503 })) as typeof fetch);
    const r = await createConsent(deps, studio, validBody({ dni: '12345678Z', email: 'fallo@persona.example' }));
    assert.ok('consent' in r);
    const sent = await sendCopy({ ...deps, mailer: failing, baseUrl: 'https://firma.example' }, studio, r.consent, r.client);
    assert.ok('mail' in sent);
    assert.equal((sent.mail as Mail).status, 'error');
    assert.ok(await deps.store.consentById(r.consent.id));
    const thrower: Mailer = { live: true, provider: 'roto', send: async () => { throw new Error('sin red'); } };
    assert.ok('mail' in await sendCopy({ ...deps, mailer: thrower, baseUrl: 'https://firma.example' }, studio, r.consent, r.client));
    const [last] = await deps.store.mailsOfConsent(studio.id, r.consent.id);
    assert.equal(last?.error, 'sin red');
  });

  it('el token se guarda solo como hash', async () => {
    const link = linkOf(mailer.sent.at(-1));
    const token = link.split('/').pop() ?? '';
    const rows = await deps.db.query<{ token_hash: string }>('SELECT token_hash FROM copy_links');
    assert.ok(rows.some((r) => r.token_hash === hashCopyToken(token)));
    assert.ok(rows.every((r) => !r.token_hash.includes(token)));
  });
});

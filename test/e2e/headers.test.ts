// AF-21 · Cabeceras de seguridad: CSP sin scripts en línea, HSTS en producción y las de siempre.
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../../src/app.js';
import { readConfig } from '../../src/config.js';
import { createConsent } from '../../src/domain/consents.js';
import { SimulatedMailer } from '../../src/domain/email.js';
import type { Consent } from '../../src/domain/types.js';
import { RateLimiter } from '../../src/http/rate-limit.js';
import { DbSessions } from '../../src/http/sessions.js';
import { TEST_PASSWORD, testDeps, testStudio, testUser, validBody } from '../helpers.js';

const deps = await testDeps();
const studio = testStudio();
const owner = testUser(studio, 'dueño');
let consent: Consent;
const servers: http.Server[] = [];

async function start(env: Record<string, string>): Promise<string> {
  const config = { ...readConfig(env), publicDir: path.resolve('public') };
  const handler = createApp({ config, ...deps, mailer: new SimulatedMailer(), sessions: new DbSessions(deps.db, { secure: false }), limiter: new RateLimiter(deps.db), log: () => {} });
  const server = http.createServer((rq, rs) => { void handler(rq, rs); });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  servers.push(server);
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

let dev = '';
let prod = '';
let cookie = '';

before(async () => {
  await deps.store.saveStudio(studio);
  await deps.store.saveUser(owner);
  const r = await createConsent(deps, studio, validBody());
  assert.ok('consent' in r);
  consent = r.consent;
  dev = await start({});
  prod = await start({ NODE_ENV: 'production' });
  const res = await fetch(`${dev}/panel/login`, {
    method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ email: owner.email, password: TEST_PASSWORD }).toString(),
  });
  cookie = (res.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
});

after(async () => {
  for (const s of servers) await new Promise<void>((resolve) => s.close(() => resolve()));
});

const PAGES = (): string[] => [
  '/', `/s/${studio.slug}`, '/panel/login', '/panel', '/panel/consentimientos', `/panel/consentimientos/${consent.id}`,
  '/panel/clientes', `/panel/clientes/${consent.clientId}`, '/panel/qr', '/panel/cumpleanos', '/panel/correos',
  '/panel/ajustes', '/panel/usuarios',
];

describe('cabeceras de seguridad (AF-21)', () => {
  it('todas las páginas llevan una CSP sin unsafe-inline para scripts y las cabeceras de siempre', async () => {
    for (const p of PAGES()) {
      const res = await fetch(dev + p, { headers: { Cookie: cookie } });
      assert.equal(res.status, 200, p);
      const csp = res.headers.get('content-security-policy') ?? '';
      assert.match(csp, /script-src 'self'(;|$)/, p);
      assert.doesNotMatch(csp, /script-src[^;]*unsafe/, p);
      assert.match(csp, /style-src 'self'(;|$)/, p);
      assert.match(csp, /frame-ancestors 'self'/, p);
      assert.match(csp, /object-src 'none'/, p);
      assert.equal(res.headers.get('x-content-type-options'), 'nosniff', p);
      assert.equal(res.headers.get('referrer-policy'), 'same-origin', p);
      assert.equal(res.headers.get('x-frame-options'), 'SAMEORIGIN', p);
    }
  });

  it('ninguna página tiene scripts en línea, manejadores on…= ni bloques <style>', async () => {
    for (const p of PAGES()) {
      const page = await (await fetch(dev + p, { headers: { Cookie: cookie } })).text();
      for (const tag of page.match(/<script\b[^>]*>/g) ?? []) {
        assert.ok(/\bsrc="\/static\/[\w.-]+\.js"/.test(tag) || /type="application\/json"/.test(tag), `${p}: ${tag}`);
      }
      assert.doesNotMatch(page, /\son[a-z]+\s*=/i, p);
      assert.doesNotMatch(page, /<style\b/i, p);
    }
  });

  it('HSTS solo en producción', async () => {
    assert.equal((await fetch(`${dev}/`)).headers.get('strict-transport-security'), null);
    const hsts = (await fetch(`${prod}/`)).headers.get('strict-transport-security') ?? '';
    assert.match(hsts, /max-age=(\d+)/);
    assert.ok(Number(/max-age=(\d+)/.exec(hsts)?.[1]) >= 180 * 86400);
    assert.equal((await fetch(`${prod}/health`)).headers.get('strict-transport-security'), hsts);
  });

  it('el PDF y los estáticos se sirven sin CSP (el visor de PDF no la necesita)', async () => {
    const pdf = await fetch(`${dev}/c/${consent.id}/pdf?t=${consent.publicToken}`);
    assert.equal(pdf.headers.get('content-type'), 'application/pdf');
    assert.equal(pdf.headers.get('content-security-policy'), null);
    assert.equal(pdf.headers.get('x-content-type-options'), 'nosniff');
    const js = await fetch(`${dev}/static/panel.js`);
    assert.equal(js.status, 200);
  });
});

// Prueba de extremo a extremo con el servidor HTTP real:
// formulario → firma → panel → PDF → anexo → verificar integridad.
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../../src/app.js';
import { readConfig } from '../../src/config.js';
import { SimulatedMailer } from '../../src/domain/email.js';
import { sha256 } from '../../src/domain/util.js';
import { RateLimiter } from '../../src/http/rate-limit.js';
import { DbSessions } from '../../src/http/sessions.js';
import { csrfBody, testDeps, minorBody, TEST_PASSWORD, testStudio, testUser, validBody } from '../helpers.js';

const deps = await testDeps();
const studio = testStudio();
const owner = testUser(studio, 'dueño');
let server: http.Server;
let base = '';
let cookie = '';

async function req(p: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (cookie) headers.set('Cookie', cookie);
  const body = cookie && init.method === 'POST' && p.startsWith('/panel/') && !p.endsWith('/login') ? csrfBody(cookie, typeof init.body === 'string' ? init.body : '') : init.body;
  if (body !== init.body) headers.set('Content-Type', 'application/x-www-form-urlencoded');
  return fetch(base + p, { redirect: 'manual', ...init, headers, body });
}

const form = (data: Record<string, string | string[]>): RequestInit => {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(data)) for (const x of [v].flat()) params.append(k, x);
  return { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: params.toString() };
};

before(async () => {
  await deps.store.saveStudio(studio);
  await deps.store.saveUser(owner);
  const config = { ...readConfig({}), publicUrl: 'https://firma.example', publicDir: path.resolve('public') };
  const handler = createApp({ config, ...deps, mailer: new SimulatedMailer(), sessions: new DbSessions(deps.db, { secure: false }), limiter: new RateLimiter(deps.db), log: () => {} });
  server = http.createServer((rq, rs) => { void handler(rq, rs); });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => new Promise<void>((resolve) => server.close(() => resolve())));

describe('flujo completo', () => {
  let consentId = '';
  let thanksUrl = '';

  it('sirve el formulario público con sus scripts y cabeceras de seguridad', async () => {
    const res = await req(`/s/${studio.slug}`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    const body = await res.text();
    assert.ok(body.includes('Paso 1 de 5') && body.includes('Paso 5 de 5'));
    assert.ok(body.includes('<script type="application/json" id="consent-config">'));
    assert.equal((await req('/static/form.js')).status, 200);
    assert.equal((await req('/static/../package.json')).status, 404);
  });

  it('rechaza un formulario incompleto con los errores por campo', async () => {
    const res = await req(`/api/s/${studio.slug}/consents`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ firstName: 'Ana' }) });
    assert.equal(res.status, 422);
    const data = await res.json() as { errors: Record<string, string> };
    assert.ok(data.errors.dni && data.errors.signature);
  });

  it('registra el consentimiento firmado y enseña la página de gracias', async () => {
    const res = await req(`/api/s/${studio.slug}/consents`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': 'Prueba e2e' }, body: JSON.stringify(validBody()) });
    assert.equal(res.status, 201);
    const data = await res.json() as { ok: boolean; redirect: string };
    thanksUrl = data.redirect;
    consentId = /gracias\/(\w+)/.exec(thanksUrl)?.[1] ?? '';
    const thanks = await req(thanksUrl);
    assert.equal(thanks.status, 200);
    assert.ok((await thanks.text()).includes('¡Listo, Ana!'));
    assert.equal((await req(thanksUrl.replace(/t=\w+/, 't=malo'))).status, 404);
  });

  it('la persona descarga su copia con el token, y sin él no', async () => {
    const consent = await deps.store.consentById(consentId);
    assert.ok(consent);
    const res = await req(`/c/${consentId}/pdf?t=${consent.publicToken}`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'application/pdf');
    assert.equal((await req(`/c/${consentId}/pdf?t=otro`)).status, 404);
  });

  it('el panel pide sesión y rechaza una contraseña incorrecta', async () => {
    const res = await req('/panel');
    assert.equal(res.status, 303);
    assert.equal(res.headers.get('location'), '/panel/login');
    const bad = await req('/panel/login', form({ email: owner.email, password: 'contraseña-mala' }));
    assert.equal(bad.status, 401);
    assert.match(await bad.text(), /Correo o contraseña incorrectos/);
    assert.equal((await req('/panel/login', form({ email: 'nadie@estudio.example', password: TEST_PASSWORD }))).status, 401);
  });

  it('entra en el panel y ve el consentimiento en la lista y en la búsqueda', async () => {
    const res = await req('/panel/login', form({ email: owner.email.toUpperCase(), password: TEST_PASSWORD }));
    assert.equal(res.status, 303);
    cookie = (res.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
    assert.match(cookie, /^sid=[\w-]+/);
    const dash = await (await req('/panel')).text();
    assert.ok(dash.includes('Hola, Estudio de Prueba'));
    const list = await (await req('/panel/consentimientos?q=prueba ficticia')).text();
    assert.ok(list.includes(`/panel/consentimientos/${consentId}`));
    const none = await (await req('/panel/consentimientos?q=nadie')).text();
    assert.ok(!none.includes(`/panel/consentimientos/${consentId}`));
  });

  it('abre el PDF desde el panel y coincide con la huella registrada', async () => {
    const res = await req(`/panel/consentimientos/${consentId}/pdf?download=1`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-disposition') ?? '', /^attachment; filename="consentimiento-ana-prueba-ficticia-/);
    const bytes = Buffer.from(await res.arrayBuffer());
    const consent = await deps.store.consentById(consentId);
    assert.equal(sha256(bytes), consent?.pdfHash);
  });

  it('guarda el anexo de tintas, regenera el PDF y la verificación sigue dando íntegro', async () => {
    const before = await deps.store.consentById(consentId);
    const res = await req(`/panel/consentimientos/${consentId}/anexo`, form({ 'brand[]': ['Marca A', ''], 'color[]': ['Negro', ''], 'lot[]': ['L1', ''], 'expiry[]': ['2027-02-01', ''], 'aemps[]': ['1-TAT', ''], applicator: '', needles: '3RL', notes: '' }));
    assert.equal(res.status, 303);
    const afterAnnex = await deps.store.consentById(consentId);
    assert.equal(afterAnnex?.annex?.inks.length, 1);
    assert.equal(afterAnnex?.pdfVersion, 2);
    assert.equal(afterAnnex?.evidence.signHash, before?.evidence.signHash);
    const detail = await (await req(`/panel/consentimientos/${consentId}?verificar=1`)).text();
    assert.ok(detail.includes('Íntegro.'));
  });

  it('detecta un PDF manipulado', async () => {
    const consent = await deps.store.consentById(consentId);
    assert.ok(consent);
    await deps.pdfs.put(consent.pdfFile, Buffer.from('%PDF-1.7 manipulado'), { studioId: consent.studioId, consentId: consent.id });
    const detail = await (await req(`/panel/consentimientos/${consentId}?verificar=1`)).text();
    assert.ok(detail.includes('Atención.'));
    // Un PDF que no coincide con su huella no se entrega (AF-10)
    assert.equal((await req(`/panel/consentimientos/${consentId}/pdf?download=1`)).status, 409);
    assert.equal((await req(`/c/${consentId}/pdf?t=${consent.publicToken}`)).status, 409);
  });

  it('el enlace del cliente caduca y entonces pide la copia al estudio', async () => {
    const { createConsent, PUBLIC_LINK_DAYS } = await import('../../src/domain/consents.js');
    const old = await createConsent(deps, studio, validBody({ dni: '22222222J' }), { now: new Date(Date.now() - (PUBLIC_LINK_DAYS + 1) * 86400000) });
    assert.ok('consent' in old);
    const res = await req(`/c/${old.consent.id}/pdf?t=${old.consent.publicToken}`);
    assert.equal(res.status, 410);
    assert.match(await res.text(), /caducado/);
    assert.equal((await req(`/s/${studio.slug}/gracias/${old.consent.id}?t=${old.consent.publicToken}`)).status, 410);
  });

  it('registra el consentimiento de un menor de 16 con su representante', async () => {
    const res = await req(`/api/s/${studio.slug}/consents`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(minorBody(15, { maturityCert: true })) });
    assert.equal(res.status, 201);
  });

  it('muestra el QR con la dirección pública, cumpleaños, correos y ajustes', async () => {
    const qr = await (await req('/panel/qr')).text();
    assert.ok(qr.includes(`https://firma.example/s/${studio.slug}`) && qr.includes('<svg'));
    for (const p of ['/panel/clientes', '/panel/cumpleanos', '/panel/correos', '/panel/ajustes', '/panel/cumpleanos/vista-previa', '/panel/usuarios']) {
      assert.equal((await req(p)).status, 200, p);
    }
    const saved = await req('/panel/ajustes', form({ name: 'Estudio Renombrado', color: '#ff0000', artists: 'Artista Uno\nArtista Dos', 'services[]': ['tatuaje'], logo: '' }));
    assert.equal(saved.status, 303);
    const s = await deps.store.studioById(studio.id);
    assert.equal(s?.name, 'Estudio Renombrado');
    assert.deepEqual(s?.services, ['tatuaje']);
    assert.deepEqual(s?.artists, ['Artista Uno', 'Artista Dos']);
  });

  it('no deja ver consentimientos de otro estudio', async () => {
    const other = testStudio({ id: 'st_otro', slug: 'otro-estudio' });
    await deps.store.saveStudio(other);
    const r = await (await import('../../src/domain/consents.js')).createConsent(deps, other, validBody({ dni: '11111111H' }));
    assert.ok('consent' in r);
    assert.equal((await req(`/panel/consentimientos/${r.consent.id}`)).status, 404);
    assert.equal((await req(`/panel/consentimientos/${r.consent.id}/pdf`)).status, 404);
  });

  it('cierra la sesión', async () => {
    const res = await req('/panel/logout', { method: 'POST' });
    assert.equal(res.status, 303);
    assert.equal((await req('/panel')).status, 303);
  });
});

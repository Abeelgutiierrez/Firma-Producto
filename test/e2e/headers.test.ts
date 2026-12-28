// AF-21 · Cabeceras de seguridad: CSP sin scripts en línea, HSTS en producción y las de siempre.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { Consent } from '../../src/domain/types.js';
import { unsubscribeToken } from '../../src/domain/unsubscribe.js';
import { accept, clientOf, fakeDni, review, sign, validBody, work } from '../helpers.js';
import { startApp } from '../server.js';
import type { TestApp } from '../server.js';

let app: TestApp;
let toReview: Consent;
let done: Consent;
let thanks = '';
let copy = '';

const OPERATOR = { name: 'Empresa Ficticia, S.L.', nif: 'B11111111', address: 'Calle Inventada, 2', email: 'legal@empresa.example' };

before(async () => {
  app = await startApp({ config: { operator: OPERATOR } });
  thanks = (await app.sign(validBody(accept({ marketing: true })))).thanks;
  toReview = (await sign(app.deps, app.studio, { document: fakeDni(11111111) })).consent;
  done = await work(app.deps, app.studio, await review(app.deps, (await sign(app.deps, app.studio, { document: fakeDni(22222222) })).consent), { more: 'si' });
  const { pass } = await app.open(`/copia/${thanks.split('/').pop()}`);
  const link = (await app.sign(validBody({ document: fakeDni(33333333) }))).thanks;
  copy = `/copia/${link.split('/').pop()}`;
  app.as(`${await app.login('dueño')}; ${pass}`);
});
after(() => app.close());

async function pages(): Promise<string[]> {
  const s = `/s/${app.studio.slug}`;
  const client = await clientOf(app.deps, done);
  const c = `/panel/consentimientos/${done.id}`;
  return [
    '/', '/privacidad', '/aviso-legal', s, `${s}?modo=mostrador`, `${s}?lang=ca`, `${s}/privacidad`, `${s}/aviso-legal`, `${s}/gracias?modo=mostrador`, thanks,
    `/copia/${thanks.split('/').pop()}`, copy, `/baja/${unsubscribeToken(app.deps.keys, client)}`, '/panel/login', '/panel/recuperar',
    '/panel', '/panel/consentimientos', c, `${c}?verificar=1`, `${c}/sesion`, `${c}/sesion?n=1`, `/panel/consentimientos/${toReview.id}/comprobar`,
    '/panel/clientes', '/panel/clientes?bloqueados=1', `/panel/clientes/${client.id}`, `/panel/clientes/${client.id}/editar`, `/panel/clientes/${client.id}/borrar`,
    '/panel/registro', '/panel/qr', '/panel/cumpleanos', '/panel/cumpleanos/vista-previa', '/panel/correos', '/panel/ajustes', '/panel/usuarios', '/panel/cuenta',
  ];
}

describe('cabeceras de seguridad (AF-21)', () => {
  it('todas las páginas llevan una CSP sin unsafe-inline para scripts y las cabeceras de siempre', async () => {
    for (const p of await pages()) {
      const res = await app.req(p);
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
      assert.equal(res.headers.get('cache-control'), 'no-store', p);
      await res.arrayBuffer();
    }
  });

  it('ninguna página tiene scripts en línea, manejadores on…= ni bloques <style>, y todas dicen su idioma', async () => {
    for (const p of await pages()) {
      const page = await app.text(p);
      for (const tag of page.match(/<script\b[^>]*>/g) ?? []) {
        assert.ok(/\bsrc="\/static\/[\w.-]+\.js"/.test(tag) || /type="application\/json"/.test(tag), `${p}: ${tag}`);
      }
      // Fuera del contenido de los correos, que se enseña en un marco aislado.
      const own = page.replace(/srcdoc="[^"]*"/g, '');
      assert.doesNotMatch(own, /<[^>]+\son[a-z]+\s*=/i, p);
      if (!p.endsWith('vista-previa')) assert.doesNotMatch(own, /<style\b/i, p);
      assert.match(own, /<html lang="(es|ca)"/, p);
    }
  });

  it('nada se pide a otra web: ni letras, ni imágenes, ni estilos', async () => {
    for (const p of await pages()) {
      if (p.endsWith('vista-previa')) continue;
      const page = await app.text(p);
      for (const [, url] of page.matchAll(/<(?:script|link|img|iframe)\b[^>]*\b(?:src|href)="([^"]+)"/g)) assert.match(url ?? '', /^(\/(?!\/)|data:image\/)/, `${p}: ${url}`);
    }
    assert.doesNotMatch(await app.text('/tema.css'), /https?:\/\//);
  });

  it('HSTS solo en producción', async () => {
    assert.equal((await app.req('/')).headers.get('strict-transport-security'), null);
    const prod = await startApp({ config: { production: true } });
    try {
      const hsts = (await prod.req('/')).headers.get('strict-transport-security') ?? '';
      assert.ok(Number(/max-age=(\d+)/.exec(hsts)?.[1]) >= 180 * 86400);
      assert.equal((await prod.req('/health')).headers.get('strict-transport-security'), hsts);
    } finally {
      await prod.close();
    }
  });
});

describe('documentos y contenido fijo (AF-21)', () => {
  it('el PDF se sirve sin CSP (el visor no la necesita), sin guardarse en la caché', async () => {
    const own = await startApp();
    try {
      const { id, thanks: link } = await own.sign(validBody());
      const pdf = await (await own.open(`/copia/${link.split('/').pop()}`)).get(`${id}.pdf`);
      assert.equal(pdf.headers.get('content-type'), 'application/pdf');
      assert.equal(pdf.headers.get('content-security-policy'), null);
      assert.equal(pdf.headers.get('x-content-type-options'), 'nosniff');
      assert.match(pdf.headers.get('cache-control') ?? '', /no-store/);
      assert.equal((await own.req('/static/panel.js')).status, 200);
    } finally {
      await own.close();
    }
  });
});

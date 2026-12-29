// AF-42 · Peticiones raras, HEAD y contenido fijo. Solo datos ficticios.
import assert from 'node:assert/strict';
import net from 'node:net';
import { after, before, describe, it } from 'node:test';
import { startApp } from '../server.js';
import type { TestApp } from '../server.js';

let app: TestApp;

before(async () => { app = await startApp(); });
after(() => app.close());

/** Petición escrita a mano: fetch normaliza las rutas y no deja probar las mal formadas. */
function raw(line: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = net.connect(app.port, '127.0.0.1', () => socket.write(`${line}\r\nHost: firma.example\r\nConnection: close\r\n\r\n`));
    let out = '';
    socket.setTimeout(5000, () => { socket.destroy(); reject(new Error(`Sin respuesta a «${line}»`)); });
    socket.on('data', (d) => { out += d.toString(); });
    socket.on('end', () => resolve(out));
    socket.on('error', reject);
  });
}

describe('peticiones mal formadas (AF-42)', () => {
  it('«//» y rutas parecidas siempre reciben respuesta', async () => {
    assert.match(await raw('GET // HTTP/1.1'), /^HTTP\/1\.1 200/);
    assert.match(await raw('GET ///panel HTTP/1.1'), /^HTTP\/1\.1 404/);
    assert.match(await raw('GET //otra-web.example/s/x HTTP/1.1'), /^HTTP\/1\.1 404/);
    assert.match(await raw('GET /s/%E0%A4%A HTTP/1.1'), /^HTTP\/1\.1 404/);
  });

  it('una dirección completa o que no empieza por «/» es un 400', async () => {
    assert.match(await raw('GET http://otra-web.example/ HTTP/1.1'), /^HTTP\/1\.1 400/);
    assert.match(await raw('OPTIONS * HTTP/1.1'), /^HTTP\/1\.1 400/);
  });
});

describe('HEAD (AF-42)', () => {
  it('responde como GET y sin cuerpo en las páginas públicas', async () => {
    const s = `/s/${app.studio.slug}`;
    for (const p of ['/health', '/', s, `${s}/privacidad`, '/tema.css', '/static/styles.css']) {
      const res = await app.req(p, { method: 'HEAD' });
      assert.equal(res.status, 200, p);
      assert.equal(await res.text(), '', p);
    }
  });

  it('no abre el panel ni las copias', async () => {
    assert.equal((await app.req('/panel', { method: 'HEAD' })).status, 303);
    assert.equal((await app.req(`/copia/${'a'.repeat(43)}`, { method: 'HEAD' })).status, 404);
  });
});

describe('contenido fijo (AF-42)', () => {
  it('lleva ETag y no se vuelve a descargar si no ha cambiado', async () => {
    const res = await app.req('/static/styles.css');
    const etag = res.headers.get('etag') ?? '';
    assert.match(etag, /^"[\w-]{22}"$/);
    await res.arrayBuffer();
    const again = await app.req('/static/styles.css', { headers: { 'If-None-Match': etag } });
    assert.equal(again.status, 304);
    assert.equal(again.headers.get('x-content-type-options'), 'nosniff');
  });

  it('no sale de la carpeta pública ni sirve carpetas', async () => {
    assert.match(await raw('GET /static/../package.json HTTP/1.1'), /^HTTP\/1\.1 404/);
    assert.match(await raw('GET /static/..%2fpackage.json HTTP/1.1'), /^HTTP\/1\.1 404/);
    assert.match(await raw('GET /marca/../perfil.ts HTTP/1.1'), /^HTTP\/1\.1 404/);
    assert.match(await raw('GET /marca/..%5cperfil.ts HTTP/1.1'), /^HTTP\/1\.1 404/);
    assert.equal((await app.req('/static/')).status, 404);
  });
});

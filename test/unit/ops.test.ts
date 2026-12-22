// AF-31 · Registro sin datos personales y avisos al equipo. Solo datos ficticios.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Mailer, OutgoingMail } from '../../src/domain/mailer.js';
import { AlertHub } from '../../src/ops/alerts.js';
import type { LogEntry } from '../../src/ops/log.js';
import { errorInfo, jsonLogger, safePath, scrub } from '../../src/ops/log.js';

class FakeMailer implements Mailer {
  readonly live = true;
  readonly provider = 'prueba';
  sent: OutgoingMail[] = [];
  constructor(private readonly fail = false) {}
  async send(msg: OutgoingMail): Promise<{ status: 'enviado' | 'error'; error?: string }> {
    this.sent.push(msg);
    return this.fail ? { status: 'error', error: 'rechazado' } : { status: 'enviado' };
  }
}

describe('registro sin datos personales (AF-31)', () => {
  it('depura correos, documentos, teléfonos y tokens', () => {
    const text = 'duplicate key (email)=(ana.prueba@persona.example) dni 12345678Z nie X1234567L tel 600 123 456 +34612345678 token ' + 'a'.repeat(43);
    const out = scrub(text);
    for (const leak of ['ana.prueba@persona.example', '12345678Z', 'X1234567L', '600 123 456', '612345678', 'a'.repeat(43)]) assert.ok(!out.includes(leak), leak);
    assert.ok(out.includes('[correo]') && out.includes('[documento]') && out.includes('[teléfono]') && out.includes('[token]'));
    assert.equal(scrub('consentimiento co_1a2b3c4d5e6f del estudio st_abc123'), 'consentimiento co_1a2b3c4d5e6f del estudio st_abc123', 'los identificadores internos se quedan');
  });

  it('quita los tokens de las rutas y nunca registra la consulta', () => {
    assert.equal(safePath('/copia/' + 'b'.repeat(43)), '/copia/:token');
    assert.equal(safePath('/panel/restablecer/' + 'c'.repeat(43)), '/panel/restablecer/:token');
    assert.equal(safePath('/baja/test.st_1234.cl_5678.' + 'd'.repeat(43)), '/baja/:token');
    assert.equal(safePath('/s/aguja-fina/gracias/co_123?t=secreto'), '/s/aguja-fina/gracias/co_123');
    assert.equal(safePath('/panel/clientes/cl_abc'), '/panel/clientes/cl_abc');
  });

  it('los errores llevan tipo, mensaje depurado y pila corta', () => {
    const info = errorInfo(new TypeError('falló con ana@persona.example'));
    assert.equal(info.error, 'TypeError');
    assert.equal(info.message, 'falló con [correo]');
    assert.ok(info.stack && info.stack.split(' | ').length <= 5);
  });

  it('escribe una línea JSON por evento, los errores aparte', () => {
    const out: string[] = [];
    const err: string[] = [];
    const log = jsonLogger((l) => out.push(l), (l) => err.push(l));
    log({ level: 'info', event: 'a', x: 1 });
    log({ level: 'error', event: 'b' });
    assert.equal(JSON.parse(out[0] ?? '{}').event, 'a');
    assert.ok(JSON.parse(out[0] ?? '{}').ts);
    assert.equal(JSON.parse(err[0] ?? '{}').event, 'b');
  });
});

describe('avisos (AF-31)', () => {
  const setup = (cfg: { email?: string; webhookUrl?: string }, mailer = new FakeMailer(), status = 200) => {
    const calls: Array<{ url: string; body: string }> = [];
    const logs: LogEntry[] = [];
    let now = 0;
    const fetchFn = (async (url: string, init: RequestInit) => { calls.push({ url, body: String(init.body) }); return new Response('', { status }); }) as unknown as typeof fetch;
    const hub = new AlertHub({ email: cfg.email ?? '', webhookUrl: cfg.webhookUrl ?? '', environment: 'pruebas' }, mailer, (e) => logs.push(e), { fetchFn, now: () => now });
    return { hub, calls, logs, mailer, tick: (min: number) => { now += min * 60000; } };
  };

  it('avisa por correo y por webhook, sin datos personales', async () => {
    const { hub, calls, mailer } = setup({ email: 'avisos@anax.example', webhookUrl: 'https://hooks.example/x' });
    await hub.alert('correo:copia', 'Fallan los envíos', 'Correo em_1 a cliente@persona.example rechazado');
    assert.equal(mailer.sent[0]?.to, 'avisos@anax.example');
    assert.match(mailer.sent[0]?.subject ?? '', /^\[ANAX Firma · pruebas\] Fallan los envíos/);
    assert.equal(calls[0]?.url, 'https://hooks.example/x');
    const body = JSON.parse(calls[0]?.body ?? '{}') as { text: string; content: string };
    assert.ok(body.text.includes('em_1') && body.text === body.content);
    for (const s of [mailer.sent[0]?.html ?? '', body.text]) assert.ok(!s.includes('cliente@persona.example'));
  });

  it('el mismo tipo de aviso, como mucho una vez por hora', async () => {
    const { hub, calls, tick } = setup({ webhookUrl: 'https://hooks.example/x' });
    await hub.alert('k', 'Uno', '');
    await hub.alert('k', 'Uno', '');
    await hub.alert('otro', 'Otro', '');
    tick(59);
    await hub.alert('k', 'Uno', '');
    assert.equal(calls.length, 2);
    tick(2);
    await hub.alert('k', 'Uno', '');
    assert.equal(calls.length, 3);
  });

  it('si el aviso no se puede enviar, queda en el registro y no lanza', async () => {
    const { hub, logs } = setup({ email: 'avisos@anax.example', webhookUrl: 'https://hooks.example/x' }, new FakeMailer(true), 500);
    await hub.alert('k', 'Uno', '');
    assert.equal(logs.filter((l) => l.event === 'aviso_no_enviado').length, 2);
  });

  it('sin destinatario no está configurado', () => {
    assert.equal(setup({}).hub.configured, false);
    assert.equal(setup({ email: 'a@b.example' }).hub.configured, true);
  });
});

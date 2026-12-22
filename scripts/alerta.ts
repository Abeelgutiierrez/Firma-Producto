// Avisos al equipo (AF-31). Guía: docs/operacion.md.
//   npm run alerta -- prueba                                   → aviso de prueba a ALERT_EMAIL / ALERT_WEBHOOK_URL
//   npm run alerta -- enviar --clave copia-seguridad --titulo "…" --detalle "…"
//                                                             → para scripts externos (p. ej. la copia de seguridad, AF-30)
// En la imagen Docker: node dist/scripts/alerta.js <orden> …
import path from 'node:path';
import { parseArgs } from 'node:util';
import { loadEnvFile, readConfig } from '../src/config.js';
import { mailerFor } from '../src/domain/mailer.js';
import { AlertHub } from '../src/ops/alerts.js';
import { jsonLogger } from '../src/ops/log.js';

async function main(): Promise<void> {
  const { positionals, values } = parseArgs({
    args: process.argv.slice(2), allowPositionals: true,
    options: { clave: { type: 'string' }, titulo: { type: 'string' }, detalle: { type: 'string' } },
  });
  loadEnvFile(path.resolve(process.cwd(), '.env'));
  const config = readConfig();
  let failed = false;
  const log = jsonLogger();
  const hub = new AlertHub({ email: config.alertEmail, webhookUrl: config.alertWebhookUrl, environment: config.environment }, mailerFor(config),
    (e) => { if (e.event === 'aviso_no_enviado') failed = true; log(e); }, { throttleMinutes: 0 });
  if (!hub.configured) {
    console.error('✖ No hay destinatario: define ALERT_EMAIL y/o ALERT_WEBHOOK_URL.');
    process.exit(1);
  }
  const [cmd] = positionals;
  if (cmd === 'prueba') {
    await hub.alert('prueba', 'Aviso de prueba', `Si lees esto, los avisos de ANAX Firma (${config.environment}) llegan bien. No hay que hacer nada.`);
  } else if (cmd === 'enviar') {
    if (!values.titulo) { console.error('✖ Falta --titulo.'); process.exit(1); }
    await hub.alert(values.clave ?? 'externo', values.titulo, values.detalle ?? '');
  } else {
    console.error('Uso: npm run alerta -- prueba   |   npm run alerta -- enviar --clave … --titulo "…" [--detalle "…"]');
    process.exit(1);
  }
  if (failed) process.exit(1);
  console.log(`✔ Aviso enviado${config.alertEmail ? ' por correo' : ''}${config.alertEmail && config.alertWebhookUrl ? ' y' : ''}${config.alertWebhookUrl ? ' al webhook' : ''}.`);
}

void main();

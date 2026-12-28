// ANAX Firma · arranque del servidor HTTP.
//   npm run dev     (desarrollo, recarga al guardar)
//   npm start       (tras npm run build)
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { baseUrl, lanAddresses, loadEnvFile, readConfig } from './config.js';
import { demoStudiosPresent } from './domain/demo.js';
import { runBirthdayJob } from './domain/email.js';
import { mailerFor } from './domain/mailer.js';
import { AlertHub } from './ops/alerts.js';
import { errorInfo, jsonLogger } from './ops/log.js';
import { RateLimiter } from './http/rate-limit.js';
import { DbSessions } from './http/sessions.js';
import { openStore } from './storage/open-store.js';
import { hasRetention, runRetentionJob } from './storage/retention.js';

async function main(): Promise<void> {
  loadEnvFile(path.resolve(process.cwd(), '.env'));
  const config = readConfig();
  const { db, store, pdfs, keys } = await openStore(config);
  const mailer = mailerFor(config);
  const log = jsonLogger();
  const alerts = new AlertHub({ email: config.alertEmail, webhookUrl: config.alertWebhookUrl, environment: config.environment }, mailer, log);
  if (config.production && !alerts.configured) {
    console.warn('  ⚠ Sin ALERT_EMAIL ni ALERT_WEBHOOK_URL: los avisos de errores solo quedarán en el registro.');
  }
  // Un fallo que nadie captura queda registrado y avisa, en vez de perderse.
  process.on('unhandledRejection', (err) => {
    log({ level: 'error', event: 'promesa_sin_capturar', ...errorInfo(err) });
    void alerts.alert('proceso:promesa', 'Error sin capturar en el servidor', `${errorInfo(err).error}: ${errorInfo(err).message}`);
  });
  if (config.production && !config.publicUrl) {
    console.warn('  ⚠ Falta PUBLIC_URL: el QR y los enlaces de copia del cliente usarían la IP local.');
  }
  if (config.production && !config.demo && !mailer.live) {
    console.warn('  ⚠ Correos en modo simulado: falta BREVO_API_KEY o MAIL_FROM. Ningún correo saldrá de verdad.');
  }

  let demoAccounts: string[] = [];
  if (config.demo) {
    // Los datos de la demo solo se cargan en memoria en modo demo: en producción ni se leen.
    const { seed, demoEmails } = await import('../scripts/seed.js');
    if (!(await store.listStudios()).length) {
      console.log('Base de datos vacía y DEMO_DATA=true: cargando los datos de demostración…');
      await seed(store, pdfs);
    }
    demoAccounts = await demoEmails(store);
  } else {
    const demo = await demoStudiosPresent(store);
    if (demo.length) throw new Error(`Hay estudios de la demo fuera del modo demo (${demo.join(', ')}): esta base no puede ser la de producción.`);
  }

  const sessions = new DbSessions(db, { secure: config.production });
  const limiter = new RateLimiter(db);
  // Limpieza de sesiones caducadas y de límites viejos al arrancar y cada hora.
  const purge = (): void => {
    Promise.all([sessions.purgeExpired(), limiter.purge()]).catch((err: unknown) => console.error('Limpieza periódica:', err));
  };
  purge();
  setInterval(purge, 3600000).unref();
  const commercial = { store, mailer, keys, baseUrl: baseUrl(config), alerts };
  const handler = createApp({ config, store, pdfs, keys, mailer, log, alerts, sessions, limiter, demoEmails: demoAccounts });
  const server = http.createServer((req, res) => { void handler(req, res); });

  server.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`\n✖ El puerto ${config.port} ya está en uso. Cierra la otra instancia o usa otro puerto (variable PORT).\n`);
      process.exit(1);
    }
    throw err;
  });

  server.listen(config.port, config.host, () => {
    console.log('\n  ANAX Firma');
    console.log('  ─────────────────────────────────────────────');
    console.log(`  En este ordenador:   http://localhost:${config.port}`);
    if (!config.publicUrl) for (const ip of lanAddresses()) console.log(`  Desde el móvil:      http://${ip}:${config.port}`);
    else console.log(`  Dirección pública:   ${config.publicUrl}`);
    console.log(`  Panel del estudio:   http://localhost:${config.port}/panel`);
    console.log('  ─────────────────────────────────────────────\n');
    birthdays();
  });

  // Revisión de cumpleaños al arrancar y cada 15 minutos (AF-15). Es segura con varias instancias y reinicios:
  // la base reserva cada felicitación (cliente + año) y los errores se reintentan a los 30 y 60 minutos.
  function birthdays(): void {
    runBirthdayJob(commercial)
      .then(({ sent, errors }) => {
        if (sent || errors) log({ level: errors ? 'warn' : 'info', event: 'revision_cumpleanos', sent, errors });
        // Cada envío fallido ya avisa desde deliver() («correo:cumpleaños»).
      })
      .catch((err: unknown) => {
        log({ level: 'error', event: 'revision_cumpleanos_fallida', ...errorInfo(err) });
        void alerts.alert('cumpleaños:fallida', 'Ha fallado la revisión de cumpleaños', `${errorInfo(err).error}: ${errorInfo(err).message}\nSe reintenta sola cada 15 minutos. Estado en la tabla job_runs.`);
      });
  }
  setInterval(birthdays, 15 * 60000).unref();

  // Borrado por plazo de conservación (AF-25): al arrancar y cada 6 horas. Sin RETENTION, solo lo técnico caducado.
  if (config.production && !config.demo && !hasRetention(config.retention)) {
    console.warn('  ⚠ Sin RETENTION: no se borra nada por plazo de conservación (ver docs/conservacion.md, AF-25).');
  }
  function retention(): void {
    runRetentionJob(db, config.retention, new Date())
      .then((deleted) => { if (deleted) log({ level: 'info', event: 'conservacion', deleted }); })
      .catch((err: unknown) => {
        log({ level: 'error', event: 'conservacion_fallida', ...errorInfo(err) });
        void alerts.alert('conservación:fallida', 'Ha fallado el borrado por plazo de conservación', `${errorInfo(err).error}: ${errorInfo(err).message}\nSe reintenta solo cada 6 horas. Estado en job_runs y purge_log.`);
      });
  }
  retention();
  setInterval(retention, 6 * 3600000).unref();

  const stop = (): void => { server.close(() => { void db.close().finally(() => process.exit(0)); }); };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err: unknown) => { console.error(err); process.exit(1); });
}

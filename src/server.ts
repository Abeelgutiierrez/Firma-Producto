// ANAX Firma · arranque del servidor HTTP.
//   npm run dev     (desarrollo, recarga al guardar)
//   npm start       (tras npm run build)
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { draftReason, hasOperator } from './catalogue/legal.js';
import { baseUrl, lanAddresses, loadEnvFile, readConfig } from './config.js';
import type { Config } from './config.js';
import { demoStudiosPresent } from './domain/demo.js';
import { runBirthdayJob } from './domain/email.js';
import { mailerFor } from './domain/mailer.js';
import { RateLimiter } from './http/rate-limit.js';
import { DbSessions } from './http/sessions.js';
import { AlertHub } from './ops/alerts.js';
import { backupsFor, runBackupJob } from './ops/backup.js';
import { errorInfo, jsonLogger } from './ops/log.js';
import { activeProfile } from './profile/active.js';
import { HttpTsa } from './stamp/rfc3161.js';
import { StampWorker } from './stamp/worker.js';
import { openStore } from './storage/open-store.js';
import { hasRetention, runRetentionJob } from './storage/retention.js';

/** Lo que falta por configurar en producción. No impide arrancar, pero se dice cada vez. */
export function configWarnings(config: Config, live: { mail: boolean; alerts: boolean; draft: string | null }): string[] {
  if (!config.production || config.demo) return [];
  const checks: Array<[missing: boolean, text: string]> = [
    [live.draft !== null, `${live.draft ?? ''} No los uses con clientes reales (ver negocio/LEEME.md, AF-23).`],
    [!config.publicUrl, 'Falta PUBLIC_URL: el QR y los enlaces de los correos usarían la IP local.'],
    [!live.mail, 'Correos en modo simulado: falta SMTP_HOST (o BREVO_API_KEY) o MAIL_FROM. Ningún correo saldrá de verdad (ver docs/correos.md, AF-12).'],
    [!live.alerts, 'Sin ALERT_EMAIL ni ALERT_WEBHOOK_URL: los avisos de errores solo quedarán en el registro.'],
    [!config.tsa.url, 'Sin TSA_URL: los consentimientos no llevan sello de tiempo (ver docs/sello-de-tiempo.md, AF-36).'],
    [!config.backup.keys, 'Sin BACKUP_KEYS: la app no hace copias de seguridad (ver docs/copias.md, AF-30).'],
    [Boolean(config.backup.keys) && !config.backup.s3, `Las copias de seguridad solo quedan en ${config.backup.dir}: esa carpeta tiene que guardarse también fuera de este servidor (ver docs/copias.md).`],
    [!hasRetention(config.retention), 'Sin RETENTION: no se borra nada por plazo de conservación (ver docs/conservacion.md, AF-25).'],
    [!hasOperator(config.operator), 'Faltan OPERATOR_NAME, OPERATOR_NIF u OPERATOR_EMAIL: los avisos legales no dicen quién presta el programa (AF-26).'],
  ];
  return checks.filter(([missing]) => missing).map(([, text]) => text);
}

async function main(): Promise<void> {
  loadEnvFile(path.resolve(process.cwd(), '.env'));
  const config = readConfig();
  const profile = activeProfile(config.brandDir);
  const { db, store, pdfs, keys } = await openStore(config);
  const mailer = mailerFor(config);
  const log = jsonLogger();
  const alerts = new AlertHub({ email: config.alertEmail, webhookUrl: config.alertWebhookUrl, environment: config.environment }, mailer, log,
    { record: (key, title) => store.noteIncident(key, title, new Date()) });
  for (const text of configWarnings(config, { mail: mailer.live, alerts: alerts.configured, draft: draftReason(profile) })) console.warn(`  ⚠ ${text}`);
  // Un fallo que nadie captura queda registrado y avisa, en vez de perderse.
  process.on('unhandledRejection', (err) => {
    log({ level: 'error', event: 'promesa_sin_capturar', ...errorInfo(err) });
    void alerts.alert('proceso:promesa', 'Error sin capturar en el servidor', `${errorInfo(err).error}: ${errorInfo(err).message}`);
  });

  let demoAccounts: string[] = [];
  if (config.demo) {
    // Los datos de la demo solo se cargan en memoria en modo demo: en producción ni se leen.
    const { seed, demoEmails } = await import('../scripts/seed.js');
    if (!(await store.listStudios()).length) {
      console.log('Base de datos vacía y DEMO_DATA=true: cargando los datos de demostración…');
      await seed({ store, pdfs, profile, brandDir: config.brandDir, baseUrl: baseUrl(config) });
    }
    demoAccounts = await demoEmails(store);
  } else {
    const demo = await demoStudiosPresent(store);
    if (demo.length) throw new Error(`Hay estudios de la demo fuera del modo demo (${demo.join(', ')}): esta base no puede ser la de producción.`);
  }

  const { tsa } = config;
  const stamps = tsa.url
    ? new StampWorker({ store, pdfs, tsa: new HttpTsa(tsa), minIntervalMs: tsa.intervalSeconds * 1000, alerts, log })
    : null;
  const sessions = new DbSessions(db, { secure: config.production });
  const limiter = new RateLimiter(db);
  const mail = { store, mailer, profile, keys, baseUrl: baseUrl(config), alerts };
  const handler = createApp({
    config, profile, store, pdfs, keys, mailer, log, alerts, sessions, limiter, demoEmails: demoAccounts, ...(stamps ? { stamps } : {}),
  });
  const server = http.createServer((req, res) => { void handler(req, res); });

  server.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`\n✖ El puerto ${config.port} ya está en uso. Cierra la otra instancia o usa otro puerto (variable PORT).\n`);
      process.exit(1);
    }
    throw err;
  });

  // ── Tareas periódicas ─────────────────────────────────────────────────────
  // Todas son seguras con varias instancias y con reinicios: el estado está en la base.

  /** Sesiones caducadas y límites viejos. */
  function purge(): void {
    Promise.all([sessions.purgeExpired(), limiter.purge()]).catch((err: unknown) => log({ level: 'error', event: 'limpieza_fallida', ...errorInfo(err) }));
  }

  /** Cumpleaños (AF-15): la base reserva cada felicitación (cliente + año) y los errores se reintentan a los 30 y 60 minutos. */
  function birthdays(): void {
    if (!profile.options.marketing) return;
    runBirthdayJob(mail)
      .then(({ sent, errors }) => {
        // Cada envío fallido ya avisa desde deliver() («correo:cumpleaños»).
        if (sent || errors) log({ level: errors ? 'warn' : 'info', event: 'revision_cumpleanos', sent, errors });
      })
      .catch((err: unknown) => {
        log({ level: 'error', event: 'revision_cumpleanos_fallida', ...errorInfo(err) });
        void alerts.alert('cumpleaños:fallida', 'Ha fallado la revisión de cumpleaños', `${errorInfo(err).error}: ${errorInfo(err).message}\nSe reintenta sola cada 15 minutos. Estado en la tabla job_runs.`);
      });
  }

  /** Borrado por plazo de conservación (AF-25). Sin RETENTION, solo lo técnico caducado y las fichas bloqueadas vencidas. */
  function retention(): void {
    runRetentionJob(db, config.retention, new Date())
      .then((deleted) => { if (deleted) log({ level: 'info', event: 'conservacion', deleted }); })
      .catch((err: unknown) => {
        log({ level: 'error', event: 'conservacion_fallida', ...errorInfo(err) });
        void alerts.alert('conservación:fallida', 'Ha fallado el borrado por plazo de conservación', `${errorInfo(err).error}: ${errorInfo(err).message}\nSe reintenta solo cada 6 horas. Estado en job_runs y purge_log.`);
      });
  }

  const backups = backupsFor(config);

  const every = (minutes: number, task: () => void): void => {
    task();
    setInterval(task, minutes * 60000).unref();
  };

  server.listen(config.port, config.host, () => {
    console.log(`\n  ${profile.brand.name} (perfil «${profile.id}»)`);
    console.log('  ─────────────────────────────────────────────');
    console.log(`  En este ordenador:   http://localhost:${config.port}`);
    if (!config.publicUrl) for (const ip of lanAddresses()) console.log(`  Desde el móvil:      http://${ip}:${config.port}`);
    else console.log(`  Dirección pública:   ${config.publicUrl}`);
    console.log(`  Panel del estudio:   http://localhost:${config.port}/panel`);
    console.log('  ─────────────────────────────────────────────\n');
    every(60, purge);
    every(15, birthdays);
    every(6 * 60, retention);
    // Una copia al día (AF-30): cada hora mira si ya está la de hoy.
    if (backups) every(60, () => { void runBackupJob({ db, store, config: backups, alerts, log }); });
    // Los sellos se piden al firmar; aquí, los que fallaron y toca reintentar (AF-36).
    if (stamps) every(5, () => { void stamps.kick(); });
  });

  const stop = (): void => {
    stamps?.stop();
    server.close(() => { void db.close().finally(() => process.exit(0)); });
    server.closeIdleConnections();
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err: unknown) => { console.error(err); process.exit(1); });
}

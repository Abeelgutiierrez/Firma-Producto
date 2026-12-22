// ANAX Firma · arranque del servidor HTTP.
//   npm run dev     (desarrollo, recarga al guardar)
//   npm start       (tras npm run build)
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { baseUrl, lanAddresses, loadEnvFile, readConfig } from './config.js';
import { runBirthdayJob } from './domain/email.js';
import { mailerFor } from './domain/mailer.js';
import { RateLimiter } from './http/rate-limit.js';
import { DbSessions } from './http/sessions.js';
import { openStore } from './storage/open-store.js';

async function main(): Promise<void> {
  loadEnvFile(path.resolve(process.cwd(), '.env'));
  const config = readConfig();
  const { db, store, pdfs, keys } = await openStore(config);
  const mailer = mailerFor(config);
  if (config.production && !config.publicUrl) {
    console.warn('  ⚠ Falta PUBLIC_URL: el QR y los enlaces de copia del cliente usarían la IP local.');
  }
  if (config.production && !config.demo && !mailer.live) {
    console.warn('  ⚠ Correos en modo simulado: falta BREVO_API_KEY o MAIL_FROM. Ningún correo saldrá de verdad.');
  }

  const { seed, demoStudiosPresent, demoEmails } = await import('../scripts/seed.js');
  if (!config.demo) {
    const demo = await demoStudiosPresent(store);
    if (demo.length) throw new Error(`Hay estudios de la demo fuera del modo demo (${demo.join(', ')}): esta base no puede ser la de producción.`);
  }
  if (config.demo && !(await store.listStudios()).length) {
    console.log('Base de datos vacía y DEMO_DATA=true: cargando los datos de demostración…');
    await seed(store, pdfs);
  }

  const sessions = new DbSessions(db, { secure: config.production });
  const limiter = new RateLimiter(db);
  // Limpieza de sesiones caducadas y de límites viejos al arrancar y cada hora.
  const purge = (): void => {
    Promise.all([sessions.purgeExpired(), limiter.purge()]).catch((err: unknown) => console.error('Limpieza periódica:', err));
  };
  purge();
  setInterval(purge, 3600000).unref();
  const commercial = { store, mailer, keys, baseUrl: baseUrl(config) };
  const handler = createApp({ config, store, pdfs, keys, mailer, sessions, limiter, demoEmails: config.demo ? await demoEmails(store) : [] });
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
    runBirthdayJob(commercial)
      .then((sent) => { if (sent) console.log(`  🎂 ${sent} felicitación(es) de cumpleaños enviada(s) hoy.`); })
      .catch((err: unknown) => console.error(err));
  });

  // Revisión de cumpleaños cada hora (AF-15 la hará fiable con varias instancias y reinicios).
  setInterval(() => { runBirthdayJob(commercial).catch((err: unknown) => console.error(err)); }, 3600000).unref();

  const stop = (): void => { server.close(() => { void db.close().finally(() => process.exit(0)); }); };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err: unknown) => { console.error(err); process.exit(1); });
}

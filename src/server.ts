// ANAX Firma · arranque del servidor HTTP.
//   npm run dev     (desarrollo, recarga al guardar)
//   npm start       (tras npm run build)
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { lanAddresses, loadEnvFile, readConfig } from './config.js';
import type { Config } from './config.js';
import { ResendMailer, SimulatedMailer, runBirthdayJob } from './domain/email.js';
import type { Mailer } from './domain/email.js';
import { MemorySessions } from './http/sessions.js';
import { openDb } from './db/open.js';
import { FilePdfStorage } from './storage/pdf-storage.js';
import { PgStore } from './storage/pg-store.js';

export function mailerFor(config: Config): Mailer {
  return config.resendApiKey && config.resendFrom ? new ResendMailer(config.resendApiKey, config.resendFrom) : new SimulatedMailer();
}

async function main(): Promise<void> {
  loadEnvFile(path.resolve(process.cwd(), '.env'));
  const config = readConfig();
  const db = await openDb(config);
  const store = new PgStore(db);
  const pdfs = new FilePdfStorage(path.join(config.dataDir, 'pdfs'));
  const mailer = mailerFor(config);

  const { seed, studiosWithDemoPassword } = await import('../scripts/seed.js');
  if (!config.demo) {
    const withDemoPassword = await studiosWithDemoPassword(store);
    if (withDemoPassword.length) throw new Error(`Estudios con la contraseña de la demo fuera del modo demo: ${withDemoPassword.join(', ')}. Cámbiala antes de arrancar.`);
  }
  if (config.demo && !(await store.listStudios()).length) {
    console.log('Base de datos vacía y DEMO_DATA=true: cargando los datos de demostración…');
    await seed(store, pdfs);
  }

  const handler = createApp({ config, store, pdfs, mailer, sessions: new MemorySessions() });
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
    console.log(`  Panel del estudio:   http://localhost:${config.port}/panel${config.demo ? '   (demo: contraseña demo1234)' : ''}`);
    console.log('  ─────────────────────────────────────────────\n');
    runBirthdayJob({ store, mailer })
      .then((sent) => { if (sent) console.log(`  🎂 ${sent} felicitación(es) de cumpleaños enviada(s) hoy.`); })
      .catch((err: unknown) => console.error(err));
  });

  // Revisión de cumpleaños cada hora (AF-15 la hará fiable con varias instancias y reinicios).
  setInterval(() => { runBirthdayJob({ store, mailer }).catch((err: unknown) => console.error(err)); }, 3600000).unref();

  const stop = (): void => { server.close(() => { void db.close().finally(() => process.exit(0)); }); };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err: unknown) => { console.error(err); process.exit(1); });
}

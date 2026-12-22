// Abre la base de datos según la configuración y aplica las migraciones pendientes.
import path from 'node:path';
import type { Config } from '../config.js';
import { migrate, PgDb, PGliteDb } from './db.js';
import type { Db } from './db.js';

export async function openDb(config: Config): Promise<Db> {
  let db: Db;
  if (config.databaseUrl) {
    db = new PgDb(config.databaseUrl);
  } else if (config.production && !config.demo) {
    throw new Error('Falta DATABASE_URL: en producción los datos van en Postgres.');
  } else {
    db = await PGliteDb.open(path.join(config.dataDir, 'pglite'));
  }
  const applied = await migrate(db);
  if (applied.length) console.log(`  Migraciones aplicadas: ${applied.join(', ')}`);
  return db;
}

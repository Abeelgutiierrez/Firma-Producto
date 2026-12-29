// Abre la base de datos según la configuración y, salvo que se pida lo contrario, aplica las migraciones pendientes.
import path from 'node:path';
import type { Config } from '../config.js';
import { migrate, pendingMigrations, PgDb, PGliteDb } from './db.js';
import type { Db } from './db.js';

/** Conecta sin tocar nada. */
export async function connect(config: Config): Promise<Db> {
  if (config.databaseUrl) return new PgDb(config.databaseUrl);
  if (config.production && !config.demo) throw new Error('Falta DATABASE_URL: en producción los datos van en Postgres.');
  return PGliteDb.open(path.join(config.dataDir, 'pglite'));
}

/** @param before Se ejecuta antes de migrar una base que ya tiene datos. Si falla, no se migra y la app no arranca. */
export async function openDb(config: Config, before?: (db: Db) => Promise<void>): Promise<Db> {
  const db = await connect(config);
  if (before && (await pendingMigrations(db)).length) await before(db);
  const applied = await migrate(db);
  if (applied.length) console.log(`  Migraciones aplicadas: ${applied.join(', ')}`);
  return db;
}

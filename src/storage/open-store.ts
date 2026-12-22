// Almacenamiento de la app a partir de la configuración: Postgres y claves de cifrado.
import type { Config } from '../config.js';
import { loadKeyRing } from '../crypto/keys.js';
import type { KeyRing } from '../crypto/keys.js';
import type { Db } from '../db/db.js';
import { openDb } from '../db/open.js';
import { PgPdfStorage } from './pdf-storage.js';
import { encryptedHealth, PgStore } from './pg-store.js';

export async function openStore(config: Config): Promise<{ db: Db; store: PgStore; pdfs: PgPdfStorage; keys: KeyRing }> {
  const keys = loadKeyRing(config);
  const db = await openDb(config);
  return { db, store: new PgStore(db, encryptedHealth(keys)), pdfs: new PgPdfStorage(db, keys), keys };
}

// Almacenamiento de la app a partir de la configuración: Postgres y claves de cifrado.
import type { Config } from '../config.js';
import { loadKeyRing } from '../crypto/keys.js';
import type { KeyRing } from '../crypto/keys.js';
import type { Db } from '../db/db.js';
import { openDb } from '../db/open.js';
import { PgPdfStorage } from './pdf-storage.js';
import { PgStore } from './pg-store.js';
import { encryptPlainData } from './reencrypt.js';

export async function openStore(config: Config): Promise<{ db: Db; store: PgStore; pdfs: PgPdfStorage; keys: KeyRing }> {
  const keys = loadKeyRing(config);
  const db = await openDb(config);
  await encryptPlainData(db, keys);
  return { db, store: new PgStore(db, keys), pdfs: new PgPdfStorage(db, keys), keys };
}

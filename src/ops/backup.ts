// AF-30 · Copias de seguridad: un fichero cifrado con todas las tablas. Cada copia se lee entera al terminarla, así que
// una copia guardada es una copia que se puede abrir. Guía y restauración paso a paso: docs/copias.md.
//
// Formato: una línea en claro («ANAX-FIRMA-COPIA 1 <clave> <iv>»), el contenido en gzip cifrado con AES-256-GCM y los 16
// bytes de la etiqueta. Dentro, una línea por fila, «tabla<TAB>{…}», entre la cabecera («copia») y el recuento («fin»).
// Las filas las convierte Postgres (row_to_json y json_populate_recordset): no se pierde ni un microsegundo por el camino.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import zlib from 'node:zlib';
import type { Config } from '../config.js';
import { KeyRing } from '../crypto/keys.js';
import { appliedMigrations, migrate, migrationsDir } from '../db/db.js';
import type { Db, Queryable } from '../db/db.js';
import { todayIso } from '../domain/util.js';
import type { Store } from '../storage/store.js';
import type { Alerter } from './alerts.js';
import { errorInfo } from './log.js';
import type { Logger } from './log.js';
import { S3Store } from './s3.js';

const MAGIC = 'ANAX-FIRMA-COPIA 1';
const TAG_BYTES = 16;
/** No se copian: al restaurar, nadie debe seguir con la sesión abierta. */
const SKIPPED = new Set(['sessions', 'anax_sessions', 'rate_limits', 'schema_migrations']);
/** Nombre de una copia: se ordena por fecha y solo se borra lo que lo cumple. */
const NAME_RE = /^firma-(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z-[0-9a-f]{4}\.copia$/;
/** Con un almacén externo, en el servidor solo se quedan las últimas, por si hay que restaurar deprisa. */
const LOCAL_DAYS_WITH_REMOTE = 3;

/** Almacén de fuera del servidor (compatible con S3, src/ops/s3.ts). */
export interface RemoteStore {
  put(name: string, file: string): Promise<void>;
  get(name: string, file: string): Promise<void>;
  list(): Promise<string[]>;
  remove(name: string): Promise<void>;
}

export interface BackupConfig {
  keys: KeyRing;
  dir: string;
  /** Días que se guarda cada copia. */
  days: number;
  remote: RemoteStore | null;
}

/** Las copias según la configuración, o null si no hay BACKUP_KEYS. */
export function backupsFor({ backup, dataKeys }: Pick<Config, 'backup' | 'dataKeys'>): BackupConfig | null {
  if (!backup.keys) return null;
  const keys = KeyRing.parse(backup.keys, 'BACKUP_KEYS');
  // Con la misma clave, quien encuentre una copia y esa clave lo tendría todo. Separadas, hacen falta las dos.
  if (dataKeys && KeyRing.parse(dataKeys).current.key.equals(keys.current.key)) throw new Error('BACKUP_KEYS tiene que ser una clave distinta de la de DATA_KEYS.');
  return { keys, dir: backup.dir, days: backup.days, remote: backup.s3 ? new S3Store(backup.s3) : null };
}

export interface BackupSummary {
  createdAt: string;
  migrations: string[];
  /** Filas de cada tabla. */
  tables: Record<string, number>;
}

export const rowsOf = (s: BackupSummary): number => Object.values(s.tables).reduce((a, n) => a + n, 0);

/** Tablas de la base, cada una detrás de las que necesita: así se pueden cargar en ese orden. */
async function tablesInOrder(q: Queryable): Promise<string[]> {
  const rows = await q.query<{ name: string; needs: string[] }>(
    `SELECT c.relname::text AS name, COALESCE(array_agg(DISTINCT r.relname::text) FILTER (WHERE r.oid IS NOT NULL AND r.oid <> c.oid), '{}') AS needs
       FROM pg_class c LEFT JOIN pg_constraint k ON k.conrelid = c.oid AND k.contype = 'f' LEFT JOIN pg_class r ON r.oid = k.confrelid
      WHERE c.relkind = 'r' AND c.relnamespace = current_schema()::regnamespace GROUP BY c.relname ORDER BY c.relname`);
  const pending = new Map(rows.map((r) => [r.name, r.needs]));
  const out: string[] = [];
  while (pending.size) {
    const ready = [...pending].filter(([, needs]) => needs.every((n) => !pending.has(n))).map(([name]) => name);
    if (!ready.length) throw new Error(`Hay tablas que dependen unas de otras en círculo: ${[...pending.keys()].join(', ')}.`);
    for (const name of ready) { out.push(name); pending.delete(name); }
  }
  return out.filter((t) => !SKIPPED.has(t));
}

async function* dump(q: Queryable, now: Date): AsyncGenerator<string> {
  yield `copia\t${JSON.stringify({ creada: now.toISOString(), migraciones: await appliedMigrations(q) })}\n`;
  const counts: Record<string, number> = {};
  for (const table of await tablesInOrder(q)) {
    let count = 0;
    await q.exec(`DECLARE copia NO SCROLL CURSOR FOR SELECT row_to_json(t)::text AS row FROM "${table}" t`);
    for (;;) {
      const rows = await q.query<{ row: string }>('FETCH 50 FROM copia');
      if (!rows.length) break;
      count += rows.length;
      yield rows.map((r) => `${table}\t${r.row}\n`).join('');
    }
    await q.exec('CLOSE copia');
    counts[table] = count;
  }
  yield `fin\t${JSON.stringify(counts)}\n`;
}

/** Escribe una copia de toda la base, tal como está en un único instante. */
export async function writeBackup(db: Db, keys: KeyRing, file: string, now: Date): Promise<void> {
  const iv = crypto.randomBytes(12);
  const header = Buffer.from(`${MAGIC} ${keys.current.id} ${iv.toString('base64')}\n`);
  const cipher = crypto.createCipheriv('aes-256-gcm', keys.current.key, iv).setAAD(header);
  await db.tx(async (q) => {
    await q.exec('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
    await pipeline(
      Readable.from(dump(q, now)), zlib.createGzip(),
      async function* seal(source: AsyncIterable<Buffer>) {
        yield header;
        for await (const chunk of source) yield cipher.update(chunk);
        yield cipher.final();
        yield cipher.getAuthTag();
      },
      fs.createWriteStream(file, { flags: 'wx', mode: 0o600 }),
    );
  });
}

/** Líneas de un texto en UTF-8 que llega a trozos. */
async function* lines(source: AsyncIterable<Buffer>): AsyncGenerator<string> {
  let rest: Buffer[] = [];
  for await (const chunk of source) {
    let from = 0;
    for (let end = chunk.indexOf(10); end >= 0; end = chunk.indexOf(10, from)) {
      yield Buffer.concat([...rest, chunk.subarray(from, end)]).toString('utf8');
      rest = [];
      from = end + 1;
    }
    if (from < chunk.length) rest.push(chunk.subarray(from));
  }
}

/** Lee una copia entera. Un byte cambiado o un final que falta se detectan siempre, pero al acabar: nada vale hasta entonces. */
async function read(file: string, keys: KeyRing, onRow: (table: string, row: string) => Promise<void> | void): Promise<BackupSummary> {
  const { size } = await fs.promises.stat(file);
  const handle = await fs.promises.open(file);
  let header: Buffer;
  let tag: Buffer;
  try {
    const start = (await handle.read(Buffer.alloc(200), 0, 200, 0)).buffer;
    header = start.subarray(0, start.indexOf(10) + 1);
    tag = (await handle.read(Buffer.alloc(TAG_BYTES), 0, TAG_BYTES, Math.max(0, size - TAG_BYTES))).buffer;
  } finally {
    await handle.close();
  }
  const [, keyId, iv] = /^ANAX-FIRMA-COPIA 1 ([\w-]+) ([\w+/=]+)\n$/.exec(header.toString('latin1')) ?? [];
  if (!keyId || !iv) throw new Error(`«${path.basename(file)}» no es una copia de ANAX Firma.`);
  const key = keys.keyFor(keyId);
  if (!key) throw new Error(`Falta la clave «${keyId}» en BACKUP_KEYS para abrir esta copia.`);

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64')).setAAD(header).setAuthTag(tag);
  let first: { creada: string; migraciones: string[] } | null = null;
  let last: Record<string, number> | null = null;
  let own: unknown;
  const counts: Record<string, number> = {};
  try {
    await pipeline(
      fs.createReadStream(file, { start: header.length, end: size - TAG_BYTES - 1 }), decipher, zlib.createGunzip(),
      async (source: AsyncIterable<Buffer>) => {
        for await (const line of lines(source)) {
          const tab = line.indexOf('\t');
          const [table, row] = [line.slice(0, tab), line.slice(tab + 1)];
          if (table === 'copia') first = JSON.parse(row) as typeof first;
          else if (table === 'fin') last = JSON.parse(row) as typeof last;
          else {
            counts[table] = (counts[table] ?? 0) + 1;
            try { await onRow(table, row); } catch (err) { own = err; throw err; }
          }
        }
      },
    );
  } catch (err) {
    throw own ?? new Error('La copia está dañada o incompleta: no se puede usar.', { cause: err });
  }
  const [head, total] = [first as { creada: string; migraciones: string[] } | null, last as Record<string, number> | null];
  if (!head || !total || Object.entries(total).some(([t, n]) => (counts[t] ?? 0) !== n)) throw new Error('A la copia le faltan filas: no se puede usar.');
  return { createdAt: head.creada, migrations: head.migraciones, tables: total };
}

/** Abre la copia, comprueba que está entera y dice qué lleva. No toca ninguna base. */
export const inspectBackup = (file: string, keys: KeyRing): Promise<BackupSummary> => read(file, keys, () => {});

/**
 * Carga una copia en una base vacía. Primero la comprueba entera; luego crea las tablas como estaban al hacerla y mete
 * las filas en una sola transacción: o entra todo o no entra nada. Al arrancar, la app aplica las migraciones que falten.
 */
export async function restoreBackup(db: Db, keys: KeyRing, file: string, dir = migrationsDir()): Promise<BackupSummary> {
  const summary = await inspectBackup(file, keys);
  const known = new Set(fs.readdirSync(dir));
  const newer = summary.migrations.filter((m) => !known.has(m));
  if (newer.length) throw new Error(`La copia es de una versión más nueva de la app (falta ${newer.join(', ')}). Restáurala con esa versión.`);
  for (const table of await tablesInOrder(db)) {
    if ((await db.query(`SELECT 1 FROM "${table}" LIMIT 1`)).length) throw new Error(`La base de destino ya tiene datos («${table}»). Una copia solo se restaura en una base vacía.`);
  }
  await migrate(db, dir, summary.migrations);
  if ((await appliedMigrations(db)).join() !== summary.migrations.join()) throw new Error('La base de destino ya tiene las tablas de otra versión. Usa una base recién creada.');

  await db.tx(async (q) => {
    const tables = new Set(await tablesInOrder(q));
    let table = '';
    let batch: string[] = [];
    let size = 0;
    const flush = async (): Promise<void> => {
      if (batch.length) await q.query(`INSERT INTO "${table}" SELECT * FROM json_populate_recordset(NULL::"${table}", $1::json)`, [`[${batch.join(',')}]`]);
      batch = [];
      size = 0;
    };
    await read(file, keys, async (name, row) => {
      if (!tables.has(name)) throw new Error(`La copia lleva una tabla desconocida: ${name}.`);
      if (name !== table || size > 1_000_000) await flush();
      table = name;
      batch.push(row);
      size += row.length;
    });
    await flush();
    // Los contadores siguen por donde iban.
    const serials = await q.query<{ tab: string; col: string }>(
      "SELECT table_name::text AS tab, column_name::text AS col FROM information_schema.columns WHERE table_schema = current_schema() AND column_default LIKE 'nextval(%'");
    for (const { tab, col } of serials) {
      await q.query(`SELECT setval(pg_get_serial_sequence('"${tab}"', '${col}'), (SELECT COALESCE(max("${col}"), 0) + 1 FROM "${tab}"), false)`);
    }
  });
  return summary;
}

// ── Copia diaria ────────────────────────────────────────────────────────────

const dateOf = (name: string): Date | null => {
  const m = NAME_RE.exec(name);
  return m ? new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`) : null;
};
const tooOld = (name: string, days: number, now: Date): boolean => {
  const at = dateOf(name);
  return at !== null && now.getTime() - at.getTime() > days * 86400000;
};
export const localBackups = (dir: string): string[] => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => NAME_RE.test(f)).sort() : []);

export interface BackupDone { name: string; bytes: number; summary: BackupSummary; remote: boolean }

/** Hace una copia, la comprueba, la saca del servidor y borra las que ya han cumplido su plazo. */
export async function makeBackup(db: Db, config: BackupConfig, now = new Date()): Promise<BackupDone> {
  fs.mkdirSync(config.dir, { recursive: true });
  const name = `firma-${now.toISOString().replace(/[-:]|\.\d+/g, '')}-${crypto.randomBytes(2).toString('hex')}.copia`;
  const file = path.join(config.dir, name);
  const partial = `${file}.parcial`;
  let summary: BackupSummary;
  try {
    await writeBackup(db, config.keys, partial, now);
    summary = await inspectBackup(partial, config.keys);
    fs.renameSync(partial, file);
  } catch (err) {
    fs.rmSync(partial, { force: true });
    throw err;
  }
  await config.remote?.put(name, file);
  // Las viejas se borran solo cuando ya hay una nueva a salvo. Y las que un apagón dejó a medias.
  const localDays = config.remote ? Math.min(config.days, LOCAL_DAYS_WITH_REMOTE) : config.days;
  for (const old of localBackups(config.dir)) if (tooOld(old, localDays, now)) fs.rmSync(path.join(config.dir, old));
  for (const f of fs.readdirSync(config.dir)) if (f.endsWith('.parcial') && tooOld(f.slice(0, -'.parcial'.length), 1, now)) fs.rmSync(path.join(config.dir, f));
  if (config.remote) for (const old of await config.remote.list()) if (tooOld(old, config.days, now)) await config.remote.remove(old);
  return { name, bytes: fs.statSync(file).size, summary, remote: Boolean(config.remote) };
}

export const BACKUP_JOB = 'copia';
const STUCK_MS = 2 * 3600000;

export interface BackupJobDeps { db: Db; store: Store; config: BackupConfig; alerts: Alerter; log: Logger }

/**
 * Una copia al día (hora de España). Se llama cada hora: si falla, avisa y lo vuelve a intentar en la siguiente.
 * Si alguien ha pedido que se borren sus datos después de la última, se hace otra: al restaurarla no pueden volver.
 */
export async function runBackupJob({ db, store, config, alerts, log }: BackupJobDeps, now = new Date()): Promise<BackupDone | null> {
  const last = await store.lastJobRun(BACKUP_JOB);
  if (last) {
    const started = new Date(last.startedAt);
    if (last.status === 'en_curso' && now.getTime() - started.getTime() < STUCK_MS) return null;
    const erased = await store.lastErasure();
    if (last.status === 'correcta' && todayIso(started) === todayIso(now) && !(erased && erased > last.startedAt)) return null;
  }
  const run = await store.startJobRun(BACKUP_JOB, now);
  try {
    const done = await makeBackup(db, config, now);
    await store.finishJobRun(run, { status: 'correcta', sent: 1, errors: 0 }, new Date());
    log({ level: 'info', event: 'copia_hecha', file: done.name, bytes: done.bytes, rows: rowsOf(done.summary), remote: done.remote });
    return done;
  } catch (err) {
    const info = errorInfo(err);
    await store.finishJobRun(run, { status: 'fallida', sent: 0, errors: 1, error: info.message }, new Date()).catch(() => {});
    log({ level: 'error', event: 'copia_fallida', ...info });
    await alerts.alert('copia:fallida', 'Ha fallado la copia de seguridad', `${info.error}: ${info.message}\nSe reintenta sola cada hora. Guía: docs/copias.md.`);
    return null;
  }
}

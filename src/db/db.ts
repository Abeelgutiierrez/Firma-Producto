// Conexión a Postgres. Dos implementaciones de la misma interfaz:
// - PgDb: Postgres real (producción, CI). Se usa cuando hay DATABASE_URL.
// - PGliteDb: Postgres compilado a WebAssembly, dentro del propio proceso. Para las pruebas
//   y para el desarrollo local sin instalar nada. Nunca en producción.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { errorInfo, jsonLogger } from '../ops/log.js';

export interface Queryable {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
  /** Varias sentencias SQL seguidas, sin parámetros (migraciones). */
  exec(sql: string): Promise<void>;
}

export interface Db extends Queryable {
  /** Ejecuta fn en una transacción: si lanza un error, no se guarda nada. */
  tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
  readonly kind: 'postgres' | 'pglite';
}

// Las fechas sin hora (date) se leen como texto 'AAAA-MM-DD', igual que las guarda la app.
const DATE_OID = 1082;

export class PgDb implements Db {
  readonly kind = 'postgres' as const;
  private readonly pool: pg.Pool;

  /** @param searchPath Esquema de Postgres a usar (solo lo usan las pruebas, para aislarse). */
  constructor(connectionString: string, searchPath?: string) {
    this.pool = new pg.Pool({
      connectionString,
      max: 10,
      ...(searchPath ? { options: `-c search_path=${searchPath}`, allowExitOnIdle: true } : {}),
      types: { getTypeParser: (oid: number, format?: string) => (oid === DATE_OID ? (v: string) => v : pg.types.getTypeParser(oid, format as 'text')) },
    });
    // Si Postgres se reinicia, las conexiones en reposo emiten «error»: sin este gestor, Node cerraría la app.
    // El pool descarta la conexión rota y abre otra en la siguiente consulta.
    this.pool.on('error', (err) => { jsonLogger()({ level: 'warn', event: 'conexion_bd_perdida', ...errorInfo(err) }); });
  }

  async query<T>(text: string, params: unknown[] = []): Promise<T[]> {
    return (await this.pool.query(text, params)).rows as T[];
  }

  async exec(sql: string): Promise<void> {
    await this.pool.query(sql);
  }

  async tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    // Mientras la conexión está prestada, el gestor del pool no la cubre: si se corta, se descarta al devolverla.
    let lost: Error | undefined;
    const onError = (err: Error): void => { lost = err; };
    client.on('error', onError);
    try {
      await client.query('BEGIN');
      const result = await fn({
        query: async <R>(t: string, p: unknown[] = []) => (await client.query(t, p)).rows as R[],
        exec: async (sql: string) => { await client.query(sql); },
      });
      await client.query('COMMIT');
      return result;
    } catch (err) {
      // Si el ROLLBACK también falla, la conexión no sirve; el error que importa es el original.
      await client.query('ROLLBACK').catch((e: Error) => { lost ??= e; });
      throw err;
    } finally {
      client.off('error', onError);
      client.release(lost);
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

export class PGliteDb implements Db {
  readonly kind = 'pglite' as const;
  private constructor(private readonly db: import('@electric-sql/pglite').PGlite) {}

  /** @param dataDir Carpeta donde guardar los datos. Sin carpeta, solo en memoria (pruebas). */
  static async open(dataDir?: string): Promise<PGliteDb> {
    const { PGlite } = await import('@electric-sql/pglite');
    if (dataDir) fs.mkdirSync(dataDir, { recursive: true });
    const db = await PGlite.create(dataDir, { parsers: { [DATE_OID]: (v: string) => v } });
    return new PGliteDb(db);
  }

  async query<T>(text: string, params: unknown[] = []): Promise<T[]> {
    return (await this.db.query<T>(text, params)).rows;
  }

  async exec(sql: string): Promise<void> {
    await this.db.exec(sql);
  }

  async tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T> {
    return this.db.transaction(async (t) => fn({
      query: async <R>(q: string, p: unknown[] = []) => (await t.query<R>(q, p)).rows,
      exec: async (sql: string) => { await t.exec(sql); },
    }));
  }

  async close(): Promise<void> {
    await this.db.close();
  }
}

/** Carpeta de las migraciones (migrations/ en la raíz del proyecto, también desde dist/). */
export function migrationsDir(): string {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 5; i++) {
    const candidate = path.join(dir, 'migrations');
    if (fs.existsSync(candidate)) return candidate;
    dir = path.dirname(dir);
  }
  throw new Error('No se encuentra la carpeta migrations/');
}

const migrationFiles = (dir: string): string[] => fs.readdirSync(dir).filter((f) => /^\d{3}_[\w-]+\.sql$/.test(f)).sort();

/** Migraciones que ya tiene la base, en orden. Vacía si es una base nueva. */
export async function appliedMigrations(q: Queryable): Promise<string[]> {
  const [table] = await q.query<{ found: string | null }>("SELECT to_regclass('schema_migrations')::text AS found");
  if (!table?.found) return [];
  return (await q.query<{ name: string }>('SELECT name FROM schema_migrations ORDER BY name')).map((r) => r.name);
}

/** Las que faltan por aplicar en una base que ya está en uso. En una nueva, ninguna: no hay nada que proteger. */
export async function pendingMigrations(q: Queryable, dir = migrationsDir()): Promise<string[]> {
  const done = await appliedMigrations(q);
  return done.length ? migrationFiles(dir).filter((f) => !done.includes(f)) : [];
}

/** Bloqueo consultivo de las migraciones: un número cualquiera, siempre el mismo. */
const MIGRATION_LOCK = 'SELECT pg_advisory_xact_lock(4107202612)';

/**
 * Aplica, en orden y cada una en su transacción, las migraciones que aún no se han aplicado.
 * Si arrancan dos instancias a la vez, una espera a la otra y no repite nada (AF-42).
 * Devuelve los nombres de las aplicadas ahora. Con `only`, no aplica otras (para restaurar una copia antigua).
 */
export async function migrate(db: Db, dir = migrationsDir(), only?: readonly string[]): Promise<string[]> {
  await db.tx(async (q) => {
    await q.query(MIGRATION_LOCK);
    await q.exec('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
  });
  const done = new Set(await appliedMigrations(db));
  const files = migrationFiles(dir).filter((f) => !only || only.includes(f));
  const applied: string[] = [];
  for (const file of files) {
    if (done.has(file)) continue;
    const sql = fs.readFileSync(path.join(dir, file), 'utf8');
    const now = await db.tx(async (q) => {
      await q.query(MIGRATION_LOCK);
      if ((await q.query('SELECT 1 FROM schema_migrations WHERE name = $1', [file])).length) return false;
      await q.exec(sql);
      await q.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
      return true;
    });
    if (now) applied.push(file);
  }
  return applied;
}

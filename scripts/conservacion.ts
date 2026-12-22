// Conservación y borrado (AF-25). Guía: docs/conservacion.md.
//   npm run conservacion -- simular [--plazos "consentimientos=60,…"]  → qué se borraría hoy, sin borrar nada
//   npm run conservacion -- historial                                 → constancia de los últimos borrados
// En la imagen Docker: node dist/scripts/conservacion.js <orden> …
// El borrado real lo hace el servidor cada 6 horas con RETENTION; este comando no borra.
import path from 'node:path';
import { parseArgs } from 'node:util';
import { loadEnvFile, readConfig } from '../src/config.js';
import { openStore } from '../src/storage/open-store.js';
import type { PurgeCount } from '../src/storage/retention.js';
import { describePolicy, hasRetention, parseRetention, purgeExpired, purgeHistory } from '../src/storage/retention.js';

function table(counts: PurgeCount[], slugs: Map<string, string>): string {
  if (!counts.length) return '  (nada)';
  return counts.map((c) => `  ${(c.studioId ? slugs.get(c.studioId) ?? c.studioId : '—').padEnd(28)} ${c.kind.padEnd(16)} ${c.deleted}`).join('\n');
}

async function main(): Promise<void> {
  const { positionals, values } = parseArgs({ args: process.argv.slice(2), allowPositionals: true, options: { plazos: { type: 'string' } } });
  loadEnvFile(path.resolve(process.cwd(), '.env'));
  const config = readConfig();
  const { db, store } = await openStore(config);
  try {
    const slugs = new Map((await store.listStudios()).map((s) => [s.id, s.slug]));
    const [cmd] = positionals;
    if (cmd === 'simular') {
      const policy = values.plazos !== undefined ? parseRetention(values.plazos) : config.retention;
      console.log(`Plazos (meses): ${describePolicy(policy)}${hasRetention(policy) ? '' : '  ← sin plazos: solo lo técnico caducado'}`);
      console.log('Se borraría hoy (simulación, no se borra nada):');
      console.log(table(await purgeExpired(db, policy, new Date(), { dryRun: true }), slugs));
    } else if (cmd === 'historial') {
      const rows = await purgeHistory(db);
      if (!rows.length) console.log('Todavía no se ha borrado nada.');
      for (const r of rows) console.log(`${r.at.slice(0, 16).replace('T', ' ')}  ${(r.studioId ? slugs.get(r.studioId) ?? r.studioId : '—').padEnd(28)} ${r.kind.padEnd(16)} ${String(r.deleted).padStart(5)}   [${r.policy}]`);
    } else {
      console.error('Uso: npm run conservacion -- simular [--plazos "consentimientos=60,clientes=36,correos=24,accesos=24"]  |  historial');
      process.exitCode = 1;
    }
  } catch (err) {
    console.error(`✖ ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  } finally {
    await db.close();
  }
}

main().catch((err: unknown) => {
  console.error(`✖ ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});

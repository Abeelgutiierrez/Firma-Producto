// Claves de cifrado (AF-9). Procedimiento completo en docs/claves.md.
//   npm run keys:new -- <id>   → imprime una clave nueva para DATA_KEYS (no la guarda en ningún sitio)
//   npm run keys:rotate        → vuelve a cifrar con la clave vigente (la primera de DATA_KEYS) todo lo antiguo
import path from 'node:path';
import { loadEnvFile, readConfig } from '../src/config.js';
import { KeyRing } from '../src/crypto/keys.js';
import { openStore } from '../src/storage/open-store.js';
import { reencryptAll } from '../src/storage/reencrypt.js';

async function main(): Promise<void> {
  const [cmd, arg] = process.argv.slice(2);
  if (cmd === 'new') {
    const keyId = arg ?? `k${new Date().toISOString().slice(0, 10).replaceAll('-', '')}`;
    console.log(KeyRing.generate(keyId));
    return;
  }
  if (cmd === 'rotate') {
    loadEnvFile(path.resolve(process.cwd(), '.env'));
    const { db, keys } = await openStore(readConfig());
    const { changed, broken } = await reencryptAll(db, keys);
    console.log(`  Clave vigente: ${keys.current.id}. Vueltos a cifrar: ${Object.entries(changed).map(([k, n]) => `${n} ${k}`).join(', ')}.`);
    if (broken.length) {
      console.log(`  ⚠ El historial de estos consentimientos no cuadra y se ha dejado como estaba. No retires la clave antigua: ${broken.join(', ')}`);
      process.exitCode = 1;
    }
    await db.close();
    return;
  }
  console.error('Uso: npm run keys:new -- <id>   |   npm run keys:rotate');
  process.exit(1);
}

main().catch((err: unknown) => { console.error(err instanceof Error ? err.message : err); process.exit(1); });

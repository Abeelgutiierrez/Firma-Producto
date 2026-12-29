// Cuentas del equipo de ANAX, para entrar en «/anax» (AF-45). Guía: docs/estudios.md.
//   npm run anax -- alta --nombre "…" --correo …     (enseña una contraseña provisional)
//   npm run anax -- contrasena --correo …            (otra provisional; cierra sus sesiones)
//   npm run anax -- baja --correo …
//   npm run anax -- lista
// En el servidor (imagen Docker): node dist/scripts/anax.js <orden> …
import path from 'node:path';
import { parseArgs } from 'node:util';
import { baseUrl, loadEnvFile, readConfig } from '../src/config.js';
import type { AnaxUser } from '../src/domain/types.js';
import { EMAIL_RE, newAnaxUser, TEMPORARY_DAYS, temporaryPassword, withPassword } from '../src/domain/users.js';
import { DbSessions } from '../src/http/sessions.js';
import { openStore } from '../src/storage/open-store.js';

async function main(): Promise<void> {
  const { positionals: [cmd], values } = parseArgs({ args: process.argv.slice(2), options: { nombre: { type: 'string' }, correo: { type: 'string' } }, allowPositionals: true });
  loadEnvFile(path.resolve(process.cwd(), '.env'));
  const config = readConfig();
  const email = (values.correo ?? '').trim().toLowerCase();
  if (!cmd || !['alta', 'contrasena', 'baja', 'lista'].includes(cmd)) throw new Error('Uso: npm run anax -- alta | contrasena | baja | lista (docs/estudios.md).');
  if (cmd !== 'lista' && !EMAIL_RE.test(email)) throw new Error('Falta --correo, como nombre@dominio.com.');
  if (cmd === 'alta' && !values.nombre?.trim()) throw new Error('Falta --nombre.');
  const { db, store } = await openStore(config);
  try {
    if (cmd === 'lista') {
      const all = await store.anaxUsers();
      console.log(all.map((u) => `${u.email.padEnd(36)} ${u.active ? 'activa ' : 'de baja'} ${u.name}`).join('\n') || 'Todavía no hay ninguna cuenta. Crea la primera con «alta».');
      return;
    }
    const found = await store.anaxUserByEmail(email);
    if (cmd === 'alta' && found) throw new Error('Ya hay una cuenta con ese correo. Para otra contraseña: contrasena.');
    if (cmd !== 'alta' && !found) throw new Error('No hay ninguna cuenta con ese correo.');
    if (cmd === 'baja' && found) {
      await store.saveAnaxUser({ ...found, active: false });
      await new DbSessions(db, { secure: config.production }).anax.endAllFor(found.id);
      console.log(`✔ ${email} ya no puede entrar.`);
      return;
    }
    const { password, until } = temporaryPassword();
    const user: AnaxUser = found ? { ...withPassword(found, password, until), active: true } : newAnaxUser({ email, name: values.nombre ?? '', password, until });
    await store.saveAnaxUser(user);
    await new DbSessions(db, { secure: config.production }).anax.endAllFor(user.id);
    console.log(`✔ ${user.name} puede entrar en ${baseUrl(config)}/anax\n  Usuario: ${email}\n  Contraseña provisional: ${password}\n  Vale ${TEMPORARY_DAYS} días y hay que cambiarla al entrar. No se vuelve a enseñar.`);
  } finally {
    await db.close();
  }
}

main().catch((err: unknown) => {
  console.error(`✖ ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});

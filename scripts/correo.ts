// Conectar el correo (AF-12). Guía: docs/correos.md.
//   npm run correo -- conectar             → pregunta por el buzón, manda una prueba y, si sale, guarda los datos en .env
//   npm run correo -- probar <dirección>   → manda una prueba con lo que ya está configurado
// En la imagen Docker: node dist/scripts/correo.js probar <dirección>
import fs from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { loadEnvFile, readConfig } from '../src/config.js';
import { EMAIL_RE } from '../src/domain/consents.js';
import { mailerFor, testMessage } from '../src/domain/mailer.js';

const ENV_FILE = path.resolve(process.cwd(), '.env');

async function send(to: string): Promise<void> {
  if (!EMAIL_RE.test(to)) throw new Error('Falta la dirección a la que mandar la prueba: npm run correo -- probar tu@correo');
  const mailer = mailerFor(readConfig());
  if (!mailer.live) throw new Error('El correo no está conectado. Usa «npm run correo -- conectar» o pon las variables de docs/correos.md.');
  const { status, error } = await mailer.send({ to, ...testMessage() });
  if (status !== 'enviado') throw new Error(error ?? 'Esa dirección es de ejemplo: no se le manda nada.');
  console.log(`✔ Prueba enviada a ${to} con ${mailer.provider}. Mira que esté en la bandeja de entrada y no en «spam».`);
}

/** Cambia esas variables en el .env y deja lo demás como estaba. */
export function mergeEnv(text: string, values: Record<string, string>): string {
  const kept = text.split(/\r?\n/).filter((l) => !Object.keys(values).some((k) => new RegExp(`^\\s*${k}\\s*=`).test(l)));
  return `${kept.join('\n').trimEnd()}\n${Object.entries(values).map(([k, v]) => `${k}=${v}`).join('\n')}\n`.trimStart();
}

async function connect(): Promise<void> {
  if (!process.stdin.isTTY) throw new Error('Esta orden pregunta los datos: ejecútala en una terminal.');
  let hidden = false;
  const output = new Writable({ write(chunk, _enc, done) { if (!hidden) process.stdout.write(chunk as Buffer); done(); } });
  const rl = createInterface({ input: process.stdin, output, terminal: true });
  const ask = async (label: string, fallback = ''): Promise<string> => (await rl.question(`${label}${fallback ? ` [${fallback}]` : ''}: `)).trim() || fallback;
  try {
    const user = await ask('Correo desde el que se envía');
    if (!EMAIL_RE.test(user)) throw new Error('Eso no parece una dirección de correo.');
    const gmail = /@(gmail|googlemail)\.com$/i.test(user);
    const host = await ask('Servidor de salida (SMTP)', gmail ? 'smtp.gmail.com' : `smtp.${user.split('@')[1]}`);
    const port = await ask('Puerto', '587');
    if (host === 'smtp.gmail.com') console.log('Google pide una contraseña de aplicación, no la normal: https://myaccount.google.com/apppasswords');
    process.stdout.write('Contraseña (no se ve al escribir): ');
    hidden = true;
    const password = (await rl.question('')).trim();
    hidden = false;
    process.stdout.write('\nEnviando la prueba…\n');
    const values = { SMTP_HOST: host, SMTP_PORT: port, SMTP_USER: user, SMTP_PASSWORD: password, MAIL_FROM: user };
    Object.assign(process.env, values);
    await send(user);
    fs.writeFileSync(ENV_FILE, mergeEnv(fs.existsSync(ENV_FILE) ? fs.readFileSync(ENV_FILE, 'utf8') : '', values), { mode: 0o600 });
    console.log(`✔ Guardado en ${ENV_FILE}, que no se sube al repositorio. Reinicia la app. En Easypanel, pon esas mismas variables en «Environment».`);
  } finally {
    rl.close();
  }
}

if (/correo\.[jt]s$/.test(process.argv[1] ?? '')) {
  const [cmd, to = ''] = process.argv.slice(2);
  loadEnvFile(ENV_FILE);
  (cmd === 'conectar' ? connect() : cmd === 'probar' ? send(to) : Promise.reject(new Error('Uso: npm run correo -- conectar | probar <dirección>'))).catch((err: unknown) => {
    console.error(`✖ ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  });
}

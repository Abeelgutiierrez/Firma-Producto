// ¿Se puede entregar? Prueba de verdad cada pieza de esta instalación y dice qué falta. Guía: docs/despliegue.md.
//   npm run listo -- [correo]      → con una dirección, además manda allí un correo de prueba
// En la imagen Docker: node dist/scripts/listo.js [correo]
// No cambia nada de lo guardado. Sale con error si algo falla o falta.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { perfil } from '../negocio/perfil.js';
import { approvalNote, draftReason, hasOperator } from '../src/catalogue/legal.js';
import { loadEnvFile, readConfig } from '../src/config.js';
import type { Config } from '../src/config.js';
import { mailerFor, testMessage } from '../src/domain/mailer.js';
import { AlertHub } from '../src/ops/alerts.js';
import { S3Store } from '../src/ops/s3.js';
import { Writer } from '../src/pdf/pdf.js';
import { checkProfile } from '../src/profile/check.js';
import { stampPdf, verifyStampedPdf } from '../src/stamp/pdf-stamp.js';
import { HttpTsa } from '../src/stamp/rfc3161.js';
import { openStore } from '../src/storage/open-store.js';
import { hasRetention } from '../src/storage/retention.js';
import { studioGaps } from '../src/views/panel-studio.js';

/** Lo que va bien se cuenta con un texto; lo que falta, con un Missing; lo que falla, con cualquier otro error. */
class Missing extends Error {}
const need = (ok: unknown, text: string): void => { if (!ok) throw new Missing(text); };

async function mail(config: Config, to: string | undefined): Promise<string> {
  const mailer = mailerFor(config);
  need(mailer.live, 'sin conectar: no sale ninguno (docs/correos.md).');
  if (to) {
    const r = await mailer.send({ to, ...testMessage() });
    if (r.status !== 'enviado') throw new Error(r.error ?? 'esa dirección es de ejemplo: no se le manda nada.');
    return `enviado uno de prueba a ${to} con ${mailer.provider}. Mira que haya llegado.`;
  }
  await mailer.check();
  return `${mailer.provider} acepta la conexión y la clave. Para mandar uno: npm run listo -- tu@correo`;
}

async function stamp(config: Config): Promise<string> {
  need(config.tsa.url, 'sin TSA_URL: los consentimientos no llevan sello (docs/sello-de-tiempo.md).');
  const w = await Writer.create({ title: 'Prueba', author: 'ANAX Firma', lang: 'es', date: new Date(), keywords: [], accent: '#1f1f24' });
  w.soft('Documento de prueba. No contiene ningún dato personal.');
  const original = await w.finish('Prueba', (n, total) => `${n} de ${total}`);
  const check = verifyStampedPdf(await stampPdf(original, new HttpTsa(config.tsa)), original);
  if (!check.ok) throw new Error(check.reason);
  need(config.tsa.trust.length, `sella ${check.authority}, pero falta TSA_TRUST para aceptar solo a esa autoridad.`);
  return `sella ${check.authority}.`;
}

/** Sube un fichero pequeño, lo baja, lo compara y lo quita. */
async function backups(config: Config): Promise<string> {
  need(config.backup.keys, 'sin BACKUP_KEYS: no se hacen (docs/copias.md).');
  need(config.backup.s3, 'se hacen, pero no salen del servidor: faltan las variables BACKUP_S3_*.');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'listo-'));
  try {
    const [up, down, name] = [path.join(dir, 'sube'), path.join(dir, 'baja'), `prueba-${Date.now()}.txt`];
    fs.writeFileSync(up, 'Prueba del almacén de copias de ANAX Firma.');
    const s3 = new S3Store(config.backup.s3 as NonNullable<Config['backup']['s3']>, 15000);
    await s3.put(name, up);
    try { await s3.get(name, down); } finally { await s3.remove(name); }
    if (!fs.readFileSync(down).equals(fs.readFileSync(up))) throw new Error('el almacén no devuelve lo mismo que se subió.');
    return 'el almacén externo guarda y devuelve bien.';
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function studios(config: Config): Promise<string> {
  const { db, store } = await openStore({ ...config, backup: { ...config.backup, keys: '' } });
  try {
    const list = await store.listStudios();
    need(list.length, 'la base responde, pero no hay ningún estudio dado de alta (docs/estudios.md).');
    const gaps = list.map((s) => ({ name: s.name, gaps: studioGaps(s) })).filter((x) => x.gaps.length);
    need((await store.anaxUsers()).some((u) => u.active), 'no hay ninguna cuenta de ANAX para entrar en /anax: node dist/scripts/anax.js alta (docs/estudios.md).');
    need(!gaps.length, `faltan datos en Ajustes. ${gaps.map((g) => `${g.name}: ${g.gaps.join(', ')}`).join('. ')}.`);
    return `${list.map((s) => s.name).join(', ')}, con todos sus datos.`;
  } finally {
    await db.close();
  }
}

async function main(): Promise<void> {
  loadEnvFile(path.resolve(process.cwd(), '.env'));
  const config = readConfig();
  const to = process.argv[2];
  const checks: Array<[name: string, run: () => string | Promise<string>]> = [
    ['Perfil del negocio', () => {
      const { errors } = checkProfile(perfil, config.brandDir);
      if (errors.length) throw new Error(errors.join(' '));
      return perfil.brand.name;
    }],
    ['Textos legales', () => { const draft = draftReason(perfil); need(!draft, draft ?? ''); return `${perfil.textsReview ? approvalNote(perfil.textsReview) : ''}.`; }],
    ['Base y estudio', () => studios(config)],
    ['Dirección pública', () => { need(config.publicUrl.startsWith('https://'), 'PUBLIC_URL tiene que ser la dirección definitiva, con https://'); return config.publicUrl; }],
    ['Correos', () => mail(config, to)],
    ['Sello de tiempo', () => stamp(config)],
    ['Copias de seguridad', () => backups(config)],
    ['Avisos de errores', () => {
      need(new AlertHub({ email: config.alertEmail, webhookUrl: config.alertWebhookUrl, environment: '' }, mailerFor(config), () => {}).configured, 'nadie los recibe: pon ALERT_EMAIL o ALERT_WEBHOOK_URL (docs/operacion.md).');
      return 'configurados. Para recibir uno: npm run alerta -- prueba';
    }],
    ['Plazos de borrado', () => { need(hasRetention(config.retention), 'sin RETENTION: no se borra nada por plazo (docs/conservacion.md).'); return 'puestos.'; }],
    ['Datos de ANAX', () => { need(hasOperator(config.operator), 'faltan OPERATOR_NAME, OPERATOR_NIF u OPERATOR_EMAIL.'); return config.operator.name; }],
    ['Modo demo', () => { need(!config.demo, 'encendido: con clientes reales, DEMO_DATA=false.'); return 'apagado.'; }],
  ];
  const results = await Promise.all(checks.map(async ([name, run]) => {
    try {
      return { mark: '✔', line: `${name}: ${await run()}` };
    } catch (err) {
      return { mark: err instanceof Missing ? '○' : '✖', line: `${name}: ${err instanceof Error ? err.message : String(err)}` };
    }
  }));
  const count = (mark: string): number => results.filter((r) => r.mark === mark).length;
  console.log(`\n${results.map((r) => `  ${r.mark} ${r.line}`).join('\n')}\n`);
  if (count('✔') === results.length) console.log('  ✔ Listo para clientes reales.\n');
  else {
    console.log(`  Todavía no: ${count('○')} por completar (○) y ${count('✖')} con fallo (✖).\n`);
    process.exitCode = 1;
  }
}

main().catch((err: unknown) => {
  console.error(`✖ ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});

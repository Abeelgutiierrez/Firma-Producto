// Sello de tiempo (AF-36). Guía: docs/sello-de-tiempo.md.
//   npm run sello -- probar       → sella un documento de prueba con TSA_URL y dice quién lo ha sellado
//   npm run sello -- estado       → cuántos consentimientos están sellados, en cola o con error
//   npm run sello -- reintentar   → vuelve a poner en cola los que han fallado
// En la imagen Docker: node dist/scripts/sello.js <orden>
import path from 'node:path';
import { loadEnvFile, readConfig } from '../src/config.js';
import { Writer } from '../src/pdf/pdf.js';
import { stampPdf, verifyStampedPdf } from '../src/stamp/pdf-stamp.js';
import { HttpTsa } from '../src/stamp/rfc3161.js';
import { openStore } from '../src/storage/open-store.js';

async function probe(tsa: ReturnType<typeof readConfig>['tsa']): Promise<void> {
  const now = new Date();
  const w = await Writer.create({ title: 'Documento de prueba', author: 'ANAX Firma', lang: 'es', date: now, keywords: [], accent: '#1f1f24' });
  w.soft('Documento de prueba para comprobar el sello de tiempo. No contiene ningún dato personal.');
  const original = await w.finish('Documento de prueba', (n, total) => `${n} de ${total}`);
  const started = Date.now();
  const file = await stampPdf(original, new HttpTsa(tsa));
  const check = verifyStampedPdf(file, original);
  if (!check.ok) throw new Error(check.reason);
  const { authority, time, policy, chain } = check;
  const drift = Math.round((Date.parse(time) - now.getTime()) / 1000);
  console.log(`✔ Sellado en ${((Date.now() - started) / 1000).toFixed(1)} s por: ${authority}
  Hora del sello: ${time}${Math.abs(drift) > 60 ? `  ⚠ el reloj de este servidor se desvía ${drift} s` : ''}
  Política: ${policy}
  Certificados del sello, desde el que firma (SHA-256):
${chain.map((f) => `    ${f}`).join('\n')}
  Para aceptar solo a esta autoridad: TSA_TRUST=${chain.at(-1)}
  Que un sello valga por sí mismo (eIDAS, art. 41.2) depende de que esa autoridad sea un prestador cualificado:
  búscala en la lista de confianza de la UE, https://eidas.ec.europa.eu/efda/trust-services/browse/eidas/tls`);
}

async function main(): Promise<void> {
  const [cmd] = process.argv.slice(2);
  loadEnvFile(path.resolve(process.cwd(), '.env'));
  const config = readConfig();
  if (cmd === 'probar') {
    if (!config.tsa.url) throw new Error('Falta TSA_URL: la dirección de la autoridad de sellado (docs/sello-de-tiempo.md).');
    return probe(config.tsa);
  }
  if (cmd !== 'estado' && cmd !== 'reintentar') throw new Error('Uso: npm run sello -- probar | estado | reintentar');
  const { db, store } = await openStore(config);
  try {
    if (cmd === 'reintentar') console.log(`✔ ${await store.retryStamps(new Date())} en cola otra vez: el servidor los pedirá en unos minutos.`);
    const n = await store.stampCounts();
    console.log(`Sellados: ${n.sellado}. En cola: ${n.pendiente}. Con error: ${n.error}. Sin pedir: ${n.sin_pedir}.${config.tsa.url ? '' : '  (TSA_URL está vacía: no se pide ningún sello)'}`);
  } finally {
    await db.close();
  }
}

main().catch((err: unknown) => {
  console.error(`✖ ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});

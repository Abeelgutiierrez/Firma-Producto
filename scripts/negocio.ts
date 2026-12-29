// El perfil del negocio (negocio/perfil.ts). Guía: negocio/LEEME.md.
//   npm run negocio                        → lo comprueba y resume lo que ofrece
//   npm run negocio -- textos [carpeta]    → todo lo que se lee y se firma, en un documento por idioma, para el asesor
//   npm run negocio -- muestras [carpeta]  → un PDF de cada documento, servicio e idioma, con datos ficticios
// Sin carpeta, en data/negocio/ (no se sube al repositorio). Ninguna orden toca la base de datos.
import fs from 'node:fs';
import path from 'node:path';
import { perfil } from '../negocio/perfil.js';
import { approvalNote, draftReason, hasOperator, LEGAL_UPDATED, studioNotice, studioPrivacy } from '../src/catalogue/legal.js';
import { loadEnvFile, readConfig } from '../src/config.js';
import type { Config } from '../src/config.js';
import { printLogo } from '../src/domain/brand.js';
import { buildRecord, validateConsent } from '../src/domain/consents.js';
import { hashOf, recordText } from '../src/domain/record.js';
import { signableTexts, textsVersion } from '../src/domain/texts.js';
import type { Product } from '../src/domain/types.js';
import { todayIso } from '../src/domain/util.js';
import { buildConsentPdf } from '../src/pdf/consent-pdf.js';
import { buildPaperForm } from '../src/pdf/paper-pdf.js';
import { buildReceiptPdf } from '../src/pdf/receipt-pdf.js';
import { assertProfile, checkProfile } from '../src/profile/check.js';
import { tr } from '../src/profile/types.js';
import type { BusinessProfile, Lang } from '../src/profile/types.js';
import { birthIn, demoStudio, fakeDni, fakeSignature, fieldAnswers, healthAnswers } from './seed.js';

const LANG_NAMES: Record<Lang, string> = { es: 'castellano', ca: 'catalán' };

function summary(profile: BusinessProfile, brandDir: string): boolean {
  const { errors, warnings } = checkProfile(profile, brandDir);
  const draft = errors.length ? null : draftReason(profile);
  if (draft) warnings.push(draft);
  console.log(`\n  ${profile.brand.name} (perfil «${profile.id}»)`);
  console.log(`  Idiomas: ${profile.languages.map((l) => LANG_NAMES[l]).join(' y ')}. ${profile.singleStudio ? `Un solo estudio: /s/${profile.singleStudio}` : 'Varios estudios.'}`);
  for (const s of profile.services) {
    console.log(`  - ${tr(s.label, 'es')}: ${s.minAge ? `desde ${s.minAge} años` : 'sin edad mínima'}, ${s.health.length} preguntas de salud, ${s.information.length + profile.consent.sections.length} apartados que leer, ${s.work.products ? 'con productos y lotes' : 'sin productos'}`);
  }
  console.log(`  Versión de los textos: ${errors.length ? '—' : textsVersion(profile)}${!errors.length && !draft && profile.textsReview ? `, ${approvalNote(profile.textsReview)}` : ''}\n`);
  for (const w of warnings) console.log(`  ⚠ ${w}`);
  for (const e of errors) console.log(`  ✖ ${e}`);
  console.log(errors.length ? `\n  ${errors.length} error(es): la app no arranca hasta corregirlos.\n` : `  ✔ Todo en orden${warnings.length ? `, con ${warnings.length} aviso(s)` : ''}.\n`);
  return !errors.length;
}

/** Documento con los textos de un idioma. Entre corchetes, lo que cada estudio pone en Ajustes. */
function legalReview(profile: BusinessProfile, config: Config, lang: Lang): string {
  const studio = demoStudio({
    slug: 'estudio', name: '[nombre del estudio]', legalName: '[titular]', cif: '[NIF]', authorization: '[n.º de autorización sanitaria]', color: '#000000',
    address: '[dirección]', city: '[población]', phone: '[teléfono]', email: '[correo]', artists: [], services: profile.services.map((s) => s.key),
  });
  const operator = hasOperator(config.operator) ? config.operator : { name: '[empresa del programa]', nif: '[NIF]', address: '[dirección]', email: '[correo]' };
  const sections = (list: Array<{ titulo: string; texto: string }>, level = '####'): string => list.map((s) => `${level} ${s.titulo}\n\n${s.texto}\n`).join('\n');
  const version = textsVersion(profile);
  const draft = draftReason(profile);
  const out = [`# Textos para revisar: ${profile.brand.name}, en ${LANG_NAMES[lang]}`,
    draft
      ? `**Borrador.** ${draft} Es una propuesta basada en la norma, no un dictamen, y no se usará con clientes reales hasta tener el visto bueno. Para darlo, basta con contestar que la versión \`${version}\` está bien.`
      : `Textos ${profile.textsReview ? approvalNote(profile.textsReview) : ''}.`,
    `Versión de los textos: ${version}. Generado el ${todayIso()} con \`npm run negocio -- textos\`. Avisos legales con fecha ${LEGAL_UPDATED}.`,
    'Entre corchetes, los datos que cada estudio pone en Ajustes. Para corregir un texto, indica el servicio y el título del apartado.'];
  for (const [i, s] of profile.services.entries()) {
    const t = signableTexts(profile, studio, s, lang);
    const own = t.information.slice(0, t.information.length - profile.consent.sections.length);
    if (!i) {
      out.push('## Lo que se firma en todos los servicios', '### Apartados comunes', sections(t.information.slice(own.length)), '### Si tiene menos de 18 años', sections([t.minors]),
        '### Declaraciones', t.declarations.map((d) => `- ${d}`).join('\n'), '### Casillas',
        [`- Obligatoria: ${t.read}`, `- Obligatoria (datos de salud): ${t.privacy}`, ...(profile.options.marketing ? [`- Voluntaria: ${t.marketing}`] : []), ...(profile.options.images ? [`- Voluntaria: ${t.images}`] : [])].join('\n'));
    }
    out.push(`## ${tr(s.label, lang)}`, `${tr(s.summary, lang)}. ${s.minAge ? `Edad mínima: ${s.minAge} años.` : 'Sin edad mínima.'}`,
      '### Preguntas de salud', s.health.map((h) => `- ${tr(h.label, lang)}${h.level === 'informe' ? ' (con «Sí», pide informe médico)' : ''}${h.staffNote ? `\n  - Aviso al equipo: ${h.staffNote}` : ''}`).join('\n'),
      '### Información', sections(own),
      '### Lo que comprueba el equipo antes de empezar', s.staffChecks.map((c) => `- ${c.label}`).join('\n') || '- Nada más que la identidad y la salud.');
  }
  out.push('## Avisos legales de la página', '### Privacidad', sections(studioPrivacy(profile, studio, operator, lang)), '### Aviso legal', sections(studioNotice(studio, operator, lang)));
  return `${out.join('\n\n')}\n`;
}

async function samples(profile: BusinessProfile, brandDir: string, dir: string): Promise<number> {
  const studio = demoStudio({
    slug: profile.singleStudio ?? 'estudio-de-ejemplo', name: profile.singleStudio ? profile.brand.name : 'Estudio de Ejemplo', legalName: 'Titular Ficticio, S.L.', cif: 'B00000000',
    authorization: 'PROVA-0001/2026', color: profile.brand.theme.colors.brand, address: 'Carrer de l’Exemple, 12', city: '08700 Igualada', phone: '938 00 00 00', email: 'hola@demo.example',
    artists: ['Artista Ficticio'], services: profile.services.map((s) => s.key),
  });
  const look = { accent: studio.color, logo: printLogo(profile, studio, brandDir) };
  const now = new Date();
  let n = 0;
  const save = (name: string, bytes: Buffer): void => { fs.writeFileSync(path.join(dir, name), bytes); n++; };
  for (const service of profile.services) {
    for (const lang of profile.languages) {
      const yes = service.health.slice(0, 2).map((h) => h.key);
      const result = validateConsent(profile, studio, {
        lang, firstName: 'Ona', lastName: 'Exemple Fictici', documentType: 'dni', document: fakeDni(4321), birthDate: birthIn(-30, 34), email: 'ona@persona.example', phone: '600 000 000',
        address: 'Carrer Fals, 1', service: service.key, zone: tr(service.zone.hint, lang).slice(0, 100), description: tr(service.description.hint, lang).slice(0, 200), artist: studio.artists[0],
        fields: fieldAnswers(service.fields), health: healthAnswers(service, yes), details: Object.fromEntries(yes.map((k) => [k, 'Explicación ficticia'])),
        checks: { read: true, privacy: true, marketing: false, images: false }, signature: fakeSignature(7),
      }, now);
      if ('errors' in result) throw new Error(`La muestra de ${service.key} no vale: ${JSON.stringify(result.errors)}`);
      const record = buildRecord(profile, studio, result.form, 'cs_0000000000ff', { ip: '192.0.2.1', userAgent: 'Navegador de ejemplo', now });
      const cells = { brand: 'Marca Ficticia', name: 'Producto ficticio', lot: 'L-0001', expiry: '2099-12-31', registration: '0000-PE' };
      const { products, fields } = service.work;
      const product: Product = { brand: '', name: '', lot: '', expiry: '', registration: '', ...(products ? Object.fromEntries(Object.keys(products.columns).map((c) => [c, cells[c as keyof typeof cells]])) : {}) };
      const answers = fieldAnswers(fields);
      const session = {
        consentId: record.id, session: 1, version: 1, date: todayIso(now), applicator: 'Artista Ficticio', products: products ? [product] : [], notes: '', createdAt: now.toISOString(), createdBy: 'Artista Ficticio',
        fields: fields.filter((f) => answers[f.key]).map((f) => ({ clave: f.key, pregunta: tr(f.label, lang), respuesta: tr(f.options?.find((o) => o.value === answers[f.key])?.label ?? { es: 'Dato de ejemplo' }, lang) })),
      };
      save(`${service.key}-${lang}-consentimiento.pdf`, await buildConsentPdf(record, hashOf(recordText(record)), look));
      save(`${service.key}-${lang}-justificante.pdf`, await buildReceiptPdf({ record, studio, session, products }, look));
      save(`${service.key}-${lang}-en-papel.pdf`, await buildPaperForm(profile, studio, service, lang, look));
    }
  }
  return n;
}

async function main(): Promise<void> {
  const [cmd, folder] = process.argv.slice(2);
  loadEnvFile(path.resolve(process.cwd(), '.env'));
  const config = readConfig();
  if (!cmd || cmd === 'comprobar') {
    if (!summary(perfil, config.brandDir)) process.exitCode = 1;
    return;
  }
  if (cmd !== 'textos' && cmd !== 'muestras') throw new Error('Uso: npm run negocio [-- textos [carpeta] | muestras [carpeta]]');
  const profile = assertProfile(perfil, config.brandDir);
  const dir = path.resolve(folder ?? path.join(config.dataDir, 'negocio'));
  fs.mkdirSync(dir, { recursive: true });
  if (cmd === 'textos') {
    for (const lang of profile.languages) {
      const file = path.join(dir, `textos-${profile.id}-${lang}.md`);
      fs.writeFileSync(file, legalReview(profile, config, lang));
      console.log(`✔ ${file}`);
    }
  } else {
    console.log(`✔ ${await samples(profile, config.brandDir, dir)} documentos de ejemplo en ${dir}`);
  }
}

main().catch((err: unknown) => {
  console.error(`✖ ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});

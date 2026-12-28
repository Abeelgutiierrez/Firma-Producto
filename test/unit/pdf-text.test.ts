// AF-27, AF-39 · Lo que dicen los PDF: el consentimiento, el justificante y el formulario en papel. Solo datos ficticios.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { buildRecord, validateConsent } from '../../src/domain/consents.js';
import { hashOf, recordText } from '../../src/domain/record.js';
import type { SignedRecord } from '../../src/domain/record.js';
import type { WorkSession } from '../../src/domain/types.js';
import { buildConsentPdf } from '../../src/pdf/consent-pdf.js';
import { buildPaperForm } from '../../src/pdf/paper-pdf.js';
import { clean } from '../../src/pdf/pdf.js';
import { buildReceiptPdf } from '../../src/pdf/receipt-pdf.js';
import { accept, minorBody, TEST_PROFILE, testService, testStudio, validBody, yesTo } from '../helpers.js';
import type { Body } from '../helpers.js';
import { pdfPages, pdfText } from '../pdf.js';

const CATALAN = 'Autoritzo el tractament de les meves dades: àèéíïòóúüç ÀÈÉÍÏÒÓÚÜÇ, col·legi, il·lusió, Lleida';
const LOOK = { accent: '#224466', logo: null };
const NOW = new Date('2026-07-01T10:00:00Z');
const studio = testStudio();

function recordFor(body: Body): SignedRecord {
  const v = validateConsent(TEST_PROFILE, studio, body, NOW);
  assert.ok('form' in v, JSON.stringify(v));
  return buildRecord(TEST_PROFILE, studio, v.form, 'cs_00aa11bb22cc', { ip: '192.0.2.10', userAgent: 'Navegador de prueba', now: NOW });
}
const consentPdf = (record: SignedRecord): Promise<Buffer> => buildConsentPdf(record, hashOf(recordText(record)), LOOK);
const session = (over: Partial<WorkSession> = {}): Omit<WorkSession, 'document'> => ({
  consentId: 'cs_00aa11bb22cc', session: 1, version: 1, date: '2026-07-01', applicator: 'Artista Dos',
  products: [{ brand: 'Marca Ficticia', name: 'Negro', lot: 'L-77', expiry: '2028-01-31', registration: '901-PE' }],
  fields: [{ clave: 'agujas', pregunta: 'Agujas', respuesta: '3RL' }], notes: 'Nota interna del equipo', createdAt: NOW.toISOString(), createdBy: 'Persona del Equipo', ...over,
});

describe('texto del PDF en catalán (AF-27)', () => {
  it('conserva todas las letras catalanas', () => {
    assert.equal(clean(CATALAN), CATALAN);
  });

  it('la ŀ precompuesta y las letras descompuestas se escriben bien', () => {
    assert.equal(clean('coŀlegi Ŀ'), 'col·legi L·');
    assert.equal(clean('a\u0300 c\u0327'), 'à ç', 'acentos combinados (NFD) → NFC');
  });

  it('Helvetica estándar dibuja el texto sin errores', async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    assert.doesNotThrow(() => doc.addPage().drawText(clean(CATALAN), { font, size: 10 }));
  });

  it('lo que no cabe en WinAnsi se sustituye en vez de romper el PDF', () => {
    assert.equal(clean('Ωmega ✓'), '?mega ');
    assert.equal(clean('Łódź'), 'Lódz');
  });
});

describe('el PDF del consentimiento (AF-35)', () => {
  it('lleva todo lo firmado y la huella de la copia', async () => {
    const record = recordFor(validBody({ ...yesTo({ alergias: 'Al látex, me salen ronchas' }), ...accept({ images: true }) }));
    const text = await pdfText(await consentPdf(record));
    for (const part of [
      'Consentimiento informado para tatuaje', 'Titular Ficticia, S.L., B99999999', 'N.º de autorización: AUT-0000/2026', 'CS-00AA11BB22CC', '01/07/2026 12:00:00 (UTC+02:00)',
      'Ana Prueba Ficticia', '12345678Z', 'Artista Uno', 'Antebrazo', 'Línea fina', 'Pequeño', '¿Tienes alguna alergia?', 'Al látex, me salen ronchas',
      'Apartado «riesgos»', 'Autorizo a Estudio de Prueba a hacerme el servicio.', '192.0.2.10', hashOf(recordText(record)),
    ]) assert.ok(text.includes(part), `falta «${part}»`);
    assert.equal(record.declaraciones.find((d) => d.clave === 'promociones')?.aceptada, false);
    assert.match(text, /No acept/, 'lo que no aceptó también se ve');
  });

  it('el de un menor lleva los datos y la firma de quien le representa', async () => {
    const text = await pdfText(await consentPdf(recordFor(minorBody(15, { maturityCert: true }))));
    for (const part of ['Madre, padre o tutor legal', 'Tutora Ficticia', '87654321X', 'Madre', 'Declara que lo aporta', 'Si tienes menos de 18 años']) assert.ok(text.includes(part), `falta «${part}»`);
  });

  it('lo mismo firmado produce siempre los mismos bytes', async () => {
    const record = recordFor(validBody());
    assert.deepEqual(await consentPdf(record), await consentPdf(JSON.parse(recordText(record)) as SignedRecord));
  });

  it('tiene título, idioma y autor, y aguanta textos larguísimos', async () => {
    const record = recordFor(validBody({ lang: 'ca', description: 'Paraulamoltllargasenseespais'.repeat(20), zone: 'x'.repeat(120) }));
    const bytes = await consentPdf(record);
    const doc = await PDFDocument.load(bytes, { updateMetadata: false });
    assert.match(doc.getTitle() ?? '', /^Consentiment informat per a tatuatge\. Ana Prueba Ficticia$/);
    assert.equal(doc.getAuthor(), 'Estudio de Prueba');
    assert.match(bytes.toString('latin1'), /\/Lang \(ca\)/);
    assert.ok(!(await pdfText(bytes)).includes('[ca] [ca]'));
  });
});

describe('el justificante (AF-39)', () => {
  it('dice quién, qué, dónde, cuándo y con qué productos, y los cuidados; nada de salud ni notas internas', async () => {
    const record = recordFor(validBody(yesTo({ alergias: 'Al látex, me salen ronchas' })));
    const text = await pdfText(await buildReceiptPdf({ record, studio, session: session(), products: testService().work.products }, LOOK));
    for (const part of [
      'Titular Ficticia, S.L., B99999999', 'AUT-0000/2026', 'CS-00AA11BB22CC/1', 'Ana Prueba Ficticia', '12345678Z', 'Artista Dos', '01/07/2026', 'Antebrazo',
      'Tintas utilizadas', 'Marca Ficticia', 'L-77', '31/01/2028', '901-PE', '3RL', 'Texto de prueba de cuidados',
    ]) assert.ok(text.includes(part), `falta «${part}»`);
    for (const secret of ['látex', 'alergia', 'Nota interna', '192.0.2.10', 'ana@persona.example']) assert.ok(!text.includes(secret), `sobra «${secret}»`);
  });

  it('una corrección dice que sustituye al anterior', async () => {
    const text = await pdfText(await buildReceiptPdf({ record: recordFor(validBody()), studio, session: session({ version: 2 }), products: testService().work.products }, LOOK));
    assert.ok(text.includes('CS-00AA11BB22CC/1.2'));
    assert.match(text, /sustituye/i);
  });
});

describe('el formulario en papel (AF-39)', () => {
  it('lleva los mismos textos que el de la pantalla, con huecos para escribir, y el justificante en blanco', async () => {
    for (const service of TEST_PROFILE.services) {
      for (const lang of TEST_PROFILE.languages) {
        const pages = await pdfPages(await buildPaperForm(TEST_PROFILE, studio, service, lang, LOOK));
        const text = pages.join(' ');
        for (const h of service.health) assert.ok(text.includes(h.label[lang] ?? ''), `${service.key} ${lang}: ${h.key}`);
        assert.ok(text.includes(lang === 'ca' ? 'Consento que Estudio de Prueba tracti' : 'Consiento que Estudio de Prueba trate'));
        assert.ok(!/\{\w+\}/.test(text), 'sin huecos del perfil por rellenar');
        assert.ok(pages.at(-1)?.includes('AUT-0000/2026'), 'la última hoja es el justificante, con la autorización');
      }
    }
  });

  it('un servicio solo para mayores no habla de menores', async () => {
    const at = async (key: string): Promise<string> => {
      const service = TEST_PROFILE.services.find((s) => s.key === key);
      assert.ok(service, key);
      return pdfText(await buildPaperForm(TEST_PROFILE, studio, service, 'es', LOOK));
    };
    assert.ok((await at('tatuaje')).includes('Solo si tienes menos de 18 años o tiene que firmar tu representante legal.'));
    const adults = await at('laser');
    assert.ok(adults.includes('Solo si tiene que firmar tu representante legal.') && !adults.includes('menos de 18'));
  });
});

// Formulario en papel (AF-39): los mismos textos que en la pantalla, con huecos para rellenar a mano. Es para quien no
// puede firmar en la pantalla y para cuando se va la luz o la conexión. La última hoja es el justificante en blanco.
import { letterhead, studioRecord } from '../domain/record.js';
import { signableTexts, textsVersion } from '../domain/texts.js';
import type { Studio } from '../domain/types.js';
import { dict } from '../i18n/index.js';
import { PRODUCT_COLUMNS, tr } from '../profile/types.js';
import type { BusinessProfile, Field, Lang, ServiceDefinition } from '../profile/types.js';
import type { PdfLook } from './consent-pdf.js';
import { Writer } from './pdf.js';

function fillIn(w: Writer, fields: Field[], lang: Lang): void {
  const written = fields.filter((f) => f.type !== 'opciones');
  for (const f of fields.filter((x) => x.type === 'opciones')) w.choose(tr(f.label, lang), (f.options ?? []).map((o) => tr(o.label, lang)));
  if (written.length) w.blanks(written.map((f) => tr(f.label, lang)));
}

export async function buildPaperForm(profile: BusinessProfile, studio: Studio, service: ServiceDefinition, lang: Lang, look: PdfLook): Promise<Buffer> {
  const d = dict(lang);
  const t = d.pdf;
  const { paper } = t;
  const texts = signableTexts(profile, studio, service, lang);
  const version = textsVersion(profile);
  const title = t.title(tr(service.label, lang).toLocaleLowerCase(lang));
  const optional = (label: string): string => `${label} (${paper.optional})`;
  const w = await Writer.create({ title: `${title}. ${paper.name}`, author: studio.name, lang, date: new Date(), keywords: [service.key, lang, version], accent: look.accent });
  const head = { logo: look.logo, name: studio.name, lines: [...(look.logo ? [studio.name] : []), ...letterhead(studioRecord(studio), t.authorization)] };
  await w.header({ ...head, title, reference: paper.lead });

  w.heading(t.person).blanks([
    t.fullName, `${t.document} (${[t.documentTypes.dni, t.documentTypes.nie, t.documentTypes.otro.toLocaleLowerCase(lang)].join(', ')})`, t.birth, t.phone, optional(t.email),
    ...(profile.options.askAddress ? [optional(t.address)] : []),
  ]);
  w.heading(t.service).blanks([t.artist, tr(service.zone.label, lang), tr(service.description.label, lang)]);
  fillIn(w, service.fields, lang);
  if (service.health.length) {
    w.heading(t.health);
    for (const q of service.health) w.ask(tr(q.label, lang), [t.yes, t.no]);
    w.space(4).lines(paper.detail, 3);
  }

  const common = profile.consent.sections.length;
  const own = common ? texts.information.slice(0, -common) : texts.information;
  w.heading(t.information);
  for (const s of own) w.section(s.titulo, s.texto);
  // Los menores solo entran en los servicios que los admiten.
  if (service.minAge < 18) w.section(texts.minors.titulo, texts.minors.texto);
  for (const s of common ? texts.information.slice(-common) : []) w.section(s.titulo, s.texto);

  w.heading(t.declarations).soft(paper.tick, { gap: 6 });
  for (const text of [...texts.declarations, texts.privacy]) w.tick(`${text} (${paper.required})`);
  if (profile.options.marketing) w.tick(optional(texts.marketing));
  if (profile.options.images) w.tick(optional(texts.images));

  w.heading(t.signatures, 170).signHere([t.signedBy, t.signedByGuardian]).blanks([...paper.when]);
  if (service.minAge < 18 || profile.options.supportedAdults) {
    w.heading(paper.guardian, 110).soft(paper.guardianLead(service.minAge < 18, profile.options.supportedAdults), { gap: 6 }).blanks([t.fullName, t.document, t.relation]);
    if (service.minAge < 16) w.tick(paper.maturity);
  }

  // Lo que rellena el equipo va en castellano, como el panel.
  w.heading('Lo rellena el estudio', 220).soft('Antes de empezar, con la persona y su documento delante.', { gap: 6 });
  w.tick('He visto el documento original de quien firma y, si firma alguien más, el suyo y lo que demuestra su relación.');
  w.tick('He repasado con la persona su cuestionario de salud y le he resuelto las dudas.');
  if (service.health.some((q) => q.level === 'informe')) w.tick('Si ha contestado que sí a algo que exige un informe médico, lo he visto por escrito.');
  for (const c of service.staffChecks) w.tick(c.label);
  w.space(4).lines('Por qué se puede hacer o con qué precauciones, si ha contestado que sí a algo', 2);
  w.blanks(['Quién lo ha comprobado', 'Fecha']);

  // Última hoja: el justificante, para fotocopiarla y dársela a la persona.
  const { products, fields } = service.work;
  w.breakPage();
  await w.header({ ...head, title: t.receiptTitle(tr(service.label, lang).toLocaleLowerCase(lang)), reference: t.receiptLead });
  w.heading(t.receiptClient).blanks([t.fullName, t.document]);
  w.heading(t.receiptDone).blanks([t.receiptApplicator, t.receiptDate, tr(service.zone.label, lang), t.receiptSession]);
  if (products) {
    w.heading(tr(products.title, lang), 130);
    w.blankTable(PRODUCT_COLUMNS.filter((c) => products.columns[c]).map((c) => tr(products.columns[c] ?? { es: c }, lang)), 5);
  }
  if (fields.length) fillIn(w.heading(t.receiptMaterials), fields, lang);
  const care = texts.information.find((x) => x.clave === 'cuidados');
  if (care) w.heading(t.receiptCare).section('', care.texto);
  w.space(4).text(t.receiptKeep(products !== null), { bold: true, size: 9 });
  return w.finish(paper.footer(studio.name, version), t.page);
}

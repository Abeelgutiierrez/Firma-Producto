// PDF del consentimiento firmado (AF-35). Sale solo de la copia firmada: se genera una vez, al firmar, y no se rehace.
import type { Logo } from '../domain/brand.js';
import { personName, reference } from '../domain/record.js';
import type { SignedRecord } from '../domain/record.js';
import { fmtDate } from '../domain/util.js';
import { dict } from '../i18n/index.js';
import { Writer } from './pdf.js';

export interface PdfLook {
  /** Color de la marca del estudio. */
  accent: string;
  logo: Logo | null;
}

/** Líneas del membrete: titular, dirección, contacto y autorización. */
export function letterhead(studio: SignedRecord['estudio'], authorizationLabel: string): string[] {
  return [
    studio.nif ? `${studio.titular}, ${studio.nif}` : studio.titular,
    [studio.direccion, studio.poblacion].filter(Boolean).join(', '),
    [studio.telefono, studio.correo].filter(Boolean).join('  '),
    studio.autorizacion ? `${authorizationLabel}: ${studio.autorizacion}` : '',
  ];
}

export async function buildConsentPdf(record: SignedRecord, signHash: string, look: PdfLook): Promise<Buffer> {
  const lang = record.idioma;
  const t = dict(lang).pdf;
  const { estudio, servicio, persona, representante: rep, evidencias: ev } = record;
  const ref = reference(record.id);
  const title = t.title(servicio.nombre.toLocaleLowerCase(lang));
  const w = await Writer.create({
    title: `${title}. ${personName(record)}`, author: estudio.nombre, lang, date: new Date(ev.firmado), keywords: [record.id, signHash], accent: look.accent,
  });
  await w.header({
    logo: look.logo, name: estudio.nombre, lines: [...(look.logo ? [estudio.nombre] : []), ...letterhead(estudio, t.authorization)],
    title, reference: `${t.reference}: ${ref}. ${t.signedAt}: ${ev.hora_local}`,
  });

  w.heading(t.person).fields([
    [t.fullName, personName(record)],
    [`${t.document} (${t.documentTypes[persona.tipo_documento]})`, persona.documento],
    [t.birth, t.birthAge(fmtDate(persona.nacimiento), persona.edad)],
    [t.phone, persona.telefono],
    [t.email, persona.correo],
    [t.address, persona.direccion],
  ]);
  if (rep) {
    w.heading(rep.motivo === 'menor' ? t.guardianMinor : t.guardianSupport).fields([
      [t.fullName, rep.nombre],
      [`${t.document} (${t.documentTypes[rep.tipo_documento]})`, rep.documento],
      [t.relation, rep.relacion],
      ...(rep.motivo === 'menor' ? [[t.maturity, persona.edad < 16 && rep.escrito_madurez ? t.maturityYes : t.maturityNo] as [string, string]] : []),
    ]);
  }
  w.heading(t.service).fields([
    [t.serviceName, servicio.nombre],
    [t.artist, servicio.profesional],
    [servicio.zona.pregunta, servicio.zona.respuesta],
    [servicio.descripcion.pregunta, servicio.descripcion.respuesta],
    ...servicio.datos.map((d) => [d.pregunta, d.respuesta] as [string, string]),
  ]);

  if (record.salud.length) {
    w.heading(t.health);
    for (const h of record.salud) w.answer(h.pregunta, h.respuesta ? t.yes : t.no, h.respuesta, h.detalle);
    w.space(6);
  }

  w.heading(t.information);
  for (const s of record.informacion) w.section(s.titulo, s.texto);

  w.heading(t.declarations);
  for (const d of record.declaraciones) w.check(d.aceptada, d.texto, d.aceptada ? t.accepted : t.notAccepted);

  w.heading(t.signatures, 150).signatures(record.firmas.map((f) => ({
    signature: f.trazo, name: f.nombre, note: `${f.firmante === 'persona' ? t.signedBy : t.signedByGuardian}. ${f.documento}`,
  })));

  w.heading(t.evidence, 150).soft(t.evidenceText).space(4).fields([
    [t.signedAt, `${ev.hora_local} (${ev.zona_horaria})`],
    [t.ip, ev.ip],
    [t.texts, record.version_textos],
    [t.device, ev.dispositivo],
  ]).fields([[t.hash, signHash]], 1);

  return w.finish(t.footer(estudio.nombre, ref), t.page);
}

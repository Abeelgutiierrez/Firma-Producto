// Consentimientos en el panel: lista, ficha completa, comprobación previa y registro de la sesión.
import { artistsFor, serviceLabel, serviceOf, workAnswers } from '../domain/texts.js';
import type { TextSection } from '../domain/texts.js';
import { isBlocked, isBlockedConsent } from '../domain/blocking.js';
import { bodyHtml } from '../domain/body.js';
import { canChange } from '../domain/changes.js';
import type { ChangeName } from '../domain/changes.js';
import type { SignedRecord } from '../domain/record.js';
import { healthYes } from '../domain/record.js';
import type { ReviewPlan } from '../domain/review.js';
import { signatureSvg } from '../domain/signature.js';
import { CONSENT_STATUSES } from '../domain/types.js';
import type { AccessAction, AccessRecord, Client, Consent, ConsentEvent, ConsentStatus, DocumentInfo, Mail, Product, StampState, StatusGroup, WorkSession } from '../domain/types.js';
import { can } from '../domain/users.js';
import { esc, fmtDate, fmtDateTime, todayIso } from '../domain/util.js';
import type { IntegrityReport } from '../domain/verify.js';
import { REGISTRATION_FORMAT, REGISTRATION_NOTICE } from '../domain/work.js';
import type { SessionDraft } from '../domain/work.js';
import { PRODUCT_COLUMNS, tr } from '../profile/types.js';
import type { BusinessProfile } from '../profile/types.js';
import type { Page } from '../storage/store.js';
import { figureOf } from './figure.js';
import { checkbox, errorLine, field, input, refText, seal, select, STATUS_LABELS, statusBadge, textarea } from './layout.js';
import { consentTable, facts, fullName, pager, plural, productDetail, searchBox, value, when } from './panel.js';
import type { FormErrors, FormValues, PanelContext, PanelView } from './panel.js';

const GROUP_LABELS: Record<StatusGroup, string> = { esperando: 'Esperan la comprobación', trabajo: 'Falta registrar alguna sesión' };

export function consentsList({ profile }: PanelContext, d: { page: Page<Consent>; q: string; status: ConsentStatus | StatusGroup | '' }): PanelView {
  const options: Array<[string, string]> = [['', 'Todos los estados'], ...Object.entries(GROUP_LABELS), ...CONSENT_STATUSES.map((s): [string, string] => [s, STATUS_LABELS[s]])];
  const filter = `<label class="sr" for="estado">Estado</label><select id="estado" name="estado">${options.map(([v, label]) => `<option value="${v}"${v === d.status ? ' selected' : ''}>${label}</option>`).join('')}</select>`;
  const filtered = Boolean(d.q || d.status);
  return {
    title: 'Consentimientos', sub: filtered ? plural(d.page.total, 'resultado', 'resultados') : plural(d.page.total, 'consentimiento', 'consentimientos'), card: true,
    content: `${searchBox('/panel/consentimientos', d.q, 'Nombre, documento, zona o profesional', filter)}
${consentTable(profile, d.page.rows, { days: true, empty: filtered ? 'No hay ninguno con esa búsqueda. Prueba con menos letras o quita el estado.' : 'Todavía no ha firmado nadie. Imprime el código QR y déjalo en el mostrador.' })}
${pager(d.page, '/panel/consentimientos', { q: d.q, estado: d.status })}`,
  };
}

// ── Ficha ───────────────────────────────────────────────────────────────────

export interface ConsentDetail {
  consent: Consent;
  client: Client;
  /** null: la copia no se puede leer (la verificación dirá por qué). */
  record: SignedRecord | null;
  events: ConsentEvent[];
  sessions: WorkSession[];
  documents: DocumentInfo[];
  mails: Mail[];
  stamp: StampState | null;
  verify: IntegrityReport | null;
  /** Historial de accesos: solo para el dueño. */
  access: AccessRecord[] | null;
  /** Si ha vuelto con errores uno de los formularios de «Otras cosas que pueden pasar». */
  change?: { name: ChangeName; errors: FormErrors; values: FormValues };
}

const text = (e: ConsentEvent, key: string): string => (typeof e.data[key] === 'string' ? (e.data[key]) : '');

/** Qué ha pasado, en una frase, y el detalle que haya. */
function describe(e: ConsentEvent): { title: string; detail: string[] } {
  const d = e.data;
  switch (e.kind) {
    case 'firmado': return { title: 'Firmado', detail: [] };
    case 'comprobado': return { title: 'Comprobado: se puede empezar', detail: [text(e, 'valoracion_salud') && `Valoración de la salud: ${text(e, 'valoracion_salud')}`, text(e, 'ficha') && `Ficha ${text(e, 'ficha')}`] };
    case 'aplazado': return { title: 'Aplazado', detail: [text(e, 'motivo')] };
    case 'sesion': return {
      title: Number(d.version) > 1 ? `Sesión ${String(d.sesion)} corregida` : `Sesión ${String(d.sesion)} registrada`,
      detail: [text(e, 'correccion') && `Motivo: ${text(e, 'correccion')}`, `${fmtDate(text(e, 'fecha'))}, por ${text(e, 'aplicador')}`],
    };
    case 'sellado': return { title: 'Sello de tiempo', detail: [`${text(e, 'autoridad')}, ${fmtDateTime(text(e, 'momento'))}`] };
    case 'copia_enviada': return { title: `${d.resultado === 'enviado' ? 'Enviado por correo' : 'Correo que no ha salido'}: ${text(e, 'documento')}`, detail: [`${text(e, 'correo')}${d.resultado === 'error' ? '. No ha salido: vuelve a intentarlo' : d.resultado === 'simulado' ? ' (simulado)' : ''}`] };
    case 'copia_descargada': return { title: 'La persona ha abierto su copia', detail: [text(e, 'documento')] };
    case 'revocado': return { title: 'Revocado', detail: [text(e, 'motivo')] };
    case 'anulado': return { title: 'Anulado', detail: [text(e, 'motivo')] };
    case 'imagenes_retiradas': return { title: 'Retira el permiso para publicar imágenes', detail: [text(e, 'retiradas_de') && `Quitadas de: ${text(e, 'retiradas_de')}`] };
    case 'reaccion': return {
      title: 'Reacción adversa',
      detail: [`Empezó el ${fmtDate(text(e, 'aparicion'))}. ${text(e, 'sintomas')}`, text(e, 'producto') && `Producto: ${text(e, 'producto')}`, d.atencion_medica === true ? 'Ha recibido atención médica' : 'Sin atención médica',
        text(e, 'comunicada_a_salut') ? `Comunicada al Departament de Salut el ${fmtDate(text(e, 'comunicada_a_salut'))}` : 'Sin comunicar al Departament de Salut'],
    };
    case 'nota': return { title: 'Nota', detail: [text(e, 'texto')] };
  }
}

const byWhom = (e: ConsentEvent): string => e.userName || (e.kind === 'firmado' || e.kind === 'copia_descargada' ? 'La propia persona' : 'Automático');

function history(events: ConsentEvent[]): string {
  if (!events.length) return '<p class="empty">Todavía no hay nada anotado.</p>';
  return `<ol class="history">${[...events].reverse().map((e) => {
    const { title, detail } = describe(e);
    return `<li><b>${esc(title)}</b><small>${esc(fmtDateTime(e.at))}, ${esc(byWhom(e))}</small>${detail.filter(Boolean).map((x) => `<p>${esc(x)}</p>`).join('')}</li>`;
  }).join('')}</ol>`;
}

const ACCESS_LABELS: Record<AccessAction, string> = {
  ver_consentimiento: 'Abrió la ficha', ver_pdf: 'Vio un documento', descargar_pdf: 'Descargó un documento', editar_anexo: 'Editó el anexo de tintas',
  verificar_integridad: 'Comprobó que no se ha cambiado', ver_cliente: 'Abrió la ficha del cliente', enviar_correo: 'Envió un correo', ver_correo: 'Abrió un correo',
  descarga_cliente: 'Descargó su copia', cambiar_contrasena: 'Cambió su contraseña', restablecer_contrasena: 'Restableció su contraseña', baja_comercial: 'Baja de las promociones',
  comprobar: 'Hizo la comprobación previa', registrar_sesion: 'Registró una sesión', cambiar_estado: 'Anotó un cambio', descargar_expediente: 'Descargó el expediente',
  ver_registro: 'Consultó el libro de registro', descargar_registro: 'Descargó el libro de registro', corregir_cliente: 'Corrigió la ficha',
  exportar_cliente: 'Descargó sus datos', bloquear_cliente: 'Bloqueó la ficha', suprimir_cliente: 'Borró la ficha',
};

/** Quién ha visto qué (AF-22). Solo lo ve el dueño. */
export function accessHistory(list: AccessRecord[]): string {
  const who = (e: AccessRecord): string => e.userName ?? (e.action === 'descarga_cliente' || e.action === 'baja_comercial' ? 'La propia persona' : 'Automático');
  return `<details><summary>Quién lo ha consultado (${list.length})</summary>${list.length
    ? `<ol class="history">${list.map((e) => `<li><b>${esc(ACCESS_LABELS[e.action])}</b><small>${esc(fmtDateTime(e.at))}, ${esc(who(e))}${e.ip ? `, desde ${esc(e.ip)}` : ''}</small></li>`).join('')}</ol>`
    : '<p class="empty">Nadie todavía.</p>'}</details>`;
}

/** Firmado, comprobado y terminado, con su fecha y quién. */
function journey(c: Consent, events: ConsentEvent[]): string {
  const last = (kind: ConsentEvent['kind']): ConsentEvent | undefined => events.findLast((e) => e.kind === kind);
  const checked = c.status === 'aplazado' || c.status === 'pendiente' ? undefined : last('comprobado');
  const work = last('sesion');
  const by = (e: ConsentEvent): string => `${when(e.at)}${e.userName ? `, ${e.userName}` : ''}`;
  if (c.status === 'revocado' || c.status === 'anulado') {
    const e = last(c.status);
    return `<div class="journey stopped">${statusBadge(c.status)}<p>${esc([e ? by(e) : '', e ? text(e, 'motivo') : ''].filter(Boolean).join('. '))}</p></div>`;
  }
  const step = (e: ConsentEvent): string => `<span class="whole">${esc(when(e.at))}</span>${e.userName ? `, ${esc(e.userName)}` : ''}`;
  const done = { pendiente: 1, aplazado: 1, listo: 2, en_curso: 2, terminado: 3 }[c.status];
  const item = (n: number, label: string, detail: string): string => `<li class="${n <= done ? 'on' : n === 3 && c.status === 'en_curso' ? 'half' : ''}"><b>${label}</b><span>${detail}</span></li>`;
  return `<ol class="journey">${item(1, 'Firmado', esc(when(c.signedAt)))}
${item(2, c.status === 'aplazado' ? 'Aplazado' : done >= 2 ? 'Comprobado' : 'Por comprobar', checked ? step(checked) : '')}
${item(3, c.status === 'terminado' ? 'Terminado' : c.status === 'en_curso' ? 'Quedan sesiones' : 'Por hacer', work ? step(work) : '')}</ol>`;
}

/** El sello que lleva la hoja: que no ha cambiado, si se acaba de mirar, o que está comprobada. */
function stamped(c: Consent, d: ConsentDetail): string {
  if (d.verify) return d.verify.ok ? seal('ok', 'Íntegro', 'No se ha cambiado nada') : seal('bad', 'No cuadra');
  const checked = c.status === 'listo' || c.status === 'en_curso' || c.status === 'terminado' ? d.events.findLast((e) => e.kind === 'comprobado') : undefined;
  return checked ? seal('ok', 'Comprobado', esc(when(checked.at))) : '';
}

function verification(report: IntegrityReport): string {
  const label = { bien: 'Bien', mal: 'Mal', no_consta: 'Sin datos' };
  return `<section class="verify ${report.ok ? 'ok' : 'bad'}" role="${report.ok ? 'status' : 'alert'}"><h2>${report.ok ? 'No se ha cambiado nada' : 'Algo no cuadra'}</h2>
${report.ok ? '' : '<p>No entregues estos documentos. Avisa a ANAX y no borres nada: puede hacer falta una copia de seguridad.</p>'}
<ul>${report.checks.map((c) => `<li class="${c.result}"><b>${label[c.result]}</b><span>${esc(c.name)}: ${esc(c.detail)}</span></li>`).join('')}</ul></section>`;
}

const DOCUMENT_NAMES: Record<DocumentInfo['kind'], string> = { firmado: 'Consentimiento firmado', sellado: 'Consentimiento con sello de tiempo', justificante: 'Justificante' };
export function documentName(d: DocumentInfo): string {
  if (d.kind !== 'justificante') return DOCUMENT_NAMES[d.kind];
  return `Justificante de la sesión ${d.session ?? 1}${(d.version ?? 1) > 1 ? `, versión ${d.version}` : ''}`;
}

function documents({ user, mails }: PanelContext, d: ConsentDetail): string {
  const { consent: c, client } = d;
  const at = `/panel/consentimientos/${esc(c.id)}`;
  const stamp = c.schema === 1 || d.documents.some((x) => x.kind === 'sellado') ? ''
    : d.stamp?.status === 'error' ? `<p class="help">Sello de tiempo: ${plural(d.stamp.attempts, 'intento', 'intentos')} sin respuesta. Se vuelve a pedir solo.</p>`
      : d.stamp ? '<p class="help">El sello de tiempo está pedido. Tarda unos minutos.</p>' : '';
  const send = isBlocked(client) || isBlockedConsent(c, client) ? '' : client.email && !mails
    ? '<p class="help">El correo todavía no está conectado: dale los documentos en papel.</p>'
    : client.email
    ? `<form method="post" action="${at}/copia"><button class="btn line">Enviar a ${esc(client.email)}</button><p class="help">Le llega un enlace nuevo, que pide su fecha de nacimiento. Los anteriores dejan de valer.</p></form>`
    : '<p class="help">No ha dado su correo: dale los documentos en papel.</p>';
  return `<section><h2>Documentos</h2><ul class="documents">${d.documents.map((x) => `<li><a href="${at}/documentos/${esc(x.name)}" target="_blank" rel="noopener">${esc(documentName(x))}</a><small>${esc(fmtDateTime(x.createdAt))}</small></li>`).join('')}</ul>
${stamp}${send}
${can(user, 'datos') ? `<p><a class="btn line" href="${at}/expediente">Descargar el expediente</a></p><p class="help">Todo lo que hay de este consentimiento en un ZIP, para una inspección o una reclamación.</p>` : ''}</section>`;
}

function sessionFacts(profile: BusinessProfile, service: string, w: WorkSession): string {
  const products = w.products.length ? `<ul class="lots">${w.products.map((p) => `<li><b>${esc([p.brand, p.name].filter(Boolean).join(' '))}</b><small>${productDetail(p)}</small></li>`).join('')}</ul>` : '';
  return `${products}${facts([...workAnswers(profile, service, w.fields).map((f) => [f.label, f.answer] as [string, string]), ['Observaciones', w.notes]])}`;
}

function sessions({ profile }: PanelContext, d: ConsentDetail): string {
  if (!d.sessions.length) return '';
  const numbers = [...new Set(d.sessions.map((s) => s.session))];
  return `<section><h2>${numbers.length > 1 ? 'Sesiones' : 'Sesión'}</h2>${numbers.map((n) => {
    const versions = d.sessions.filter((s) => s.session === n);
    const w = versions.at(-1);
    if (!w) return '';
    return `<article class="session"><div class="session-head"><h3>${numbers.length > 1 ? `Sesión ${n}, ` : ''}${esc(fmtDate(w.date))}, por ${esc(w.applicator)}</h3>
${isBlockedConsent(d.consent, d.client) ? '' : `<a href="/panel/consentimientos/${esc(d.consent.id)}/sesion?n=${n}">Corregir</a>`}</div>${sessionFacts(profile, d.consent.service, w)}
${versions.length > 1 ? `<p class="help">Corregida. Se conservan las ${versions.length} versiones.</p>` : ''}</article>`;
  }).join('')}</section>`;
}

const readSections = (list: TextSection[]): string => list.map((s) => `<h3>${esc(s.titulo)}</h3>${bodyHtml(s.texto)}`).join('');

/** Lo que firmó, tal cual. */
function signed(r: SignedRecord, figure: string): string {
  const { persona: p, representante: rep, servicio: s } = r;
  const yes = healthYes(r);
  return `<section><h2>Persona</h2>${facts([
    ['Nombre', `${p.nombre} ${p.apellidos}`], ['Documento', p.documento], ['Nacimiento', `${fmtDate(p.nacimiento)}, ${p.edad} años al firmar`],
    ['Teléfono', p.telefono], ['Correo', p.correo], ['Dirección', p.direccion],
  ])}${rep ? `<h3>${rep.motivo === 'menor' ? 'También firma' : 'Su representante'}</h3>${facts([['Nombre', rep.nombre], ['Documento', rep.documento], ['Relación', rep.relacion], ['Escrito de madurez', rep.motivo === 'menor' && p.edad < 16 ? (rep.escrito_madurez ? 'Dice que lo trae' : 'No') : '']])}` : ''}</section>
<section><h2>${esc(s.nombre)}</h2><div class="${figure ? 'at-zone' : ''}">${facts([['Con', s.profesional], [s.zona.pregunta, s.zona.respuesta], [s.descripcion.pregunta, s.descripcion.respuesta], ...s.datos.map((x) => [x.pregunta, x.respuesta] as [string, string])])}${figure}</div></section>
<section><h2>Salud</h2>${yes.length ? `<ul class="answers">${yes.map((h) => `<li><b>${esc(h.pregunta)}</b><p>${esc(h.detalle || 'Sin detalle')}</p></li>`).join('')}</ul>` : '<p>Ha contestado que no a todo.</p>'}
<details><summary>Ver las ${r.salud.length} preguntas</summary><ul class="plain">${r.salud.map((h) => `<li>${esc(h.pregunta)} <b>${h.respuesta ? 'Sí' : 'No'}</b></li>`).join('')}</ul></details></section>
<section><h2>Lo que aceptó</h2><ul class="plain">${r.declaraciones.filter((x) => !x.obligatoria).map((x) => `<li><b>${x.aceptada ? 'Sí' : 'No'}</b> ${esc(x.texto)}</li>`).join('')}</ul>
<details><summary>Ver todo lo que leyó y aceptó</summary><ul class="plain">${r.declaraciones.filter((x) => x.obligatoria).map((x) => `<li>${esc(x.texto)}</li>`).join('')}</ul><div class="reading">${readSections(r.informacion)}</div></details></section>
<section><h2>${r.firmas.length > 1 ? 'Firmas' : 'Firma'}</h2><div class="signatures">${r.firmas.map((f) => `<figure>${signatureSvg(f.trazo)}<figcaption>${esc(f.nombre)}, ${esc(f.documento)}</figcaption></figure>`).join('')}</div>
<details><summary>Evidencias</summary>${facts([['Momento', r.evidencias.hora_local], ['Dónde', r.evidencias.lugar === 'mostrador' ? 'En la tableta del estudio' : 'En su móvil'], ['Dirección IP', r.evidencias.ip], ['Dispositivo', r.evidencias.dispositivo], ['Versión de los textos', r.version_textos]])}</details></section>`;
}

function changeForms(d: ConsentDetail): string {
  const { consent: c, events } = d;
  const errors = (name: ChangeName): FormErrors => (d.change?.name === name ? d.change.errors : {});
  const values = (name: ChangeName): FormValues => (d.change?.name === name ? d.change.values : {});
  const today = todayIso();
  const forms: Array<{ name: ChangeName; title: string; lead: string; fields: string; button: string }> = [
    {
      name: 'nota', title: 'Añadir una nota', lead: 'Queda con tu nombre y la hora. No se puede editar ni borrar.', button: 'Guardar la nota',
      fields: field('texto', 'Nota', textarea('rows="3" maxlength="1000"', value(values('nota'), 'texto')), { error: errors('nota').texto }),
    },
    {
      name: 'reaccion', title: 'Ha tenido una reacción', lead: 'Los establecimientos tienen que comunicar las reacciones adversas al Departament de Salut (Decret 90/2008, art. 10.5).', button: 'Guardar la reacción',
      fields: `<div class="pair">${field('aparicion', 'Cuándo empezó', input(`type="date" max="${today}"`, value(values('reaccion'), 'aparicion')), { error: errors('reaccion').aparicion })}
${field('atencion', '¿Ha ido al médico?', select([['no', 'No, que sepamos'], ['si', 'Sí']], value(values('reaccion'), 'atencion', 'no')))}</div>
${field('sintomas', 'Qué le pasa', textarea('rows="3" maxlength="1000"', value(values('reaccion'), 'sintomas')), { error: errors('reaccion').sintomas })}
<div class="pair">${field('producto', 'Producto del que se sospecha', input('maxlength="300"', value(values('reaccion'), 'producto')), { optional: 'opcional' })}
${field('comunicada', 'Comunicada a Salut el', input(`type="date" max="${today}"`, value(values('reaccion'), 'comunicada')), { optional: 'si ya lo has hecho', error: errors('reaccion').comunicada })}</div>`,
    },
    {
      name: 'retirar_imagenes', title: 'Retira el permiso de las fotos', lead: 'Quita las fotos de donde se hayan publicado antes de guardarlo.', button: 'Registrar que lo retira',
      fields: field('donde', 'De dónde las has quitado', input('maxlength="500"', value(values('retirar_imagenes'), 'donde')), { optional: 'opcional' }),
    },
    {
      name: 'revocar', title: 'Se ha echado atrás', lead: 'Puede hacerlo cuando quiera y sin explicaciones. No se podrán registrar más sesiones con este consentimiento.', button: 'Registrar que lo revoca',
      fields: field('motivo', 'Motivo', input('maxlength="1000"', value(values('revocar'), 'motivo')), { id: 'revocar-motivo', optional: 'si lo quiere dar' }),
    },
    {
      name: 'anular', title: 'Se firmó por error', lead: 'Por ejemplo, con los datos de otra persona o para otro servicio. Queda guardado como anulado.', button: 'Anular el consentimiento',
      fields: field('motivo', 'Qué ha pasado', input('maxlength="1000"', value(values('anular'), 'motivo')), { id: 'anular-motivo', error: errors('anular').motivo }),
    },
  ];
  const usable = forms.filter((f) => canChange(f.name, c, events));
  if (!usable.length) return '';
  return `<section><h2>Anotar algo más</h2>${usable.map((f) => `<details${d.change?.name === f.name ? ' open' : ''}><summary>${esc(f.title)}</summary>
<form method="post" action="/panel/consentimientos/${esc(c.id)}/cambios/${f.name}"><p>${esc(f.lead)}</p>${f.fields}<button class="btn line">${esc(f.button)}</button></form></details>`).join('')}</section>`;
}

export function consentDetail(ctx: PanelContext, d: ConsentDetail): PanelView {
  const { consent: c, client, record } = d;
  const at = `/panel/consentimientos/${esc(c.id)}`;
  const blocked = isBlockedConsent(c, client);
  const nextSession = Math.max(0, ...d.sessions.map((s) => s.session)) + 1;
  const main = blocked ? '' : c.status === 'pendiente' || c.status === 'aplazado' ? `<a class="btn" href="${at}/comprobar">Comprobar antes de empezar</a>`
    : c.status === 'listo' || c.status === 'en_curso' ? `<a class="btn" href="${at}/sesion">${nextSession > 1 ? `Registrar la sesión ${nextSession}` : 'Registrar la sesión'}</a>` : '';
  // En el estudio miran la pantalla mientras la persona firma: que se vea que ha llegado.
  const justArrived = c.status === 'pendiente' && Date.now() - new Date(c.signedAt).getTime() < 15 * 60000 ? '<p class="notice info"><b>Acaba de llegar.</b> Firmado hace un momento. El PDF ya está guardado con su huella.</p>' : '';
  const failed = d.mails.find((m) => m.status === 'error');
  const content = `${blocked ? `<p class="notice bad"><b>Bloqueado el ${esc(fmtDate(client.blockedAt))}.</b> Pidió que se borraran sus datos. Consúltalo solo si lo pide una inspección, un juez o la propia persona.</p>` : ''}
${journey(c, d.events)}
${justArrived}
${d.verify ? verification(d.verify) : ''}
${failed && failed === d.mails[0] ? `<p class="notice bad">El último correo a ${esc(failed.to)} no ha salido. Revisa la dirección en su ficha y vuelve a enviarlo.</p>` : ''}
<div class="columns"><div class="document">${stamped(c, d)}
${sessions(ctx, d)}
${record ? signed(record, figureOf(serviceOf(ctx.profile, c.service)?.zone.figure, c.zone)) : '<p class="notice bad">No se puede leer la copia de lo firmado. Usa «Comprobar que no se ha cambiado» y avisa a ANAX.</p>'}
</div><aside>
${documents(ctx, d)}
<section><h2>Historial</h2>${history(d.events)}</section>
${blocked ? '' : changeForms(d)}
${d.access ? `<section>${accessHistory(d.access)}</section>` : ''}
<section><h2>Huella de lo firmado</h2><p class="hash">${esc(c.signHash)}</p><p class="help">SHA-256. ${c.schema === 1 ? 'Se firmó con una versión anterior, que no guardaba la copia para volver a calcularla.' : 'Es la que está impresa al final del PDF.'}</p></section>
</aside></div>`;
  return {
    title: c.signerName, sub: { html: `${esc(serviceLabel(ctx.profile, c.service))}, ${esc(c.zone)}. <span class="whole">Referencia ${esc(refText(c.id))}</span>` }, desk: true, content,
    actions: `${main}<a class="btn line" href="${at}?verificar=1">Comprobar que no se ha cambiado</a>${isBlocked(client) && !can(ctx.user, 'datos') ? '' : `<a class="btn line" href="/panel/clientes/${esc(client.id)}">Ficha de cliente</a>`}`,
  };
}

// ── Comprobar antes de empezar ──────────────────────────────────────────────

export function reviewPage(ctx: PanelContext, d: { consent: Consent; client: Client; record: SignedRecord; plan: ReviewPlan; errors?: FormErrors; values?: FormValues }): PanelView {
  const { consent: c, record: r, plan, errors = {}, values = {} } = d;
  const at = `/panel/consentimientos/${esc(c.id)}`;
  const p = r.persona;
  const health = plan.yes.length
    ? `<ul class="answers">${plan.yes.map((h) => `<li><b>${esc(h.question)}</b><p>${esc(h.detail || 'Sin detalle')}</p>${h.staffNote ? `<p class="help">${esc(h.staffNote)}</p>` : ''}${h.report ? '<p class="help">Hace falta un informe médico.</p>' : ''}</li>`).join('')}</ul>`
    : `<p>Ha contestado que no a las ${r.salud.length} preguntas. Repásalas con la persona.</p>`;
  const differences = plan.differences.length ? `<section><h2>Ha cambiado algo desde la última vez</h2>
<table class="table"><thead><tr><th scope="col">Dato</th><th scope="col">En su ficha</th><th scope="col">Lo que ha firmado</th></tr></thead><tbody>${plan.differences.map((x) => `<tr><th scope="row">${esc(x.label)}</th><td data-label="En su ficha">${esc(x.before)}</td><td data-label="Lo que ha firmado"><b>${esc(x.after)}</b></td></tr>`).join('')}</tbody></table>
${field('actualizar', '¿Qué hacemos con la ficha?', select([['si', 'Actualizarla con lo que ha firmado'], ['no', 'Dejarla como está']], value(values, 'actualizar', 'si')))}</section>` : '';
  const content = `<form method="post" action="${at}/comprobar" class="wide">
<section><h2>Mira su documento</h2>${facts([['Nombre', `${p.nombre} ${p.apellidos}`], ['Documento', p.documento], ['Nacimiento', `${fmtDate(p.nacimiento)}, ${p.edad} años`],
    ['Firma con', r.representante ? `${r.representante.nombre}, ${r.representante.documento} (${r.representante.relacion.toLowerCase()})` : '']])}</section>
<section><h2>Repasad su salud</h2>${health}
<details><summary>Ver todas las preguntas</summary><ul class="plain">${r.salud.map((h) => `<li>${esc(h.pregunta)} <b>${h.respuesta ? 'Sí' : 'No'}</b></li>`).join('')}</ul></details>
${plan.yes.length ? field('valoracion', 'Por qué se puede hacer, o con qué precauciones', textarea('rows="3" maxlength="1000"', value(values, 'valoracion')), { error: errors.valoracion }) : ''}</section>
${differences}
<section><h2>Confirma lo que has visto</h2>${plan.items.map((i) => checkbox(i.key, esc(i.label), { checked: values[i.key] === 'on', error: errors[i.key] })).join('')}</section>
<div class="actions"><button class="btn">Todo correcto: se puede empezar</button></div></form>
<details class="card wide"${errors.motivo ? ' open' : ''}><summary>Hoy no se hace</summary><form method="post" action="${at}/aplazar"><p>El consentimiento se guarda. Otro día se puede volver a comprobar.</p>
${field('motivo', 'Por qué', textarea('rows="2" maxlength="1000"', value(values, 'motivo')), { error: errors.motivo })}<button class="btn line">Aplazar</button></form></details>`;
  return {
    title: `Comprobar a ${c.signerName}`, sub: `${serviceLabel(ctx.profile, c.service)}, ${c.zone}, con ${c.artist}. Firmado ${when(c.signedAt)}`, content,
    actions: `<a class="btn line" href="${at}">Ver el consentimiento</a>`,
  };
}

// ── Registrar o corregir una sesión ─────────────────────────────────────────

const productKey = (p: Product): string => PRODUCT_COLUMNS.map((k) => p[k]).join('|');

export function sessionPage(ctx: PanelContext, d: { consent: Consent; client: Client; draft: SessionDraft; recent: Product[]; errors?: FormErrors; values?: FormValues }): PanelView {
  const { consent: c, draft, errors = {} } = d;
  const { studio, profile } = ctx;
  const prev = draft.previous;
  const back = d.values ?? {};
  const at = `/panel/consentimientos/${esc(c.id)}`;
  const service = serviceOf(profile, c.service);
  const products = service?.work.products ?? null;
  const applicator = value(back, 'applicator', prev?.applicator ?? c.artist);
  const people = [...new Set([...artistsFor(studio, c.service), ...(prev ? [prev.applicator] : [])])];

  let table = '';
  if (products) {
    const cols = PRODUCT_COLUMNS.filter((k) => products.columns[k]);
    const typed = (k: string): string[] => ([back[k] ?? []].flat() as unknown[]).map(String);
    const count = Math.max(0, ...cols.map((k) => typed(k).length));
    const rows: Array<Partial<Product>> = d.values ? Array.from({ length: count }, (_, i) => Object.fromEntries(cols.map((k) => [k, typed(k)[i] ?? '']))) : [...(prev?.products ?? [])];
    // Al menos una fila vacía para añadir otro producto; dos si es una sesión nueva.
    const wanted = prev ? rows.length + 1 : Math.max(2, rows.length);
    while (rows.length < wanted) rows.push({});
    const used = new Set(rows.map((p) => productKey({ brand: '', name: '', lot: '', expiry: '', registration: '', ...p })));
    const recent = d.recent.filter((p) => !used.has(productKey(p)));
    table = `<section data-field="products" class="${errors.products ? 'bad' : ''}"><h2>${esc(tr(products.title, 'es'))}</h2>
<table class="table products"><thead><tr>${cols.map((k) => `<th scope="col">${esc(tr(products.columns[k] ?? { es: k }, 'es'))}</th>`).join('')}</tr></thead><tbody>
${rows.map((p) => `<tr>${cols.map((k) => `<td data-label="${esc(tr(products.columns[k] ?? { es: k }, 'es'))}"><input name="${k}[]" ${k === 'expiry' ? 'type="date"' : 'maxlength="80" autocomplete="off"'} value="${esc(p[k])}" aria-label="${esc(tr(products.columns[k] ?? { es: k }, 'es'))}"></td>`).join('')}</tr>`).join('')}
</tbody></table>${errorLine('products', errors.products)}${products.columns.registration ? `<p class="help" role="status" data-registration="${esc(REGISTRATION_FORMAT)}" data-notice="${esc(REGISTRATION_NOTICE)}"></p>` : ''}
<p><button type="button" class="btn line" data-add-product>Añadir otra fila</button></p>
${recent.length ? `<div class="recent"><p>Usados hace poco. Pulsa para añadir, y comprueba el lote en el envase:</p>${recent.map((p) => `<button type="button" class="btn line" data-product="${esc(JSON.stringify(p))}">${esc([p.brand, p.name].filter(Boolean).join(' '))}<small>${esc(p.lot)}</small></button>`).join('')}</div>` : ''}</section>`;
  }
  const extra = (service?.work.fields ?? []).map((f) => {
    const name = `f_${f.key}`;
    const before = prev?.fields.find((x) => x.clave === f.key)?.respuesta ?? '';
    const o = { error: errors[name], ...(f.help ? { help: tr(f.help, 'es') } : {}), ...(f.required ? {} : { optional: 'opcional' }) };
    if (f.type === 'opciones') {
      const chosen = f.options?.find((x) => Object.values(x.label).includes(before))?.value ?? '';
      return field(name, tr(f.label, 'es'), select((f.options ?? []).map((x) => [x.value, tr(x.label, 'es')]), value(back, name, chosen), 'Elige'), o);
    }
    return field(name, tr(f.label, 'es'), f.type === 'parrafo' ? textarea('rows="2" maxlength="300"', value(back, name, before)) : input('maxlength="300"', value(back, name, before)), o);
  }).join('');

  const content = `<form method="post" action="${at}/sesion${prev ? `?n=${draft.session}` : ''}" class="wide">
${prev ? `<section><p>La versión anterior se conserva. La persona recibirá un justificante nuevo.</p>${field('reason', 'Qué corriges', input('maxlength="300"', value(back, 'reason')), { error: errors.reason })}</section>` : ''}
${!prev && draft.session > 1 ? `<section><h2>Antes de empezar</h2>${checkbox('healthOk', 'Le he preguntado si su salud ha cambiado desde la última vez y puede seguir.', { checked: back.healthOk === 'on', error: errors.healthOk })}</section>` : ''}
<section><h2>La sesión</h2><div class="pair">${field('date', 'Fecha', input(`type="date" max="${todayIso()}"`, value(back, 'date', prev?.date ?? todayIso())), { error: errors.date })}
${field('applicator', 'Quién lo ha hecho', studio.artists.length ? select(people.map((a) => [a, a]), applicator, 'Elige') : input('maxlength="80"', applicator), { error: errors.applicator })}</div></section>
${table}
${extra ? `<section><h2>Datos de la sesión</h2><div class="pair">${extra}</div></section>` : ''}
<section><h2>Para terminar</h2>${field('notes', 'Observaciones', textarea('rows="2" maxlength="1000"', value(back, 'notes', prev?.notes ?? '')), { optional: 'no salen en el justificante' })}
${field('more', '¿Queda alguna sesión más?', select([['no', 'No, está terminado'], ['si', 'Sí, volverá']], value(back, 'more', prev && c.status === 'en_curso' ? 'si' : 'no')))}</section>
<div class="actions"><button class="btn">${d.client.email && ctx.mails ? 'Guardar y enviar el justificante' : 'Guardar'}</button></div>
<p class="help">${d.client.email && !ctx.mails ? 'El correo todavía no está conectado: imprime el justificante y dáselo. Es obligatorio entregarlo.' : d.client.email ? `Se envía a ${esc(d.client.email)} con los productos y los cuidados.` : 'No ha dado su correo: imprime el justificante y dáselo. Es obligatorio entregarlo.'}</p></form>`;
  return {
    title: prev ? `Corregir la sesión ${draft.session}` : draft.session > 1 ? `Registrar la sesión ${draft.session}` : 'Registrar la sesión',
    sub: `${c.signerName}. ${serviceLabel(profile, c.service)}, ${c.zone}`, content,
    actions: `<a class="btn line" href="${at}">Ver el consentimiento</a>`,
  };
}

export { fullName };

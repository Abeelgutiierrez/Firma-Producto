// Clientes y libro de registro en el panel.
import { isBlocked, isBlockedConsent } from '../domain/blocking.js';
import { LEGAL_MONTHS } from '../domain/clients.js';
import type { ErasePlan } from '../domain/clients.js';
import { letterhead, studioRecord } from '../domain/record.js';
import { serviceLabel, serviceOf, workAnswers } from '../domain/texts.js';
import type { AccessRecord, Client, Consent, ConsentEvent, Mail, MarketingSource, Studio } from '../domain/types.js';
import { can } from '../domain/users.js';
import { ageOn, daysToBirthday, esc, fmtDate, fmtDateTime, fmtLongDate } from '../domain/util.js';
import type { Page, RegisterRow } from '../storage/store.js';
import { field, input } from './layout.js';
import { accessHistory } from './panel-consents.js';
import { consentTable, facts, fullName, pager, plural, productDetail, searchBox, value } from './panel.js';
import type { FormErrors, FormValues, PanelContext, PanelView } from './panel.js';
import { mailRows } from './panel-studio.js';

export function clientsList({ user }: PanelContext, d: { page: Page<Client & { consents: number }>; q: string; blocked: boolean }): PanelView {
  const rows = d.page.rows.map((c) => {
    const href = `/panel/clientes/${esc(c.id)}`;
    return `<tr data-href="${href}"><td><a href="${href}">${esc(c.lastName)}, ${esc(c.firstName)}</a><small>${esc(c.dni)}${c.verifiedAt ? '' : ', sin comprobar'}</small></td>
<td>${esc(c.phone)}<small>${esc(c.email)}</small></td><td data-label="Nacimiento">${esc(fmtDate(c.birthDate))}</td><td data-label="Consentimientos">${c.consents}</td></tr>`;
  }).join('');
  const table = rows ? `<table class="table"><thead><tr><th scope="col">Cliente</th><th scope="col">Contacto</th><th scope="col">Nacimiento</th><th scope="col">Consentimientos</th></tr></thead><tbody>${rows}</tbody></table>`
    : `<p class="empty">${d.q ? 'No hay nadie con esa búsqueda.' : d.blocked ? 'No hay ninguna ficha bloqueada.' : 'La ficha se crea sola la primera vez que alguien firma.'}</p>`;
  return {
    title: d.blocked ? 'Fichas bloqueadas' : 'Clientes', sub: plural(d.page.total, 'persona', 'personas'), card: true,
    content: `${d.blocked ? `<p class="notice">Pidieron que se borraran sus datos. Se guardan solo por si los reclama una inspección o un juez, y se borran solas al acabar el plazo legal.</p>` : ''}
${searchBox('/panel/clientes', d.q, 'Nombre, documento, teléfono o correo', d.blocked ? '<input type="hidden" name="bloqueados" value="1">' : '')}
${table}${pager(d.page, '/panel/clientes', { q: d.q, bloqueados: d.blocked ? '1' : '' })}
${can(user, 'datos') ? `<p>${d.blocked ? '<a href="/panel/clientes">Volver a los clientes</a>' : '<a href="/panel/clientes?bloqueados=1">Ver las fichas bloqueadas</a>'}</p>` : ''}`,
  };
}

const SOURCES: Record<MarketingSource, string> = {
  formulario: 'al firmar un consentimiento', enlace: 'con el enlace de baja de un correo', cabecera: 'con el botón de baja de su programa de correo', panel: 'desde el panel',
};

function marketing(c: Client): string {
  if (!c.marketingAt) return 'No las ha aceptado';
  return `${c.marketing ? 'Las acepta' : 'No las quiere'} desde el ${fmtDate(c.marketingAt)}${c.marketingSource ? `, ${SOURCES[c.marketingSource]}` : ''}`;
}

export interface ClientDetail {
  client: Client;
  consents: Consent[];
  /** Solo para quien puede ver los correos. */
  mails: Mail[] | null;
  access: AccessRecord[] | null;
}

export function clientDetail({ profile, user }: PanelContext, { client: c, consents: all, mails, access }: ClientDetail): PanelView {
  const at = `/panel/clientes/${esc(c.id)}`;
  const blocked = isBlocked(c);
  // Si volvió después de pedir que se borraran sus datos, lo de antes solo lo ve quien los gestiona.
  const consents = can(user, 'datos') ? all : all.filter((x) => !isBlockedConsent(x, c));
  const days = daysToBirthday(c.birthDate);
  const birthday = profile.options.marketing && mails && !blocked ? `<section><h2>Cumpleaños</h2>
<p>${esc(fmtLongDate(c.birthDate).replace(/ de \d{4}$/, ''))}${days === 0 ? ', hoy' : days !== null && days < 31 ? `, dentro de ${plural(days, 'día', 'días')}` : ''}. ${c.marketing ? (c.email ? 'Recibirá la felicitación con su descuento.' : 'No recibirá la felicitación porque no ha dado su correo.') : 'No recibirá la felicitación porque no acepta promociones.'}</p>
${c.marketing && c.email ? `<form method="post" action="${at}/cumpleanos"><button class="btn line">Enviar la felicitación ahora</button></form>` : ''}</section>` : '';
  const content = `${blocked ? `<p class="notice bad"><b>Ficha bloqueada el ${esc(fmtDate(c.blockedAt))}.</b> Pidió que se borraran sus datos. Consúltalos solo si los pide una inspección, un juez o la propia persona.</p>` : ''}
<div class="columns"><div>
<section><h2>Consentimientos</h2>${consentTable(profile, consents, { client: c })}</section>
${mails && !(blocked && !mails.length) ? `<section><h2>Correos</h2>${mailRows(mails, { to: false })}</section>` : ''}
</div><aside>
<section><h2>Ficha</h2>${facts([
    ['Documento', c.dni], ['Comprobado', c.verifiedAt ? fmtDate(c.verifiedAt) : 'Todavía no'], ['Nacimiento', `${fmtDate(c.birthDate)}, ${ageOn(c.birthDate) ?? ''} años`],
    ['Teléfono', c.phone], ['Correo', c.email || 'No lo ha dado'], ['Dirección', c.address], ['Idioma', c.lang === 'ca' ? 'Catalán' : 'Castellano'],
    ['Cliente desde', fmtDate(c.createdAt)], ...(profile.options.marketing ? [['Promociones', marketing(c)] as [string, string]] : []),
  ])}
${blocked ? '' : `<p><a class="btn line" href="${at}/editar">Corregir los datos</a></p>`}
${c.marketing ? `<form method="post" action="${at}/baja-promociones"><button class="btn line">Dar de baja de las promociones</button></form>` : ''}</section>
${birthday}
${can(user, 'datos') ? `<section><h2>Si pide sus datos</h2><p><a class="btn line" href="${at}/datos">Descargar todos sus datos</a></p><p class="help">Un ZIP con su ficha, sus consentimientos y sus justificantes. Tienes un mes para contestar.</p>
${blocked ? '' : `<p><a class="btn line" href="${at}/borrar">Borrar sus datos</a></p>`}</section>` : ''}
${access ? `<section>${accessHistory(access)}</section>` : ''}
</aside></div>`;
  return { title: fullName(c), sub: plural(consents.length, 'consentimiento', 'consentimientos'), content };
}

export function clientEdit(_ctx: PanelContext, { client: c, errors = {}, values = {} }: { client: Client; errors?: FormErrors; values?: FormValues }): PanelView {
  const at = `/panel/clientes/${esc(c.id)}`;
  const f = (key: keyof Client & string, label: string, extra = 'maxlength="200"'): string => field(key, label, input(extra, value(values, key, String(c[key] ?? ''))), { error: errors[key] });
  return {
    title: `Corregir los datos de ${c.firstName}`, card: true,
    content: `<form method="post" action="${at}/editar" class="wide"><p>Cambia la ficha y los correos de ahora en adelante. Los consentimientos ya firmados no cambian.</p>
<div class="pair">${f('firstName', 'Nombre')}${f('lastName', 'Apellidos')}</div>
<div class="pair">${f('dni', 'Documento')}${f('birthDate', 'Nacimiento', 'type="date"')}</div>
<div class="pair">${f('phone', 'Teléfono', 'type="tel" maxlength="30"')}${f('email', 'Correo', 'type="email" maxlength="160"')}</div>
${f('address', 'Dirección')}
<div class="actions"><button class="btn">Guardar los cambios</button> <a class="btn plain" href="${at}">Cancelar</a></div></form>`,
  };
}

export function clientErase(_ctx: PanelContext, { client: c, plan }: { client: Client; plan: ErasePlan }): PanelView {
  const at = `/panel/clientes/${esc(c.id)}`;
  const blocked = plan.action === 'bloquear';
  const body = blocked
    ? `<div class="reading"><p>${esc(fullName(c))} tiene consentimientos que la ley obliga a guardar al menos ${LEGAL_MONTHS / 12} años desde la última sesión (Decret 90/2008, arts. 7 y 10.3). Por eso sus datos no se pueden borrar todavía: se bloquean (LOPDGDD, art. 32).</p>
<ul><li>La ficha y sus consentimientos dejan de salir en las listas.</li><li>Se borran los correos que se le enviaron y deja de recibir promociones.</li><li>Los enlaces a sus documentos dejan de valer.</li><li>Todo lo demás se borrará cuando acabe el plazo, a partir del ${esc(fmtLongDate(plan.until))}.</li></ul>
<p>Contéstale que has bloqueado sus datos y hasta cuándo.</p></div>`
    : `<div class="reading"><p>No hay nada de ${esc(fullName(c))} que la ley obligue a guardar. Se borrarán su ficha, sus consentimientos, sus documentos y sus correos.</p><p><b>No se puede deshacer.</b></p></div>`;
  return {
    title: blocked ? 'Bloquear sus datos' : 'Borrar sus datos', sub: fullName(c), card: true,
    content: `<form method="post" action="${at}/borrar" class="wide">${body}
<div class="actions"><button class="btn">${blocked ? 'Bloquear sus datos' : 'Borrarlo todo'}</button> <a class="btn plain" href="${at}">Cancelar</a></div></form>`,
  };
}

// ── Libro de registro ───────────────────────────────────────────────────────

export interface RegisterData {
  page: Page<RegisterRow>;
  q: string;
  from: string;
  to: string;
  /** También las fichas bloqueadas: solo para enseñarlo en una inspección. */
  blocked: boolean;
  reactions: Array<ConsentEvent & { consentId: string; signerName: string; service: string }>;
}

/** Lo que encabeza el libro impreso: de quién es, qué fechas cubre y cuándo se ha impreso. */
function printedHead(s: Studio, d: RegisterData): string {
  const range = [d.from && `desde el ${fmtDate(d.from)}`, d.to && `hasta el ${fmtDate(d.to)}`, d.q && `con «${d.q}»`, d.blocked && 'con las fichas bloqueadas'].filter(Boolean).join(', ');
  const lines = [...letterhead(studioRecord(s), 'N.º de autorización'), `Impreso el ${fmtDateTime(new Date().toISOString())}${range && `, ${range}`}`].filter(Boolean);
  return `<p class="print-only"><b>${esc(s.name)}</b>${lines.map((x) => `<br>${esc(x)}`).join('')}</p>`;
}

export function registerPage({ profile, user, studio }: PanelContext, d: RegisterData): PanelView {
  const query = { q: d.q, desde: d.from, hasta: d.to, bloqueados: d.blocked ? '1' : '' };
  const params = new URLSearchParams(Object.entries(query).filter(([, v]) => v)).toString();
  const rows = d.page.rows.map((r) => {
    const service = serviceOf(profile, r.service);
    const materials = r.products.length ? `<ul class="plain">${r.products.map((p) => `<li>${esc([p.brand, p.name].filter(Boolean).join(' '))}<small>${productDetail(p)}</small></li>`).join('')}</ul>`
      : workAnswers(profile, r.service, r.fields).filter((f) => f.answer).map((f) => `${esc(f.label)}: ${esc(f.answer)}`).join('<br>') || (service?.work.products?.required ? 'Sin anotar' : '');
    return `<tr><td>${esc(fmtDate(r.date))}</td><td><a href="/panel/consentimientos/${esc(r.consentId)}">${esc(r.signerName)}</a><small>${esc(r.signerDocument)}</small></td>
<td>${esc(serviceLabel(profile, r.service))}<small>Sesión ${r.session}${r.version > 1 ? ', corregida' : ''}</small></td><td data-label="Aplicador">${esc(r.applicator)}</td><td>${materials}</td></tr>`;
  }).join('');
  const filters = `<span class="inline"><label for="desde">Desde</label><input type="date" id="desde" name="desde" value="${esc(d.from)}"></span><span class="inline"><label for="hasta">Hasta</label><input type="date" id="hasta" name="hasta" value="${esc(d.to)}"></span>${can(user, 'datos') ? `<label class="inline"><input type="checkbox" name="bloqueados" value="1"${d.blocked ? ' checked' : ''}>Incluir las fichas bloqueadas</label>` : ''}`;
  const reactions = d.reactions.length ? `<section><h2>Reacciones adversas</h2><table class="table"><thead><tr><th scope="col">Empezó</th><th scope="col">Persona</th><th scope="col">Servicio</th><th scope="col">Qué le pasa</th><th scope="col">Comunicada a Salut</th></tr></thead><tbody>
${d.reactions.map((e) => `<tr><td data-label="Empezó">${esc(fmtDate(String(e.data.aparicion ?? '')))}</td><td><a href="/panel/consentimientos/${esc(e.consentId)}">${esc(e.signerName)}</a></td><td>${esc(serviceLabel(profile, e.service))}</td>
<td>${esc(e.data.sintomas)}${e.data.producto ? `<small>${esc(e.data.producto)}</small>` : ''}</td><td data-label="Comunicada a Salut">${e.data.comunicada_a_salut ? esc(fmtDate(String(e.data.comunicada_a_salut))) : '<b>Pendiente</b>'}</td></tr>`).join('')}</tbody></table></section>` : '';
  return {
    title: 'Libro de registro', sub: 'Cada sesión con quién la hizo y los productos y lotes utilizados. La ley obliga a guardarlo 3 años.',
    actions: `${can(user, 'datos') ? `<a class="btn line" href="/panel/registro.csv${params ? `?${esc(params)}` : ''}">Descargar para Excel</a>` : ''}<button type="button" class="btn line" data-print>Imprimir</button>`,
    content: `${printedHead(studio, d)}<div class="card">${searchBox('/panel/registro', d.q, 'Lote, marca, registro o persona', filters)}
${rows ? `<table class="table register"><thead><tr><th scope="col">Fecha</th><th scope="col">Persona</th><th scope="col">Servicio</th><th scope="col">Aplicador</th><th scope="col">Productos y datos</th></tr></thead><tbody>${rows}</tbody></table>` : `<p class="empty">${params ? 'No hay ninguna sesión con esa búsqueda.' : 'Las sesiones aparecen aquí al registrarlas.'}</p>`}
${pager(d.page, '/panel/registro', query)}</div>${reactions}`,
  };
}

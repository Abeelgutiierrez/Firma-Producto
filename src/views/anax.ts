// Área de ANAX: los negocios que usan el programa, su acceso y su contrato.
import type { AnaxAction, AnaxRecord, AnaxUser, Studio, StudioStatus, StudioUser } from '../domain/types.js';
import { TEMPORARY_DAYS } from '../domain/users.js';
import { APP_TZ, esc, fmtDate, fmtDateTime, todayIso } from '../domain/util.js';
import { worst } from '../ops/status.js';
import type { Level, Piece, Problem } from '../ops/status.js';
import type { StudioUsage } from '../storage/store.js';
import { tr } from '../profile/types.js';
import type { BusinessProfile } from '../profile/types.js';
import { anaxLogo, checkbox, errorLine, field, icon, input, page, textarea } from './layout.js';
import { value } from './panel.js';
import type { Flash, FormErrors, FormValues, PanelView } from './panel.js';
import { passwordForm } from './panel-studio.js';

export type AnaxNav = 'negocios' | 'alta' | 'cuenta';

/** Versión del contrato de docs/legal/contrato-encargado.md: la que sale escrita al registrarlo. */
const CONTRACT = 'DPA-2027-01';

export function shell(profile: BusinessProfile, user: AnaxUser, active: AnaxNav, view: PanelView, flash: Flash | null): string {
  const link = (key: AnaxNav, href: string, label: string, i: 'usuarios' | 'hoy'): string => `<li><a href="${href}"${key === active ? ' aria-current="page"' : ''}>${icon(i)}${label}</a></li>`;
  const body = `<a class="skip" href="#main">Ir al contenido</a>
<div class="panel">
<header class="side">
<a class="home" href="/anax">${anaxLogo()}</a>
<button type="button" class="btn line menu" aria-expanded="false" aria-controls="menu">Menú</button>
<nav id="menu" aria-label="Área de ANAX">
<div class="studio"><span class="initials" aria-hidden="true">AX</span><p><b>Equipo de ANAX</b><small>${esc(user.name)}</small></p></div>
<ul>${link('negocios', '/anax', 'Resumen', 'hoy')}${link('alta', '/anax/negocios/nuevo', 'Dar de alta', 'usuarios')}</ul>
<div class="me"><a href="/anax/cuenta"${active === 'cuenta' ? ' aria-current="page"' : ''}>Mi cuenta</a>
<form method="post" action="/anax/salir"><button class="btn line">Cerrar sesión</button></form></div>
</nav>
</header>
<main id="main">
${flash ? `<p class="notice ${flash.type}" role="${flash.type === 'bad' ? 'alert' : 'status'}">${esc(flash.text)}</p>` : ''}
<div class="title"><div><h1>${esc(view.title)}</h1>${typeof view.sub === 'string' ? `<p>${esc(view.sub)}</p>` : ''}</div>${view.actions ? `<div class="actions">${view.actions}</div>` : ''}</div>
${view.content}
</main>
</div>`;
  return page({ profile, title: `${view.title}. ANAX Firma`, body, bodyClass: 'app', top: '#000000', scripts: ['panel.js'] });
}

const STATUS: Record<StudioStatus, [label: string, tone: string]> = { pendiente: ['Falta el contrato', 'warn'], activo: ['Abierto', 'ok'], baja: ['De baja', 'bad'] };
const badge = (s: Studio): string => `<span class="badge ${STATUS[s.status][1]}">${STATUS[s.status][0]}</span>`;

const LEVEL: Record<Level, [label: string, tone: string]> = { falla: ['Falla', 'bad'], revisar: ['Revisar', 'warn'], bien: ['Bien', 'ok'] };
const levelBadge = (l: Level): string => `<span class="badge ${LEVEL[l][1]}">${LEVEL[l][0]}</span>`;
const num = (n: number): string => n.toLocaleString('es');

/** «Hoy», «ayer», «hace 5 días» o la fecha. */
function ago(at: string | null, now: Date): string {
  if (!at) return 'Nunca';
  const days = Math.round((Date.parse(todayIso(now)) - Date.parse(todayIso(new Date(at)))) / 86400000);
  return days <= 0 ? 'Hoy' : days === 1 ? 'Ayer' : days < 31 ? `Hace ${days} días` : fmtDate(at);
}

/** La semana comparada con la anterior, en palabras. */
function trend({ week, previousWeek }: StudioUsage): string {
  if (week === previousWeek) return week ? 'Igual que la anterior' : '';
  const diff = Math.abs(week - previousWeek);
  return `${num(diff)} ${week > previousWeek ? 'más' : 'menos'} que la anterior`;
}

/** Firmas por semana, en barras. Cada una dice su semana y su número al pasar por encima o al llegar con el teclado. */
function weekBars(weeks: number[], now: Date): string {
  const max = Math.max(...weeks, 1);
  const day = (back: number): string => new Date(now.getTime() - back * 86400000).toLocaleDateString('es', { day: 'numeric', month: 'short', timeZone: APP_TZ });
  const items = weeks.map((n, i) => {
    const from = (weeks.length - 1 - i) * 7;
    const label = `Del ${day(from + 6)} al ${day(from)}: ${num(n)} ${n === 1 ? 'firma' : 'firmas'}`;
    const shown = i === weeks.length - 1 || n === max && weeks.indexOf(max) === i;
    return `<li tabindex="0" aria-label="${esc(label)}"><b aria-hidden="true">${shown ? num(n) : ''}</b><i style="height:${n ? Math.max(3, Math.round(n / max * 100)) : 0}%"></i><span aria-hidden="true">${esc(label)}</span></li>`;
  });
  return `<ol class="weeks">${items.join('')}</ol><p class="weeks-axis" aria-hidden="true"><span>${esc(day(weeks.length * 7 - 1))}</span><span>Hoy</span></p>`;
}

export interface OverviewRow { studio: Studio; usage: StudioUsage; problems: Problem[] }

export function overviewPage({ rows, weeks, pieces, now }: { rows: OverviewRow[]; weeks: number[]; pieces: Piece[]; now: Date }): PanelView {
  // Una línea por pieza o por negocio, con todo lo suyo junto. Primero, las que tienen algo que falla.
  const issues = [
    ...pieces.flatMap((p) => (p.level === 'bien' ? [] : [{ where: esc(p.name), found: [{ level: p.level, text: p.text }] }])),
    ...rows.flatMap(({ studio: s, problems }) => (problems.length ? [{ where: `<a href="/anax/negocios/${esc(s.id)}">${esc(s.name)}</a>`, found: problems }] : [])),
  ].map((i) => ({ ...i, level: worst(i.found.map((p) => p.level)) })).sort((a, b) => Number(b.level === 'falla') - Number(a.level === 'falla'));
  const all = issues.flatMap((i) => i.found);
  const failing = all.filter((p) => p.level === 'falla').length;
  const check = all.length - failing;
  const things = (n: number): string => (n === 1 ? '1 cosa' : `${n} cosas`);
  const headline = failing ? (failing === 1 ? 'Hay 1 cosa que falla' : `Hay ${failing} cosas que fallan`) : 'No falla nada';
  const sum = (key: 'week' | 'total'): number => rows.reduce((n, r) => n + r.usage[key], 0);
  const order = { falla: 0, revisar: 1, bien: 2 };
  const level = (r: OverviewRow): Level => worst(r.problems.map((p) => p.level));
  const sorted = [...rows].sort((a, b) => Number(a.studio.status === 'baja') - Number(b.studio.status === 'baja') || order[level(a)] - order[level(b)] || b.usage.week - a.usage.week);
  return {
    title: 'Resumen', sub: 'Cómo va cada negocio y qué hay que mirar. Aquí no sale ningún dato de sus clientes.',
    actions: '<a class="btn" href="/anax/negocios/nuevo">Dar de alta un negocio</a>',
    content: `<div class="hero status ${failing ? 'falla' : ''}"><div><h2>${headline}</h2><p>${check ? `${things(check)} por revisar o completar.` : 'Tampoco queda nada por revisar.'} Mirado a las ${esc(fmtDateTime(now.toISOString()).slice(-5))}.</p></div>
<dl><div><dt>Firmas en 7 días</dt><dd>${num(sum('week'))}</dd></div><div><dt>Negocios abiertos</dt><dd>${num(rows.filter((r) => r.studio.status === 'activo').length)}</dd></div><div><dt>Firmas en total</dt><dd>${num(sum('total'))}</dd></div></dl></div>
${issues.length ? `<section><h2>Qué hay que mirar</h2><ul class="issues">${issues.map((i) => `<li>${levelBadge(i.level)}<p><b>${i.where}</b>${i.found.map((p) => esc(p.text)).join('. ')}.</p></li>`).join('')}</ul></section>` : ''}
<section><h2>Negocios</h2>${rows.length ? `<div class="table-scroll"><table class="table"><thead><tr><th scope="col">Negocio</th><th scope="col">Cómo está</th><th scope="col">Firmas en 7 días</th><th scope="col">En 30 días</th><th scope="col">Última firma</th><th scope="col">Último uso del panel</th></tr></thead><tbody>
${sorted.map((r) => { const { studio: s, usage: u } = r; return `<tr data-href="/anax/negocios/${esc(s.id)}"><td><a href="/anax/negocios/${esc(s.id)}">${esc(s.name)}</a><small>/s/${esc(s.slug)}</small></td><td>${s.status === 'activo' ? levelBadge(level(r)) : badge(s)}</td><td data-label="Firmas en 7 días">${num(u.week)}<small>${trend(u)}</small></td><td data-label="En 30 días">${num(u.month)}</td><td data-label="Última firma">${ago(u.lastSigned, now)}</td><td data-label="Último uso del panel">${ago(u.lastUse, now)}</td></tr>`; }).join('')}</tbody></table></div>` : '<p class="empty">Todavía no hay ninguno. Al dar de alta el primero te daremos su usuario y su contraseña.</p>'}</section>
<div class="halves"><section><h2>El programa</h2><ul class="pieces">${pieces.map((p) => `<li><div><b>${esc(p.name)}</b><p>${esc(p.text)}.</p></div>${levelBadge(p.level)}</li>`).join('')}</ul></section>
<section><h2>Firmas por semana</h2><p>De todos los negocios, en las últimas ${weeks.length} semanas.</p>${weekBars(weeks, now)}</section></div>`,
  };
}

export function newStudioPage(profile: BusinessProfile, { errors = {}, values }: { errors?: FormErrors; values?: FormValues } = {}): PanelView {
  const v = (key: string, fallback = ''): string => value(values ?? {}, key, fallback);
  const chosen = values ? [values.services].flat() : [];
  return {
    title: 'Dar de alta un negocio', sub: 'Al guardar verás su usuario y una contraseña provisional para dársela.',
    content: `<form method="post" action="/anax/negocios/nuevo" class="wide">
<section><h2>Quién entra</h2>
<div class="pair even">${field('ownerName', 'Nombre de quien lo lleva', input('maxlength="80" autocomplete="off" required', v('ownerName')), { error: errors.ownerName })}${field('ownerEmail', 'Su correo', input('type="email" maxlength="160" autocomplete="off" required', v('ownerEmail')), { help: 'Es su usuario. Después dará acceso a su equipo.', error: errors.ownerEmail })}</div></section>
<section><h2>El negocio</h2>
<div class="pair even">${field('name', 'Nombre comercial', input('maxlength="80" autocomplete="off" required', v('name')), { error: errors.name })}${field('slug', 'Dirección del formulario', input('maxlength="40" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="nombre-del-negocio"', v('slug')), { help: 'Va en el código QR y no se cambia después. Vacía: sale del nombre.', error: errors.slug })}</div>
${field('color', 'Color', input('type="color"', v('color', profile.brand.theme.colors.brand)), { help: 'Lo puede cambiar en sus ajustes, donde también sube el logo.', error: errors.color })}</section>
<section data-field="services" class="${errors.services ? 'bad' : ''}"><h2>Qué ofrece</h2>
${profile.services.map((s) => checkbox('services[]', `<b>${esc(tr(s.label, 'es'))}</b> ${esc(tr(s.summary, 'es'))}`, { id: `service-${s.key}`, value: s.key, checked: chosen.includes(s.key) })).join('')}${errorLine('services', errors.services)}
${checkbox('adultsOnly', '<b>Solo mayores de 18 años</b>', { checked: values?.adultsOnly === 'on', help: 'El formulario no deja firmar a nadie más joven.' })}
${field('artists', 'Quién trabaja', textarea('rows="3" maxlength="2000"', v('artists')), { help: 'Nombre y apellidos, uno por línea.', optional: 'opcional' })}</section>
<section><h2>Datos para los documentos</h2><p class="help">Si no los tienes, los completará el negocio en sus ajustes.</p>
<div class="pair even">${field('legalName', 'Titular', input('maxlength="120" autocomplete="off"', v('legalName')), { optional: 'opcional' })}${field('cif', 'NIF', input('maxlength="20" autocomplete="off"', v('cif')), { optional: 'opcional', error: errors.cif })}</div>
<div class="pair even">${field('authorization', 'Número de autorización', input('maxlength="60" autocomplete="off"', v('authorization')), { optional: 'opcional' })}${field('address', 'Dirección', input('maxlength="120" autocomplete="off"', v('address')), { optional: 'opcional' })}</div>
<div class="pair even">${field('city', 'Código postal y población', input('maxlength="60" autocomplete="off"', v('city')), { optional: 'opcional' })}${field('phone', 'Teléfono', input('type="tel" maxlength="30" autocomplete="off"', v('phone')), { optional: 'opcional' })}</div>
${field('email', 'Correo de contacto', input('type="email" maxlength="120" autocomplete="off"', v('email')), { optional: 'opcional', error: errors.email })}</section>
<div class="actions"><button class="btn">Dar de alta</button> <a class="btn plain" href="/anax">Cancelar</a></div></form>`,
  };
}

export function accessPage({ studio, user, password, url }: { studio: Studio; user: StudioUser; password: string; url: string }): PanelView {
  const text = `Ya puedes entrar en ANAX Firma, ${user.name}.\n\nDirección: ${url}\nUsuario: ${user.email}\nContraseña provisional: ${password}\n\nAl entrar te pedirá cambiarla. Vale ${TEMPORARY_DAYS} días.`;
  return {
    title: `Acceso de ${studio.name}`, sub: 'Cópialo ahora: la contraseña no se puede volver a ver.',
    content: `<section class="access"><dl class="facts"><div><dt>Dirección</dt><dd>${esc(url)}</dd></div><div><dt>Usuario</dt><dd>${esc(user.email)}</dd></div><div><dt>Contraseña provisional</dt><dd><code>${esc(password)}</code></dd></div></dl>
${field('message', 'Mensaje para enviárselo', textarea('rows="8" readonly', text), { help: `Vale ${TEMPORARY_DAYS} días, y la primera vez que entre tendrá que cambiarla.` })}
<div class="actions"><button type="button" class="btn" data-copy="message">Copiar el mensaje</button> <a class="btn line" href="/anax/negocios/${esc(studio.id)}">Seguir con el negocio</a></div></section>`,
  };
}

const DONE: Record<AnaxAction, string> = { alta: 'Dado de alta', acceso: 'Contraseña provisional nueva', contrato: 'Contrato y textos registrados' };

export function studioPage(profile: BusinessProfile, d: {
  studio: Studio; owner: StudioUser | null; log: AnaxRecord[]; usage: StudioUsage; problems: Problem[]; now: Date; texts: string; url: string; today: string;
  errors?: FormErrors; accessError?: string; values?: FormValues;
}): PanelView {
  const { studio: s, owner, usage: u, problems, now, errors = {}, values = {} } = d;
  const fact = (k: string, x: string): string => `<div><dt>${k}</dt><dd>${x}</dd></div>`;
  const numbers = `<section><h2>Cómo va</h2><dl class="figures">${fact('Firmas en 7 días', num(u.week))}${fact('Firmas en 30 días', num(u.month))}${fact('Firmas en total', num(u.total))}${fact('Sesiones en 30 días', num(u.sessions))}${fact('Correos enviados en 30 días', num(u.mailsSent))}${fact('Personas con acceso', num(u.people))}</dl>
<p class="help">Última firma: ${ago(u.lastSigned, now).toLowerCase()}. Último uso del panel: ${ago(u.lastUse, now).toLowerCase()}.</p></section>`;
  const contract = `<section><h2>${s.dpa ? 'Contrato y textos' : 'Abrir el formulario'}</h2>
${s.dpa ? `<p>Contrato ${esc(s.dpa.version)}, firmado por ${esc(s.dpa.acceptedBy)} el ${fmtDate(s.dpa.acceptedAt)}. ${s.textsApproved === d.texts ? 'Ha aprobado los textos actuales.' : 'Falta que apruebe los textos actuales.'} Si firma una versión nueva, regístrala aquí.</p>` : '<p>Hasta registrar el contrato, el negocio puede entrar y preparar sus datos, pero nadie puede firmar.</p>'}
<form method="post" action="/anax/negocios/${esc(s.id)}/contrato">
<div class="pair even">${field('version', 'Versión del contrato', input('maxlength="40" required', value(values, 'version', CONTRACT)), { error: errors.version })}${field('date', 'Día de la firma', input(`type="date" max="${esc(d.today)}" required`, value(values, 'date', d.today)), { error: errors.date })}</div>
${field('acceptedBy', 'Quién lo ha firmado', input('maxlength="80" autocomplete="off" required', value(values, 'acceptedBy')), { error: errors.acceptedBy })}
${checkbox('signed', 'Tengo guardado el contrato de protección de datos, firmado por las dos partes', { error: errors.signed, checked: values.signed === 'on' })}
${checkbox('texts', `Tengo guardada su aprobación de los textos, versión ${esc(d.texts)}`, { error: errors.texts, checked: values.texts === 'on' })}
<button class="btn">${s.dpa ? 'Registrar otra vez' : 'Registrar y abrir'}</button></form></section>`;
  const access = `<section><h2>Acceso</h2>${owner ? `<p>${esc(owner.name)} entra con <b>${esc(owner.email)}</b>. ${owner.passwordUntil ? `Todavía no ha cambiado la contraseña provisional, que vale hasta el ${fmtDate(owner.passwordUntil)}.` : 'Tiene su propia contraseña.'}</p>
<form method="post" action="/anax/negocios/${esc(s.id)}/acceso">${field('ownerEmail', 'Correo con el que entra', input('type="email" maxlength="160" autocomplete="off" required', value(values, 'ownerEmail', owner.email)), { error: d.accessError })}
<button class="btn line">Dar una contraseña nueva</button><p class="help">La actual deja de valer y se cierran sus sesiones. El negocio lo ve en su registro.</p></form>` : '<p>No tiene ningún dueño con acceso.</p>'}</section>`;
  return {
    title: s.name, sub: `Alta el ${fmtDate(s.createdAt)}`,
    content: `${problems.length ? `<section><h2>Qué hay que mirar</h2><ul class="issues">${problems.map((p) => `<li>${levelBadge(p.level)}<p>${esc(p.text)}.</p></li>`).join('')}</ul></section>` : ''}<div class="columns"><div>${numbers}${s.status === 'baja' ? '<section><h2>De baja</h2><p>Nadie entra y el formulario está cerrado.</p></section>' : contract + access}</div>
<aside><section><h2>Ficha</h2><dl class="facts"><div><dt>Estado</dt><dd>${badge(s)}</dd></div><div><dt>Formulario</dt><dd>${s.status === 'activo' ? `<a href="${esc(d.url)}">${esc(d.url)}</a>` : esc(d.url)}</dd></div>
<div><dt>Servicios</dt><dd>${esc(profile.services.filter((x) => s.services.includes(x.key)).map((x) => tr(x.label, 'es')).join(', '))}${s.adultsOnly ? '. Solo mayores de 18' : ''}</dd></div></dl></section>
<section><h2>Qué ha hecho ANAX</h2>${d.log.length ? `<ul class="plain">${d.log.map((l) => `<li>${DONE[l.action]}<br><small>${esc(l.userName)}, ${esc(fmtDateTime(l.at))}</small></li>`).join('')}</ul>` : '<p class="empty">Nada desde aquí.</p>'}</section></aside></div>`,
  };
}

export const accountPage = (user: AnaxUser, errors: FormErrors = {}): PanelView => ({
  title: 'Mi cuenta', sub: `${user.name}, ${user.email}`, content: passwordForm('/anax/cuenta', user, errors),
});

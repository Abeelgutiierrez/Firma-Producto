// Área de ANAX: los negocios que usan el programa, su acceso y su contrato.
import type { AnaxAction, AnaxRecord, AnaxUser, Studio, StudioStatus, StudioUser } from '../domain/types.js';
import { TEMPORARY_DAYS } from '../domain/users.js';
import { esc, fmtDate, fmtDateTime } from '../domain/util.js';
import { tr } from '../profile/types.js';
import type { BusinessProfile } from '../profile/types.js';
import { anaxLogo, checkbox, errorLine, field, icon, input, page, textarea } from './layout.js';
import { value } from './panel.js';
import type { Flash, FormErrors, FormValues, PanelView } from './panel.js';
import { passwordForm, studioGaps } from './panel-studio.js';

export type AnaxNav = 'negocios' | 'alta' | 'cuenta';

/** Versión del contrato de docs/legal/contrato-encargado.md: la que sale escrita al registrarlo. */
const CONTRACT = 'DPA-2027-01';

export function shell(profile: BusinessProfile, user: AnaxUser, active: AnaxNav, view: PanelView, flash: Flash | null): string {
  const link = (key: AnaxNav, href: string, label: string, i: 'usuarios' | 'consentimientos'): string => `<li><a href="${href}"${key === active ? ' aria-current="page"' : ''}>${icon(i)}${label}</a></li>`;
  const body = `<a class="skip" href="#main">Ir al contenido</a>
<div class="panel">
<header class="side">
<a class="home" href="/anax">${anaxLogo()}</a>
<button type="button" class="btn line menu" aria-expanded="false" aria-controls="menu">Menú</button>
<nav id="menu" aria-label="Área de ANAX">
<div class="studio"><span class="initials" aria-hidden="true">AX</span><p><b>Equipo de ANAX</b><small>${esc(user.name)}</small></p></div>
<ul>${link('negocios', '/anax', 'Negocios', 'consentimientos')}${link('alta', '/anax/negocios/nuevo', 'Dar de alta', 'usuarios')}</ul>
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

/** Qué le falta a un estudio, además del contrato. */
function pending(s: Studio, texts: string): string[] {
  if (s.status === 'baja') return [];
  const gaps = studioGaps(s);
  return [
    ...(gaps.length ? [`Falta en sus ajustes: ${gaps.join(', ')}`] : []),
    ...(s.status === 'activo' && s.textsApproved !== texts ? [s.textsApproved ? 'Los textos han cambiado desde que los aprobó' : 'No consta que haya aprobado los textos'] : []),
  ];
}

export function studiosPage({ studios, texts, draft }: { studios: Studio[]; texts: string; draft: string | null }): PanelView {
  return {
    title: 'Negocios', sub: 'Cada uno entra con su cuenta y solo ve a sus clientes.',
    actions: '<a class="btn" href="/anax/negocios/nuevo">Dar de alta un negocio</a>',
    content: `${draft ? `<p class="notice">${esc(draft)}</p>` : ''}<div class="card">${studios.length ? `<div class="table-scroll"><table class="table"><thead><tr><th scope="col">Negocio</th><th scope="col">Estado</th><th scope="col">Pendiente</th><th scope="col">Alta</th></tr></thead><tbody>
${studios.map((s) => `<tr data-href="/anax/negocios/${esc(s.id)}"><td><a href="/anax/negocios/${esc(s.id)}">${esc(s.name)}</a><small>/s/${esc(s.slug)}</small></td><td>${badge(s)}</td><td>${pending(s, texts).map(esc).join('<br>') || 'Nada'}</td><td>${fmtDate(s.createdAt)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="empty">Todavía no hay ninguno. Al dar de alta el primero te daremos su usuario y su contraseña.</p>'}</div>`,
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
<div class="pair even">${field('legalName', 'Titular', input('maxlength="120" autocomplete="off"', v('legalName')), { optional: 'opcional' })}${field('cif', 'NIF', input('maxlength="20" autocomplete="off"', v('cif')), { optional: 'opcional' })}</div>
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
  studio: Studio; owner: StudioUser | null; log: AnaxRecord[]; texts: string; url: string; today: string;
  errors?: FormErrors; accessError?: string; values?: FormValues;
}): PanelView {
  const { studio: s, owner, errors = {}, values = {} } = d;
  const todo = pending(s, d.texts);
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
    content: `${todo.length ? `<p class="notice">${todo.map(esc).join('. ')}.</p>` : ''}<div class="columns"><div>${s.status === 'baja' ? '<section><h2>De baja</h2><p>Nadie entra y el formulario está cerrado.</p></section>' : contract + access}</div>
<aside><section><h2>Ficha</h2><dl class="facts"><div><dt>Estado</dt><dd>${badge(s)}</dd></div><div><dt>Formulario</dt><dd>${s.status === 'activo' ? `<a href="${esc(d.url)}">${esc(d.url)}</a>` : esc(d.url)}</dd></div>
<div><dt>Servicios</dt><dd>${esc(profile.services.filter((x) => s.services.includes(x.key)).map((x) => tr(x.label, 'es')).join(', '))}${s.adultsOnly ? '. Solo mayores de 18' : ''}</dd></div></dl></section>
<section><h2>Qué ha hecho ANAX</h2>${d.log.length ? `<ul class="plain">${d.log.map((l) => `<li>${DONE[l.action]}<br><small>${esc(l.userName)}, ${esc(fmtDateTime(l.at))}</small></li>`).join('')}</ul>` : '<p class="empty">Nada desde aquí.</p>'}</section></aside></div>`,
  };
}

export const accountPage = (user: AnaxUser, errors: FormErrors = {}): PanelView => ({
  title: 'Mi cuenta', sub: `${user.name}, ${user.email}`, content: passwordForm('/anax/cuenta', user, errors),
});

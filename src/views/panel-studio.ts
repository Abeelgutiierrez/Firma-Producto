// Pantallas del panel sobre el propio estudio: cartel del QR, cumpleaños, correos, ajustes y cuentas.
import { headerLogo } from '../domain/brand.js';
import { artistsFor, offeredServices } from '../domain/texts.js';
import type { AnaxUser, Mail, MailKind, Studio, StudioUser } from '../domain/types.js';
import { MIN_PASSWORD } from '../domain/users.js';
import { esc, fmtDate, fmtDateTime } from '../domain/util.js';
import { tr } from '../profile/types.js';
import type { Lang } from '../profile/types.js';
import type { Page } from '../storage/store.js';
import { anaxLogo, brandMark, checkbox, errorLine, field, input, textarea } from './layout.js';
import { facts, fullName, pager, plural, value } from './panel.js';
import type { FormErrors, FormValues, PanelContext, PanelView, Upcoming } from './panel.js';

const LANG_NAMES: Record<Lang, string> = { es: 'castellano', ca: 'catalán' };

// ── Código QR y tableta ─────────────────────────────────────────────────────

const POSTER: Record<Lang, { title: string; text: string }> = {
  es: { title: 'Lee y firma antes de empezar', text: 'Apunta con la cámara del móvil' },
  ca: { title: 'Llegeix i signa abans de començar', text: 'Enfoca amb la càmera del mòbil' },
};

export function qrPage({ profile, studio }: PanelContext, d: { url: string; svg: string; note: string }): PanelView {
  const logo = headerLogo(profile, studio);
  return {
    title: 'Código QR y tableta', actions: '<button type="button" class="btn" data-print>Imprimir el cartel</button>',
    content: `<div class="columns"><div class="poster"><p class="mark">${brandMark(logo?.src ?? null, studio.name, logo?.plate)}</p>
<div class="qr">${d.svg}</div>
${profile.languages.map((l, i) => (i ? `<p class="also" lang="${l}">${esc(POSTER[l].title)}</p>` : `<h2 lang="${l}">${esc(POSTER[l].title)}</h2>`)).join('')}
${profile.languages.map((l) => `<p lang="${l}">${esc(POSTER[l].text)}</p>`).join('')}${anaxLogo()}</div>
<aside class="no-print"><section><h2>En el móvil del cliente</h2><p>Imprime el cartel y déjalo en el mostrador. Cada persona lo escanea y firma en su móvil.</p>
<p class="hash">${esc(d.url)}</p>${d.note ? `<p class="notice">${esc(d.note)}</p>` : ''}</section>
<section><h2>En una tableta del estudio</h2><p>Abre el formulario en la tableta y déjalo abierto. Se borra solo entre una persona y la siguiente, y si nadie lo toca en ${plural(Math.round(profile.options.kioskIdleSeconds / 60), 'minuto', 'minutos')}.</p>
<p><a class="btn line" href="/s/${esc(studio.slug)}?modo=mostrador" target="_blank" rel="noopener">Abrir en esta tableta</a></p>
<p class="help">No dejes abierta la sesión del panel en esa tableta.</p></section>
<section><h2>En papel</h2><p>Para quien no pueda firmar en la pantalla y por si se va la luz o la conexión. Ten unas copias impresas.</p>
<ul class="plain">${offeredServices(profile, studio).map((s) => `<li>${esc(tr(s.label, 'es'))}: ${profile.languages.map((l) => `<a href="/panel/papel/${esc(s.key)}?lang=${l}" target="_blank" rel="noopener">${LANG_NAMES[l]}</a>`).join(', ')}</li>`).join('')}</ul>
<p class="help">Guarda los originales firmados al menos 3 años.</p></section></aside></div>`,
  };
}

// ── Cumpleaños ──────────────────────────────────────────────────────────────

export function birthdaysPage({ profile, studio }: PanelContext, d: { upcoming: Upcoming[]; sentThisYear: number; lastCheck: string | null }): PanelView {
  const b = studio.birthday;
  const other = profile.languages.filter((l) => l !== 'es');
  const translations = other.map((l) => `<details><summary>El mismo correo en ${esc(LANG_NAMES[l])}</summary><p class="help">Si lo dejas vacío, a quien firma en ese idioma le llega en castellano.</p>
${field(`subject_${l}`, 'Asunto', input('maxlength="150"', b.translations?.[l]?.subject ?? ''))}${field(`body_${l}`, 'Mensaje', textarea('rows="6" maxlength="2000"', b.translations?.[l]?.body ?? ''))}</details>`).join('');
  return {
    title: 'Cumpleaños', sub: 'Un correo con un descuento, solo a quien aceptó recibir promociones',
    actions: '<a class="btn line" href="/panel/cumpleanos/vista-previa" target="_blank" rel="noopener">Ver cómo queda</a>',
    content: `<div class="columns"><form method="post" action="/panel/cumpleanos" class="card">
${checkbox('enabled', 'Enviar la felicitación el día del cumpleaños', { checked: b.enabled })}
<div class="pair even">${field('discount', 'Descuento (%)', input('type="number" min="1" max="100"', b.discount))}${field('validDays', 'Días que vale el código', input('type="number" min="1" max="730"', b.validDays))}</div>
${field('subject', 'Asunto', input('maxlength="150"', b.subject))}
${field('body', 'Mensaje', textarea('rows="7" maxlength="2000"', b.body), { help: 'Se rellenan solos: {nombre}, {estudio}, {descuento}, {codigo} y {caducidad}.' })}
${translations}<button class="btn">Guardar</button></form>
<aside><section><h2>Próximos 60 días</h2>${d.upcoming.length ? `<ul class="plain">${d.upcoming.map(({ client, days }) => `<li><a href="/panel/clientes/${esc(client.id)}">${esc(fullName(client))}</a> ${esc(fmtDate(client.birthDate).slice(0, 5))}${days === 0 ? ', hoy' : ''}</li>`).join('')}</ul>` : '<p class="empty">Nadie que acepte promociones cumple años en estos días.</p>'}
<p class="help">${plural(d.sentThisYear, 'felicitación enviada', 'felicitaciones enviadas')} este año.${d.lastCheck ? ` Última revisión: ${esc(fmtDateTime(d.lastCheck))}.` : ''}</p></section></aside></div>`,
  };
}

// ── Correos ─────────────────────────────────────────────────────────────────

const MAIL_KINDS: Record<MailKind, string> = {
  cumpleaños: 'Felicitación', copia: 'Copia del consentimiento', justificante: 'Justificante', recuperacion: 'Recuperar contraseña', invitacion: 'Invitación al panel', prueba: 'Prueba',
};
const MAIL_STATUS: Record<Mail['status'], string> = { enviado: 'Enviado', simulado: 'Simulado', error: 'No ha salido' };
const mailStatus = (m: Mail): string => (m.status === 'error' ? `<b class="bad">${MAIL_STATUS.error}</b>` : MAIL_STATUS[m.status]);

/** `to: false` en la ficha de una persona: ya se sabe a quién van. */
export function mailRows(mails: Mail[], { to = true } = {}): string {
  if (!mails.length) return '<p class="empty">Todavía no se ha enviado ninguno.</p>';
  return `<table class="table"><thead><tr><th scope="col">Correo</th>${to ? '<th scope="col">Para</th>' : ''}<th scope="col">Fecha</th><th scope="col">Estado</th></tr></thead><tbody>
${mails.map((m) => `<tr data-href="/panel/correos/${esc(m.id)}"><td><a href="/panel/correos/${esc(m.id)}">${esc(MAIL_KINDS[m.kind])}</a><small>${esc(m.subject)}</small></td>${to ? `<td data-label="Para">${esc(m.to)}</td>` : ''}<td>${esc(fmtDateTime(m.createdAt))}</td><td>${mailStatus(m)}</td></tr>`).join('')}</tbody></table>`;
}

export function mailsPage(ctx: PanelContext, d: { page: Page<Mail>; live: boolean }): PanelView {
  return {
    title: 'Correos', sub: plural(d.page.total, 'correo', 'correos'), card: true,
    ...(d.live ? { actions: `<form method="post" action="/panel/correos/prueba"><button class="btn line" title="Llegará a ${esc(ctx.user.email)}">Enviarme uno de prueba</button></form>` } : {}),
    content: `${d.live ? '' : '<p class="notice"><b>Los correos no salen todavía.</b> Se guardan aquí para que veas cómo quedarán. Para enviarlos, ANAX tiene que conectar un buzón.</p>'}
${mailRows(d.page.rows)}${pager(d.page, '/panel/correos')}`,
  };
}

export function mailPage(_ctx: PanelContext, m: Mail): PanelView {
  return {
    title: MAIL_KINDS[m.kind], sub: fmtDateTime(m.createdAt), actions: '<a class="btn line" href="/panel/correos">Todos los correos</a>',
    content: `<section>${facts([['Para', m.to], ['Asunto', m.subject], ['Código', m.code && `${m.code}, hasta el ${fmtDate(m.validUntil)}`], ['Enlace hasta', !m.code && m.validUntil ? fmtDate(m.validUntil) : ''], ['Estado', { html: mailStatus(m) }], ['Motivo', m.error]])}</section>
<iframe class="mail" sandbox="allow-same-origin" srcdoc="${esc(m.html)}" title="El correo"></iframe>`,
  };
}

// ── Ajustes ─────────────────────────────────────────────────────────────────

/** Datos que salen en los documentos y todavía faltan. */
export function studioGaps(s: Studio): string[] {
  const needed: Array<[string, string]> = [['titular', s.legalName], ['NIF', s.cif], ['número de autorización', s.authorization], ['dirección', s.address], ['población', s.city], ['correo de contacto', s.email]];
  return needed.filter(([, v]) => !v).map(([k]) => k);
}

/** Una fila por persona, con lo que hace. Al final, una vacía: se puede añadir a alguien sin JavaScript. */
function team({ profile, studio: s }: PanelContext, error?: string): string {
  const row = (name: string, i: number): string => `<div class="person" role="group" aria-label="Persona ${i + 1}"><input name="artists[]" maxlength="80" autocomplete="off" value="${esc(name)}" placeholder="Nombre y apellidos" aria-label="Nombre y apellidos" aria-describedby="artists-help artists-error">
${profile.services.length > 1 ? `<div class="does">${profile.services.map((x) => `<label><input type="checkbox" name="does[]" value="${i}:${esc(x.key)}"${name && artistsFor(s, x.key).includes(name) ? ' checked' : ''}>${esc(tr(x.label, 'es'))}</label>`).join('')}</div>` : ''}</div>`;
  return `<section data-field="artists" class="${error ? 'bad' : ''}"><h2>Quién trabaja y qué hace</h2>
<p class="help" id="artists-help">Nombre y apellidos, como en su acreditación: salen en el consentimiento y en el justificante. En cada servicio solo se puede elegir a quien lo hace.</p>
<div class="team">${[...s.artists, ''].map(row).join('')}</div>${errorLine('artists', error)}
<p><button type="button" class="btn line" data-add-person>Añadir a otra persona</button></p></section>`;
}

export function settingsPage(ctx: PanelContext, { errors = {} }: { errors?: FormErrors } = {}): PanelView {
  const { profile, studio: s } = ctx;
  return {
    title: 'Ajustes', sub: 'Salen en el formulario, en los documentos y en los correos nuevos. Lo ya firmado no cambia.',
    content: `<form method="post" action="/panel/ajustes" id="settings" class="wide">
<section><h2>Datos del estudio</h2>
<div class="pair even">${field('name', 'Nombre comercial', input('maxlength="80" required', s.name), { error: errors.name })}${field('legalName', 'Titular', input('maxlength="120"', s.legalName), { help: 'Nombre y apellidos o razón social.' })}</div>
<div class="pair even">${field('cif', 'NIF', input('maxlength="20"', s.cif))}${field('authorization', 'Número de autorización', input('maxlength="60"', s.authorization), { help: 'El de la autorización municipal o sanitaria. Es obligatorio en el justificante.' })}</div>
<div class="pair even">${field('address', 'Dirección', input('maxlength="120"', s.address))}${field('city', 'Código postal y población', input('maxlength="60"', s.city))}</div>
<div class="pair even">${field('phone', 'Teléfono', input('type="tel" maxlength="30"', s.phone))}${field('email', 'Correo de contacto', input('type="email" maxlength="120"', s.email), { help: 'También para quien quiera ver o borrar sus datos.', error: errors.email })}</div></section>
<section data-field="services" class="${errors.services ? 'bad' : ''}"><h2>Servicios</h2>${profile.services.map((x) => checkbox('services[]', `<b>${esc(tr(x.label, 'es'))}</b> ${esc(tr(x.summary, 'es'))}`, { id: `service-${x.key}`, value: x.key, checked: s.services.includes(x.key) })).join('')}${errorLine('services', errors.services)}
${checkbox('adultsOnly', '<b>Solo mayores de 18 años</b>', { checked: s.adultsOnly, help: 'El formulario no deja firmar a nadie más joven, tampoco con su madre, su padre o su tutor.' })}</section>
${team(ctx, errors.artists)}
<section><h2>Marca</h2>
<div class="field"><label for="color">Color</label><p class="help" id="color-help">Para la cabecera del formulario, los botones, los correos y los documentos.</p><input type="color" id="color" name="color" value="${esc(s.color)}" aria-describedby="color-help"></div>
<div class="field"><label for="logo-file">Logo</label><p class="help" id="logo-help">PNG o JPG, hasta 400 KB. Mejor con fondo transparente.</p>
<div id="logo-preview">${s.logo ? `<img src="${esc(s.logo)}" alt="Logo actual">` : ''}</div>
<input type="file" id="logo-file" accept="image/png,image/jpeg" aria-describedby="logo-help logo-error"><input type="hidden" name="logo" id="logo-data" value="${esc(s.logo ?? '')}">
<button type="button" class="btn plain" id="logo-remove"${s.logo ? '' : ' hidden'}>Quitar el logo</button>${errorLine('logo', errors.logo)}</div></section>
<div class="actions"><button class="btn">Guardar los ajustes</button></div></form>`,
  };
}

// ── Cuentas ─────────────────────────────────────────────────────────────────

export function usersPage({ user: me }: PanelContext, { users, errors = {}, values = {} }: { users: StudioUser[]; errors?: FormErrors; values?: FormValues }): PanelView {
  return {
    title: 'Usuarios', sub: 'Quién puede entrar al panel',
    content: `<div class="columns"><div class="card"><table class="table"><thead><tr><th scope="col">Persona</th><th scope="col">Rol</th><th scope="col">Acceso</th><th scope="col"><span class="sr">Acciones</span></th></tr></thead><tbody>
${users.map((u) => `<tr><td><b>${esc(u.name)}</b>${u.id === me.id ? ' (tú)' : ''}<small>${esc(u.email)}</small></td><td>${u.role === 'dueño' ? 'Dueño' : 'Empleado'}</td><td>${u.active ? 'Activo' : 'Retirado'}</td>
<td>${u.role === 'empleado' ? `<form method="post" action="/panel/usuarios/${esc(u.id)}/${u.active ? 'baja' : 'alta'}"><button class="btn line">${u.active ? 'Retirar el acceso' : 'Devolver el acceso'}<span class="sr"> a ${esc(u.name)}</span></button></form>` : ''}</td></tr>`).join('')}</tbody></table>
<p class="help">Los empleados comprueban, registran sesiones y consultan clientes y el libro de registro. No ven los correos, los cumpleaños ni los ajustes, y no pueden descargar ni borrar los datos de nadie.</p></div>
<aside><section><h2>Dar acceso a un empleado</h2><form method="post" action="/panel/usuarios">
${field('name', 'Nombre', input('maxlength="80" required', value(values, 'name')), { error: errors.name })}
${field('email', 'Correo', input('type="email" maxlength="160" autocomplete="off" required', value(values, 'email')), { error: errors.email })}
${field('password', 'Contraseña para la primera vez', input(`type="password" minlength="${MIN_PASSWORD}" autocomplete="new-password" required`), { error: errors.password, help: `Al menos ${MIN_PASSWORD} caracteres. Dásela en persona y pídele que la cambie en «Mi cuenta».` })}
<button class="btn">Dar acceso</button></form></section></aside></div>`,
  };
}

export function accountPage({ user }: PanelContext, { errors = {} }: { errors?: FormErrors } = {}): PanelView {
  return {
    title: 'Mi cuenta', sub: `${user.name}, ${user.email}`,
    content: passwordForm('/panel/cuenta/contrasena', user, errors),
  };
}

/** Cambio de contraseña, también para el equipo de ANAX. Con una provisional, lo primero que se ve al entrar. */
export function passwordForm(action: string, user: AnaxUser, errors: FormErrors): string {
  return `${user.passwordUntil ? '<p class="notice"><b>Cambia la contraseña para empezar.</b> La que te hemos dado es provisional. Elige una que solo sepas tú.</p>' : ''}<form method="post" action="${action}" class="card narrow"><h2>Cambiar la contraseña</h2><p>Se cerrará la sesión en los demás dispositivos.</p>
${field('current', 'Contraseña actual', input('type="password" autocomplete="current-password" required'), { error: errors.current })}
${field('password', 'Contraseña nueva', input(`type="password" autocomplete="new-password" minlength="${MIN_PASSWORD}" required`), { error: errors.password, help: `Al menos ${MIN_PASSWORD} caracteres.` })}
${field('repeat', 'Repite la nueva', input('type="password" autocomplete="new-password" required'), { error: errors.repeat })}
<button class="btn">Cambiar la contraseña</button></form>`;
}

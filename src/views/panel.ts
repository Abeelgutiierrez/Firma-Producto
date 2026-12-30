// Panel del estudio: el marco, la portada «Hoy» y las piezas que comparten todas las pantallas.
import { isBlockedConsent } from '../domain/blocking.js';
import { webLogo } from '../domain/brand.js';
import { serviceLabel } from '../domain/texts.js';
import type { Client, Consent, Product, StatusGroup, Studio, StudioUser } from '../domain/types.js';
import { can } from '../domain/users.js';
import type { Permission } from '../domain/users.js';
import { esc, fmtDate, fmtDateTime, fmtLongDate, todayIso } from '../domain/util.js';
import type { BusinessProfile } from '../profile/types.js';
import type { ConsentStats, Page } from '../storage/store.js';
import { anaxLogo, icon, page, statusBadge, studioTitle } from './layout.js';

export interface PanelContext {
  profile: BusinessProfile;
  studio: Studio;
  user: StudioUser;
  /** Los correos salen de verdad. Si no, no se promete ninguno: los documentos se dan en papel. */
  mails: boolean;
}

export interface PanelView {
  title: string;
  /** Bajo el título. El texto lo escapa el marco; si se da como HTML, ya viene escapado. */
  sub?: string | { html: string };
  /** HTML a la derecha del título. */
  actions?: string;
  /** Todo el contenido va en una sola tarjeta. Si no, cada <section> es una. */
  card?: boolean;
  content: string;
}

export interface Flash {
  type: 'ok' | 'bad';
  text: string;
}

export type FormErrors = Record<string, string>;
/** Lo que se escribió en un formulario que ha vuelto con errores. */
export type FormValues = Record<string, unknown>;
export const value = (values: FormValues, key: string, fallback = ''): string => (typeof values[key] === 'string' ? values[key] : fallback);

type Section = 'hoy' | 'consentimientos' | 'clientes' | 'registro' | 'qr' | 'cumpleanos' | 'correos' | 'ajustes' | 'usuarios';
export type NavKey = Section | 'cuenta';

/** Apartado, texto y permiso que hace falta (null: todos). */
const NAV: Array<[key: Section, href: string, label: string, permission: Permission | null]> = [
  ['hoy', '/panel', 'Hoy', null],
  ['consentimientos', '/panel/consentimientos', 'Consentimientos', 'consentimientos'],
  ['clientes', '/panel/clientes', 'Clientes', 'clientes'],
  ['registro', '/panel/registro', 'Libro de registro', 'registro'],
  ['qr', '/panel/qr', 'Código QR y tableta', 'qr'],
  ['cumpleanos', '/panel/cumpleanos', 'Cumpleaños', 'cumpleanos'],
  ['correos', '/panel/correos', 'Correos', 'correos'],
  ['ajustes', '/panel/ajustes', 'Ajustes', 'ajustes'],
  ['usuarios', '/panel/usuarios', 'Usuarios', 'usuarios'],
];

/** «Aguja Fina Tattoo» → «AF». */
const initials = (name: string): string => name.split(/\s+/).filter((w) => /^\p{L}/u.test(w)).slice(0, 2).map((w) => w.charAt(0).toLocaleUpperCase('es')).join('') || name.charAt(0);

export function shell({ profile, studio, user }: PanelContext, active: NavKey, view: PanelView, flash: Flash | null = null): string {
  const links = NAV.filter(([key, , , perm]) => (!perm || can(user, perm)) && (key !== 'cumpleanos' || profile.options.marketing));
  const logo = webLogo(profile, studio);
  const body = `<a class="skip" href="#main">Ir al contenido</a>
<div class="panel">
<header class="side">
<a class="home" href="/panel">${anaxLogo()}</a>
<button type="button" class="btn line menu" aria-expanded="false" aria-controls="menu">Menú</button>
<nav id="menu" aria-label="Panel">
<div class="studio">${logo ? `<img src="${esc(logo)}" alt="">` : `<span class="initials" aria-hidden="true">${esc(initials(studio.name))}</span>`}<p><b>${esc(studio.name)}</b><small>${esc(user.name)}</small></p></div>
<ul>${links.map(([key, href, label]) => `<li><a href="${href}"${key === active ? ' aria-current="page"' : ''}>${icon(key)}${label}</a></li>`).join('')}</ul>
<div class="me"><a href="/panel/cuenta"${active === 'cuenta' ? ' aria-current="page"' : ''}>Mi cuenta</a>
<form method="post" action="/panel/logout"><button class="btn line">Cerrar sesión</button></form></div>
</nav>
</header>
<main id="main">
${flash ? `<p class="notice ${flash.type}" role="${flash.type === 'bad' ? 'alert' : 'status'}">${esc(flash.text)}</p>` : ''}
<div class="title"><div><h1>${esc(view.title)}</h1>${view.sub ? `<p>${htmlOf(view.sub)}</p>` : ''}</div>${view.actions ? `<div class="actions">${view.actions}</div>` : ''}</div>
${studio.status === 'pendiente' ? '<p class="notice"><b>El formulario todavía no recibe firmas.</b> Puedes preparar los datos, el equipo y el cartel. Se abrirá cuando ANAX registre el contrato de encargado del tratamiento.</p>' : ''}
${view.card ? `<div class="card">${view.content}</div>` : view.content}
</main>
</div>`;
  return page({ profile, title: studioTitle(view.title, studio), body, brand: studio.color, bodyClass: 'app', top: '#000000', scripts: ['panel.js'] });
}

// ── Piezas ──────────────────────────────────────────────────────────────────

export const fullName = (c: Pick<Client, 'firstName' | 'lastName'>): string => `${c.firstName} ${c.lastName}`;

const htmlOf = (v: string | { html: string }): string => (typeof v === 'string' ? esc(v) : v.html);

/** «hoy, 17:51», «ayer, 10:20» o «24/12/2026». */
export function when(iso: string, now = new Date()): string {
  const day = todayIso(new Date(iso));
  const time = fmtDateTime(iso).slice(11);
  if (day === todayIso(now)) return `hoy, ${time}`;
  if (day === todayIso(new Date(now.getTime() - 86400000))) return `ayer, ${time}`;
  return fmtDate(iso);
}

export const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** Datos en pareja. Los vacíos no salen. Los valores son texto, salvo los que se den ya como HTML. */
export function facts(items: Array<[label: string, value: string | { html: string } | null | undefined]>): string {
  const rows = items.map(([k, v]) => (v ? `<div><dt>${esc(k)}</dt><dd>${htmlOf(v)}</dd></div>` : '')).filter(Boolean);
  return rows.length ? `<dl class="facts">${rows.join('')}</dl>` : '';
}

export function searchBox(action: string, q: string, label: string, extra = ''): string {
  return `<form class="search" method="get" action="${action}" role="search"><label class="sr" for="q">${esc(label)}</label>
<input type="search" id="q" name="q" value="${esc(q)}" placeholder="${esc(label)}">${extra}<button class="btn line">Buscar</button></form>`;
}

/** Enlaces a las demás páginas de una lista. `query`: el resto de los parámetros. */
export function pager(p: Pick<Page<unknown>, 'page' | 'size' | 'total'>, path: string, query: Record<string, string> = {}): string {
  const pages = Math.ceil(p.total / p.size);
  if (pages <= 1) return '';
  const link = (n: number, label: string): string => `<a class="btn line" href="${esc(`${path}?${new URLSearchParams({ ...Object.fromEntries(Object.entries(query).filter(([, v]) => v)), pagina: String(n) }).toString()}`)}">${label}</a>`;
  return `<nav class="pager" aria-label="Páginas">${p.page > 1 ? link(p.page - 1, 'Anteriores') : ''}<span>Página ${p.page} de ${pages}</span>${p.page < pages ? link(p.page + 1, 'Siguientes') : ''}</nav>`;
}

/** `client`: en la ficha de una persona. No se repite su nombre y se dice cuáles están bloqueados. */
export function consentTable(profile: BusinessProfile, consents: Consent[], { client = null as Client | null, empty = 'Todavía no hay consentimientos.' } = {}): string {
  const who = !client;
  if (!consents.length) return `<p class="empty">${esc(empty)}</p>`;
  return `<table class="table"><thead><tr>${who ? '<th scope="col">Persona</th>' : ''}<th scope="col">Servicio</th><th scope="col">Con</th><th scope="col">Firmado</th><th scope="col">Estado</th></tr></thead><tbody>
${consents.map((c) => {
    const href = `/panel/consentimientos/${esc(c.id)}`;
    const service = `${esc(serviceLabel(profile, c.service))}<small>${esc(c.zone)}</small>`;
    return `<tr data-href="${href}">${who ? `<td><a href="${href}">${esc(c.signerName)}</a><small>${esc(c.signerDocument)}${c.represented === 'menor' ? ', menor de edad' : ''}</small></td><td>${service}</td>` : `<td><a href="${href}">${esc(serviceLabel(profile, c.service))}</a><small>${esc(c.zone)}</small></td>`}
<td data-label="Con">${esc(c.artist)}</td><td data-label="Firmado">${esc(when(c.signedAt))}</td><td>${statusBadge(c.status)}${client && isBlockedConsent(c, client) ? '<small>Bloqueado</small>' : ''}</td></tr>`;
  }).join('')}</tbody></table>`;
}

/** Lote, caducidad y registro de un producto, en una frase. Es HTML: cada dato se queda entero en su línea si cabe. */
export const productDetail = (p: Product): string =>
  [p.lot && `lote ${p.lot}`, p.expiry && `caduca ${fmtDate(p.expiry) || p.expiry}`, p.registration && `registro ${p.registration}`].filter(Boolean)
    .map((x, i) => (i ? x : x.charAt(0).toUpperCase() + x.slice(1))).map((x) => (x.length > 28 ? esc(x) : `<span class="whole">${esc(x)}</span>`)).join(', ');

// ── Hoy ─────────────────────────────────────────────────────────────────────

export interface Upcoming {
  client: Client;
  days: number;
}

export interface TodayData {
  stats: ConsentStats;
  /** Personas con ficha. */
  clients: number;
  latest: Consent[];
  /** Firmados que nadie ha comprobado todavía. */
  toReview: Page<Consent>;
  /** Comprobados: listos para empezar o a falta de sesiones. */
  toWork: Page<Consent>;
  /** Cumpleaños de los próximos días, para quien puede verlos. */
  birthdays: Upcoming[];
  /** Datos del estudio que faltan y salen en los documentos. */
  gaps: string[];
}

function queue(profile: BusinessProfile, p: Page<Consent>, path: string, action: (c: Consent) => string): string {
  return `<ol class="queue">${p.rows.map((c) => `<li><a href="/panel/consentimientos/${esc(c.id)}/${path}"><b>${esc(c.signerName)}</b>
<span>${esc(serviceLabel(profile, c.service))}, ${esc(c.zone)}</span><span>Con ${esc(c.artist)}</span><span>${c.status === 'aplazado' ? 'Aplazado, firmado' : 'Firmado'} ${esc(when(c.signedAt))}</span><span class="go">${esc(action(c))}</span></a></li>`).join('')}</ol>`;
}

export function today({ profile, studio }: PanelContext, d: TodayData): PanelView {
  const more = (p: Page<Consent>, estado: StatusGroup): string => (p.total > p.rows.length ? `<p><a href="/panel/consentimientos?estado=${estado}">Ver los ${p.total}</a></p>` : '');
  const gaps = d.gaps.length ? `<p class="notice bad"><b>Faltan datos que tienen que salir en los documentos:</b> ${esc(d.gaps.join(', '))}. <a href="/panel/ajustes">Completar en Ajustes</a></p>` : '';
  const birthdays = d.birthdays.length ? `<section><h2>Cumpleaños de esta semana</h2><ul class="plain">${d.birthdays.map(({ client, days }) =>
    `<li><a href="/panel/clientes/${esc(client.id)}">${esc(fullName(client))}</a> ${days === 0 ? 'hoy' : days === 1 ? 'mañana' : `dentro de ${days} días`}</li>`).join('')}</ul></section>` : '';
  const { stats } = d;
  const headline = stats.today ? `Hoy ${stats.today === 1 ? 'se ha firmado 1 consentimiento' : `se han firmado ${stats.today} consentimientos`} y no has archivado ni un papel.`
    : 'Hoy todavía no ha firmado nadie. En cuanto alguien lo haga, lo verás aquí.';
  const figure = (n: number, label: string): string => `<div><dt>${label}</dt><dd>${n}</dd></div>`;
  const content = `${gaps}
<div class="hero"><div><p class="live">Tu estudio hoy</p><h2>${headline}</h2><a class="btn" href="/panel/consentimientos">Ver consentimientos</a></div>
<dl>${figure(stats.today, 'firmados hoy')}${figure(stats.month, 'este mes')}${figure(d.clients, d.clients === 1 ? 'cliente en la ficha' : 'clientes en la ficha')}</dl></div>
<div class="halves">
<section><h2>Por comprobar</h2>
${d.toReview.rows.length ? queue(profile, d.toReview, 'comprobar', () => 'Comprobar') + more(d.toReview, 'esperando') : '<p class="empty">Nadie está esperando. Cuando alguien firme, aparecerá aquí.</p>'}</section>
<section><h2>Listos para trabajar</h2>
${d.toWork.rows.length ? queue(profile, d.toWork, 'sesion', (c) => (c.status === 'listo' ? 'Registrar la sesión' : 'Registrar otra sesión')) + more(d.toWork, 'trabajo') : '<p class="empty">No queda ninguna sesión por registrar.</p>'}</section></div>
<section><div class="card-head"><h2>Últimos consentimientos</h2><a class="btn line small" href="/panel/consentimientos">Ver todos</a></div>${consentTable(profile, d.latest)}</section>
${birthdays}`;
  return {
    title: 'Hoy', sub: fmtLongDate(todayIso()), content,
    actions: `<a class="btn line" href="/panel/qr">QR del mostrador</a><a class="btn" href="/s/${esc(studio.slug)}?modo=mostrador" target="_blank" rel="noopener">Abrir formulario${icon('externo')}</a>`,
  };
}

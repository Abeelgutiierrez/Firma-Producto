// Páginas públicas: portada, formulario de consentimiento, documentos del cliente, avisos y acceso al panel.
import { bodyHtml } from '../domain/body.js';
import { headerLogo } from '../domain/brand.js';
import { artistsFor, offeredServices, signableTexts } from '../domain/texts.js';
import type { TextSection } from '../domain/texts.js';
import type { DocumentInfo, Studio } from '../domain/types.js';
import { MIN_PASSWORD } from '../domain/users.js';
import { esc, fmtDateTime, fmtLongDate } from '../domain/util.js';
import { dict } from '../i18n/index.js';
import { tr } from '../profile/types.js';
import type { BusinessProfile, HealthQuestion, Lang, ServiceDefinition } from '../profile/types.js';
import { anaxLogo, bars, brandMark, checkbox, errorLine, field, icon, input, jsonScript, page, select, studioTitle, textarea } from './layout.js';

/** Lo que necesita cualquier página de un estudio. */
export interface StudioView {
  profile: BusinessProfile;
  studio: Studio;
  lang: Lang;
}

function languageLinks(profile: BusinessProfile, lang: Lang, query = ''): string {
  if (profile.languages.length < 2) return '';
  return `<nav class="langs" aria-label="${esc(dict(lang).form.language)}">${profile.languages.map((l) => `<a href="?${query}lang=${l}" lang="${l}" hreflang="${l}"${l === lang ? ' aria-current="true"' : ''}>${esc(dict(l).name)}</a>`).join('')}</nav>`;
}

/** Logo o nombre del estudio. */
function mark(profile: BusinessProfile, studio: Studio): string {
  const logo = headerLogo(profile, studio);
  return `<span class="mark">${brandMark(logo?.src ?? null, studio.name, logo?.plate)}</span>`;
}

/** Cabecera del color de la marca, con el nombre del estudio. La tarjeta de debajo se monta sobre ella. */
function banner({ profile, studio, lang }: StudioView, o: { languages?: boolean; query?: string; heading?: boolean } = {}): string {
  const tag = o.heading ? 'h1' : 'p';
  return `<header class="banner">${o.languages ? languageLinks(profile, lang, o.query) : ''}<${tag}>${mark(profile, studio)} <span class="kicker">${esc(dict(lang).form.kicker)}</span></${tag}></header>`;
}

function footer({ studio, lang }: StudioView): string {
  const t = dict(lang).legal;
  const at = `/s/${esc(studio.slug)}`;
  return `<footer class="foot"><p>${esc([studio.name, studio.address, studio.city].filter(Boolean).join(', '))}</p>
<p><a href="${at}/privacidad?lang=${lang}">${esc(t.privacy)}</a> <a href="${at}/aviso-legal?lang=${lang}">${esc(t.notice)}</a></p>${anaxLogo()}</footer>`;
}

/** Página corta de un estudio: un mensaje en la tarjeta. */
function studioPage(v: StudioView, title: string, main: string, o: { languages?: boolean; kiosk?: boolean; head?: string; cls?: string } = {}): string {
  return page({
    profile: v.profile, lang: v.lang, title: studioTitle(title, v.studio), brand: v.studio.color, bodyClass: `public${o.kiosk ? ' kiosk' : ''}`, head: o.head ?? '',
    body: `${banner(v, { languages: o.languages ?? false })}<main class="sheet ${o.cls ?? ''}">${main}</main>${o.kiosk ? `<footer class="foot">${anaxLogo()}</footer>` : footer(v)}`,
  });
}

// ── Portada ─────────────────────────────────────────────────────────────────

export interface LandingInput {
  profile: BusinessProfile;
  lang: Lang;
  /** Instalación de un solo estudio: su puerta de entrada. */
  studio: Studio | null;
  /** Estudios de la demo. Vacío fuera de ella: una instalación real no enseña quién la usa. */
  demo: Studio[];
  /** Hay datos de la empresa que presta el programa: se enlazan sus avisos legales. */
  legal: boolean;
}

export function landing({ profile, lang, studio, demo, legal }: LandingInput): string {
  const { brand } = profile;
  const { welcome } = brand;
  const start = { es: 'Empezar', ca: 'Començar' }[lang];
  const panel = { es: 'Panel del estudio', ca: 'Panell de l’estudi' }[lang];
  const actions = studio
    ? `<a class="btn" href="/s/${esc(studio.slug)}?lang=${lang}">${start}</a> <a class="btn line" href="/panel">${panel}</a>`
    : `<a class="btn" href="/panel">${{ es: 'Entrar al panel', ca: 'Entrar al panell' }[lang]}</a>`;
  const demoList = demo.length ? `<section class="demo"><h2>Demostración</h2>
<p>Los datos son ficticios. Abre el formulario en el móvil, firma y mira cómo llega al panel.</p>
<ul>${demo.map((d) => `<li><b>${esc(d.name)}</b><span><a href="/s/${esc(d.slug)}">Formulario</a> <a href="/panel/login">Panel</a></span></li>`).join('')}</ul></section>` : '';
  const image = welcome.image ? `<img class="welcome-image" src="/marca/${encodeURI(welcome.image.src)}" alt="${esc(tr(welcome.image.alt, lang))}">` : '';
  const legalLinks = studio ? `<a href="/s/${esc(studio.slug)}/privacidad?lang=${lang}">${esc(dict(lang).legal.privacy)}</a> <a href="/s/${esc(studio.slug)}/aviso-legal?lang=${lang}">${esc(dict(lang).legal.notice)}</a>` : legal ? PLATFORM_LINKS : '';
  // La portada es de ANAX: negra. Con un solo estudio, arriba va su nombre y ANAX firma al pie.
  const body = `<header class="masthead">${studio ? mark(profile, studio) : anaxLogo()}${languageLinks(profile, lang)}</header>
<main class="welcome${welcome.image ? ' with-image' : ''}">
<div><h1>${esc(tr(welcome.title, lang)).replace(/\n/g, '\n<br>')}</h1>
<p>${esc(tr(welcome.text, lang))}</p>
<div class="actions">${actions}</div></div>
${image}</main>${demoList}<footer class="foot">${studio ? anaxLogo() : ''}${legalLinks ? `<p>${legalLinks}</p>` : ''}</footer>`;
  return page({ profile, lang, title: studio?.name ?? brand.name, body, brand: studio?.color, bodyClass: 'landing', top: '#000000' });
}

const PLATFORM_LINKS = '<a href="/privacidad">Privacidad</a> <a href="/aviso-legal">Aviso legal</a>';

// ── Formulario de consentimiento ────────────────────────────────────────────

function healthQuestion(q: HealthQuestion, lang: Lang): string {
  const t = dict(lang).form;
  const key = `health.${q.key}`;
  const option = (value: string, label: string): string => `<label><input type="radio" name="${key}" value="${value}" aria-describedby="${key}-error"><span>${esc(label)}</span></label>`;
  return `<div class="question" data-question="${esc(q.key)}" hidden>
<div class="ask" role="radiogroup" aria-labelledby="${key}-label" data-field="${key}"><span id="${key}-label">${esc(tr(q.label, lang))}</span>
<div class="yesno">${option('no', t.no)}${option('si', t.yes)}</div>${errorLine(key)}</div>
${field(`details.${q.key}`, t.health.detail, textarea('rows="2" maxlength="500"'), { cls: 'detail' }).replace('<div class="field', '<div hidden class="field')}
</div>`;
}

const infoHtml = (sections: TextSection[], cls = ''): string => sections.map((s) => `<section${cls}><h3>${esc(s.titulo)}</h3>${bodyHtml(s.texto)}</section>`).join('');

/** Lo que cambia con el servicio elegido. JavaScript enseña solo el bloque del que toque. */
function serviceFields(s: ServiceDefinition, studio: Studio, lang: Lang): string {
  const id = (k: string): string => `${s.key}.${k}`;
  const { optional, what } = dict(lang).form;
  const people = artistsFor(studio, s.key);
  return `<div class="service-fields" data-service="${esc(s.key)}" hidden>
${studio.artists.length ? field('artist', what.artist, select(people.map((a) => [a, a]), people.length === 1 ? people[0] : '', what.choose), { id: id('artist') }) : ''}
${field('zone', tr(s.zone.label, lang), input('maxlength="120"'), { id: id('zone'), help: tr(s.zone.hint, lang) })}
${field('description', tr(s.description.label, lang), textarea('rows="3" maxlength="600"'), { id: id('description'), help: tr(s.description.hint, lang), ...(s.description.required ? {} : { optional }) })}
${s.fields.map((f) => {
    const name = `fields.${f.key}`;
    const o = { id: id(name), ...(f.help ? { help: tr(f.help, lang) } : {}), ...(f.required ? {} : { optional }) };
    if (f.type === 'opciones') return field(name, tr(f.label, lang), select((f.options ?? []).map((x) => [x.value, tr(x.label, lang)]), '', what.choose), o);
    return field(name, tr(f.label, lang), f.type === 'parrafo' ? textarea('rows="3" maxlength="600"') : input('maxlength="600"'), o);
  }).join('')}</div>`;
}

/** La fecha de nacimiento en tres huecos: se escribe antes que buscando el año en un calendario. */
function birthField(lang: Lang, o: { autocomplete?: boolean; error?: string } = {}): string {
  const w = dict(lang).form.who;
  const part = (name: string, label: string, token: string, len: number): string =>
    `<span><label for="${name}">${esc(label)}</label><input id="${name}" name="${name}" inputmode="numeric" pattern="[0-9]*" maxlength="${len}" autocomplete="${o.autocomplete ? token : 'off'}" aria-describedby="birthDate-error"${o.error ? ` aria-invalid="true"${name === 'birthDay' ? ' autofocus' : ''}` : ''}></span>`;
  return `<div class="field birth" role="group" aria-labelledby="birth-label" data-field="birthDate"><span class="label" id="birth-label">${esc(w.birth)}</span>
<div class="birth-parts">${part('birthDay', w.day, 'bday-day', 2)}${part('birthMonth', w.month, 'bday-month', 2)}${part('birthYear', w.year, 'bday-year', 4)}</div>${errorLine('birthDate', o.error)}</div>`;
}

const STEPS = 5;

export function consentForm(v: StudioView & { kiosk: boolean }): string {
  const { profile, studio, lang, kiosk } = v;
  const t = dict(lang);
  const f = t.form;
  const { options } = profile;
  const services = offeredServices(profile, studio);
  const texts = new Map(services.map((s) => [s.key, signableTexts(profile, studio, s, lang)]));
  const common = profile.consent.sections.length;
  // En la tableta del mostrador el navegador no debe ofrecer los datos de quien firmó antes.
  const auto = (token: string): string => `autocomplete="${kiosk ? 'off' : token}"`;
  const documentFields = (prefix: string, key: string): string => `<div class="pair document">
${field(`${prefix}documentType`, f.who.documentType, select([['dni', f.who.dni], ['otro', f.who.other]]), { field: `${key}documentType` })}
${field(`${prefix}document`, key ? f.guardian.document : f.who.document, input('maxlength="40" autocapitalize="characters" autocomplete="off" spellcheck="false"'), { field: `${key}document` })}</div>`;
  const questions = [...new Map(services.flatMap((s) => s.health).map((q) => [q.key, q])).values()];
  const step = (n: number, title: string, lead: string, body: string): string => `<section class="step" data-step="${n}" aria-labelledby="step-${n}"${n ? ' hidden' : ''}>
<h2 id="step-${n}" tabindex="-1">${esc(title)}</h2>${lead ? `<p class="lead">${esc(lead)}</p>` : ''}
<div class="step-body">${body}</div></section>`;
  const pad = (key: string, label: string): string => `<div class="signature" data-field="${key}">
<b class="label" id="${key}-label">${esc(label)}</b>
<div class="pad" id="${key}-pad"><canvas role="img" aria-labelledby="${key}-label" aria-describedby="${key}-error"></canvas><span class="pad-hint">${esc(f.sign.here)}</span></div>
<div class="pad-foot"><span data-today></span><button type="button" class="btn plain" data-clear="${key}">${esc(f.sign.clear)}</button></div>
${errorLine(key)}</div>`;

  const who = `${`<div class="pair">${field('firstName', f.who.firstName, input(`maxlength="80" ${auto('given-name')}`))}${field('lastName', f.who.lastName, input(`maxlength="120" ${auto('family-name')}`))}</div>`}
${documentFields('', '')}
${birthField(lang, { autocomplete: !kiosk })}
<div class="pair even">${field('phone', f.who.phone, input(`type="tel" maxlength="30" ${auto('tel')}`))}
${field('email', f.who.email, input(`type="email" maxlength="160" ${auto('email')}`), { help: f.who.emailHelp, optional: f.optional })}</div>
${options.askAddress ? field('address', f.who.address, input(`maxlength="200" ${auto('street-address')}`), { optional: f.optional }) : ''}
${options.supportedAdults ? checkbox('supported', `${esc(f.who.supported)}`, { help: f.who.supportedHelp }) : ''}
<div id="guardian" class="aside" hidden>
<h3 id="guardian-title"></h3><p id="guardian-lead"></p>
<div class="pair">${field('g_name', f.guardian.name, input('maxlength="200" autocomplete="off"'), { field: 'guardian.name' })}
${field('g_relation', f.guardian.relation, select([], '', f.guardian.choose), { field: 'guardian.relation' })}</div>
${documentFields('g_', 'guardian.')}
${checkbox('g_maturityCert', esc(f.guardian.maturity), { field: 'guardian.maturityCert', help: f.guardian.maturityHelp })}
</div>`;

  const what = `<div class="services" role="radiogroup" aria-labelledby="service-label" data-field="service"><span class="label" id="service-label">${esc(f.what.service)}</span>
${services.map((s) => `<label class="service"><input type="radio" name="service" value="${esc(s.key)}"${services.length === 1 ? ' checked' : ''} aria-describedby="service-error"><span><b>${esc(tr(s.label, lang))}</b> ${esc(tr(s.summary, lang))}${s.minAge > 0 ? `<small class="too-young" hidden>${esc(f.what.minAge(s.minAge))}</small>` : ''}</span></label>`).join('')}
${errorLine('service')}</div>
${services.map((s) => serviceFields(s, studio, lang)).join('')}`;

  const info = `<div class="reading scroll" id="info" role="region" tabindex="0" aria-labelledby="step-3">${services.map((s) => {
    const list = texts.get(s.key);
    if (!list) return '';
    const own = common ? list.information.slice(0, -common) : list.information;
    return `<div data-service="${esc(s.key)}" hidden>${infoHtml(own)}${infoHtml([list.minors], ' data-minors hidden')}${infoHtml(common ? list.information.slice(-common) : [])}</div>`;
  }).join('')}</div>`;

  // Los permisos no dependen del servicio, salvo que su texto lo nombre: se enseña el del elegido.
  const perService = (pick: (x: NonNullable<ReturnType<typeof texts.get>>) => string): string => services.map((s) => {
    const x = texts.get(s.key);
    return x ? `<span data-service="${esc(s.key)}" hidden>${esc(pick(x))}</span>` : '';
  }).join('');
  const sign = `<dl class="summary"><div><dt>${esc(f.sign.you)}</dt><dd data-sum="you"></dd></div><div hidden><dt>${esc(f.sign.withYou)}</dt><dd data-sum="guardian"></dd></div><div><dt>${esc(f.sign.service)}</dt><dd data-sum="service"></dd></div>
<div><dt>${esc(f.sign.zone)}</dt><dd data-sum="zone"></dd></div><div><dt>${esc(f.sign.artist)}</dt><dd data-sum="artist"></dd></div></dl>
<div class="declarations"><p>${esc(f.sign.declarations)}</p>
${services.map((s) => `<ul data-service="${esc(s.key)}" hidden>${(texts.get(s.key)?.declarations ?? []).map((d) => `<li>${esc(d)}</li>`).join('')}</ul>`).join('')}</div>
${checkbox('c_read', perService((x) => x.read), { field: 'checks.read' })}
${checkbox('c_privacy', perService((x) => x.privacy), { field: 'checks.privacy' })}
${options.marketing ? checkbox('c_marketing', `${perService((x) => x.marketing)} <small>(${esc(f.optional)})</small>`, { field: 'checks.marketing' }) : ''}
${options.images ? checkbox('c_images', `${perService((x) => x.images)} <small>(${esc(f.optional)})</small>`, { field: 'checks.images' }) : ''}
${pad('signature', f.sign.yours)}
<div id="guardian-signature" hidden>${pad('guardianSignature', f.sign.theirs(''))}</div>
<p class="help">${esc(f.sign.paper)}</p>`;

  const config = {
    slug: studio.slug, lang, kiosk, idle: options.kioskIdleSeconds,
    steps: Array.from({ length: STEPS }, (_, i) => f.stepOf(i + 1, STEPS)),
    services: Object.fromEntries(services.map((s) => [s.key, {
      label: tr(s.label, lang), minAge: s.minAge, tooYoung: t.errors.minAge(tr(s.label, lang), s.minAge),
      health: s.health.map((h) => h.key), description: s.description.required, fields: s.fields.filter((x) => x.required).map((x) => x.key),
    }])),
    artist: studio.artists.length ? null : studio.name, adultsOnly: studio.adultsOnly,
    guardian: { menor: { title: f.guardian.minorTitle, lead: f.guardian.minorLead, relations: f.guardian.minorRelations }, apoyo: { title: f.guardian.supportTitle, lead: f.guardian.supportLead, relations: f.guardian.supportRelations } },
    text: { next: f.next, submit: f.sign.submit, sending: f.sign.sending, theirs: f.sign.theirs('{name}'), idle: f.idle.text('{n}'), ...f.failed },
    errors: Object.fromEntries(Object.entries(t.errors).filter(([, x]) => typeof x === 'string')),
  };
  const idle = kiosk ? `<dialog id="idle"><h2>${esc(f.idle.title)}</h2><p id="idle-text"></p><button type="button" class="btn">${esc(f.idle.stay)}</button></dialog>` : '';
  const body = `${banner(v, { languages: true, query: kiosk ? 'modo=mostrador&amp;' : '', heading: true })}
<main class="sheet">${bars(STEPS, 1)}<p class="step-of" id="progress" aria-live="polite">${esc(config.steps[0] ?? '')}</p>
<noscript><p class="notice bad">${esc(f.noScript)}</p></noscript>
<form id="consent" novalidate hidden>
${step(0, f.who.title, f.who.lead, who)}
${step(1, f.what.title, '', what)}
${step(2, f.health.title, f.health.lead, questions.map((q) => healthQuestion(q, lang)).join(''))}
${step(3, f.info.title, f.info.lead, info)}
${step(4, f.sign.title, '', sign)}
<div class="nav"><div><p class="notice bad" id="failed" role="alert" hidden></p>
<button type="button" class="btn line" id="back" hidden>${esc(f.back)}</button> <button type="button" class="btn" id="next">${esc(f.next)}</button></div></div>
</form></main>${idle}${footer(v)}
<script type="application/json" id="config">${jsonScript(config)}</script>`;
  return page({ profile, lang, title: f.title(studio.name), body, brand: studio.color, bodyClass: `public form${kiosk ? ' kiosk' : ''}`, scripts: ['signature-pad.js', 'form.js'] });
}

// ── Después de firmar ───────────────────────────────────────────────────────

const DONE = `<div class="tick">${icon('hecho')}</div>`;

/** En el móvil de la persona: qué pasa ahora y un enlace a lo firmado, que vale una hora. */
export function thanks(v: StudioView, d: { name: string; artist: string; email: string; url: string; signedAt: string; reference: string }): string {
  const t = dict(v.lang).thanks;
  return studioPage(v, t.title(d.name), `${DONE}<h1>${esc(t.title(d.name))}</h1>
<p>${esc(t.done(fmtDateTime(d.signedAt)))}</p>
<p><span class="badge">${esc(`${t.reference} ${d.reference}`)}</span></p>
<p class="big">${esc(t.next(d.artist))}</p>
<p>${esc(d.email ? t.copyTo(d.email) : t.noEmail)}</p>
<p><a class="btn" href="${esc(d.url)}">${esc(t.viewCopy)}</a></p>`, { cls: 'done' });
}

/** Segundos que la tableta enseña el aviso antes de quedar lista para la siguiente persona. */
export const KIOSK_RESET_SECONDS = 25;

/** En la tableta del mostrador: sin nombre ni enlaces, y vuelve sola al principio. */
export function thanksKiosk(v: StudioView): string {
  const t = dict(v.lang).thanks;
  const again = `/s/${v.studio.slug}?modo=mostrador`;
  return studioPage(v, t.kioskTitle, `${DONE}<h1>${esc(t.kioskTitle)}</h1>
<p class="big">${esc(t.kiosk)}</p>
<p>${esc(t.kioskCopy)}</p>
<p class="help">${esc(t.kioskReset(KIOSK_RESET_SECONDS))}</p>
<p><a class="btn" href="${esc(again)}">${esc(t.again)}</a></p>`, { kiosk: true, cls: 'done', head: `<meta http-equiv="refresh" content="${KIOSK_RESET_SECONDS};url=${esc(again)}">\n` });
}

export function documentsPage(v: StudioView, d: { signedAt: string; documents: DocumentInfo[]; url: string; expiresAt: string }): string {
  const t = dict(v.lang).documents;
  const row = (doc: DocumentInfo): string => {
    const name = doc.kind === 'justificante' ? t.receipt(doc.session ?? 1) : t.consent;
    return `<li><b>${esc(name)}</b> <a class="btn" href="${esc(d.url)}/${esc(doc.name)}">${esc(t.download)}<span class="sr">: ${esc(name)}</span></a></li>`;
  };
  // El enlace de quien acaba de firmar vale una hora: decir el día no le serviría.
  const soon = new Date(d.expiresAt).getTime() - Date.now() < 2 * 3600000;
  return studioPage(v, t.title, `<h1>${esc(t.title)}</h1>
<p>${esc(t.lead(v.studio.name, fmtLongDate(d.signedAt, v.lang)))}</p>
<ul class="documents">${d.documents.map(row).join('')}</ul>
<p class="help">${esc(soon ? t.expiresSoon(fmtDateTime(d.expiresAt).slice(-5)) : t.expires(fmtLongDate(d.expiresAt, v.lang)))}</p>`);
}

const contactOfStudio = (studio: Studio): string => [studio.phone, studio.email].filter(Boolean).join(', ');

/** Antes de enseñar los documentos. No dice de quién son ni de qué: el enlace puede haberlo abierto otra persona. */
export function documentsGate(v: StudioView, d: { url: string; error?: string; locked?: boolean }): string {
  const t = dict(v.lang).documents;
  if (d.locked) return studioPage(v, t.lockedTitle, `<h1>${esc(t.lockedTitle)}</h1><p>${esc(t.locked(v.studio.name, contactOfStudio(v.studio)))}</p>`);
  return studioPage(v, t.openTitle, `<form method="post" action="${esc(d.url)}" class="stack"><h1>${esc(t.openTitle)}</h1>
<p>${esc(t.openText)}</p>
${birthField(v.lang, d.error ? { error: d.error } : {})}
<div class="actions"><button class="btn">${esc(t.open)}</button></div></form>`);
}

export function documentsExpired(v: StudioView): string {
  const t = dict(v.lang).documents;
  const contact = contactOfStudio(v.studio);
  return studioPage(v, t.expiredTitle, `<h1>${esc(t.expiredTitle)}</h1><p>${esc(t.expiredText(v.studio.name, contact))}</p>`);
}

export function unsubscribePage(v: StudioView, { action, done }: { action: string; done: boolean }): string {
  const t = dict(v.lang).unsubscribe;
  return done
    ? studioPage(v, t.doneTitle, `<h1>${esc(t.doneTitle)}</h1><p>${esc(t.doneText(v.studio.name))}</p>`)
    : studioPage(v, t.title, `<h1>${esc(t.title)}</h1><p>${esc(t.text(v.studio.name))}</p>
<form method="post" action="${esc(action)}"><button class="btn">${esc(t.button)}</button></form>`);
}

/** Aviso de privacidad o aviso legal de un estudio. */
export function legalPage(v: StudioView, d: { title: string; sections: TextSection[]; updated: string }): string {
  return studioPage(v, d.title, `<article class="reading"><h1>${esc(d.title)}</h1>
<p class="help">${esc(dict(v.lang).legal.updated(fmtLongDate(d.updated, v.lang)))}</p>
${infoHtml(d.sections)}</article>`, { languages: true, cls: 'long' });
}

/** Avisos de la empresa que presta el programa. */
export function platformLegalPage(profile: BusinessProfile, d: { title: string; sections: TextSection[]; updated: string }): string {
  return plain(profile, d.title, `<article class="reading"><h1>${esc(d.title)}</h1><p class="help">Última actualización: ${esc(fmtLongDate(d.updated))}</p>${infoHtml(d.sections)}</article>`, 'es', 'long');
}

export function studioNotice(v: StudioView, title: string, text: string): string {
  return studioPage(v, title, `<h1>${esc(title)}</h1><p>${esc(text)}</p>`);
}

// ── Avisos sin estudio y acceso al panel ────────────────────────────────────

export function plain(profile: BusinessProfile, title: string, main: string, lang: Lang = 'es', cls = ''): string {
  return page({ profile, lang, title, bodyClass: 'public platform', top: '#000000', body: `<header class="banner"><p>${anaxLogo()}</p></header><main class="sheet ${cls}">${main}</main>` });
}

export function notice(profile: BusinessProfile, title: string, text: string, link: [href: string, label: string] | null = ['/', 'Ir al inicio'], lang: Lang = 'es'): string {
  return plain(profile, title, `<h1>${esc(title)}</h1><p>${esc(text)}</p>${link ? `<p><a class="btn" href="${esc(link[0])}">${esc(link[1])}</a></p>` : ''}`, lang);
}

export function notFound(profile: BusinessProfile, lang: Lang = 'es'): string {
  const t = dict(lang).notices;
  return notice(profile, t.notFoundTitle, t.notFoundText, ['/', t.home], lang);
}

export const message = (type: 'ok' | 'bad', text: string | undefined): string => (text ? `<p class="notice ${type}" role="${type === 'bad' ? 'alert' : 'status'}">${esc(text)}</p>` : '');

export function login(profile: BusinessProfile, { error, email = '', demoEmails, info, anax = false }: { error?: string; email?: string; demoEmails: string[]; info?: string; anax?: boolean }): string {
  const title = anax ? 'Equipo de ANAX' : 'Entrar al panel';
  return plain(profile, title, `<form method="post" action="${anax ? '/anax/entrar' : '/panel/login'}" class="stack"><h1>${title}</h1>
${message('bad', error)}${message('ok', info)}
${field('email', 'Correo', input('type="email" autocomplete="username" required autofocus', email))}
${field('password', 'Contraseña', input('type="password" autocomplete="current-password" required'))}
<div class="actions"><button class="btn">Entrar</button>${anax ? '' : ' <a class="btn plain" href="/panel/recuperar">He olvidado la contraseña</a>'}</div>
${demoEmails.length ? `<p class="notice">Cuentas de la demostración: ${demoEmails.map((e) => `<b>${esc(e)}</b>`).join(', ')}. La contraseña es la de <code>DEMO_PASSWORD</code> o la que enseñó la consola al cargar los datos.</p>` : ''}</form>`);
}

export function forgotPassword(profile: BusinessProfile, { sent, error }: { sent?: string; error?: string } = {}): string {
  const title = 'Recuperar el acceso';
  if (sent) return plain(profile, title, `<h1>${title}</h1>${message('ok', sent)}<p><a class="btn" href="/panel/login">Volver a la entrada</a></p>`);
  return plain(profile, title, `<form method="post" action="/panel/recuperar" class="stack"><h1>${title}</h1>
<p>Escribe el correo con el que entras al panel. Te enviaremos un enlace para crear una contraseña nueva.</p>
${message('bad', error)}
${field('email', 'Correo', input('type="email" autocomplete="username" required autofocus'))}
<div class="actions"><button class="btn">Enviar enlace</button> <a class="btn plain" href="/panel/login">Volver a la entrada</a></div></form>`);
}

export function resetPassword(profile: BusinessProfile, { token, name, errors = {} }: { token: string; name: string; errors?: Record<string, string> }): string {
  const title = 'Contraseña nueva';
  return plain(profile, title, `<form method="post" action="/panel/restablecer/${esc(token)}" class="stack"><h1>${title}</h1>
<p>Hola, ${esc(name)}. Elige una de al menos ${MIN_PASSWORD} caracteres. Al guardarla se cerrarán tus sesiones abiertas.</p>
${field('password', 'Contraseña nueva', input(`type="password" autocomplete="new-password" minlength="${MIN_PASSWORD}" required autofocus`), { error: errors.password })}
${field('repeat', 'Repítela', input('type="password" autocomplete="new-password" required'), { error: errors.repeat })}
<button class="btn">Guardar contraseña</button></form>`);
}

export function resetInvalid(profile: BusinessProfile): string {
  return notice(profile, 'Este enlace ya no sirve', 'Los enlaces para crear una contraseña valen una hora y solo se pueden usar una vez. Pide otro.', ['/panel/recuperar', 'Pedir otro enlace']);
}

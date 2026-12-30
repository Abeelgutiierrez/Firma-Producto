// Portada pública: qué hace ANAX Firma, una hoja en la que se puede firmar de prueba y la entrada al panel.
// Los papeles que vuelan los pinta public/papeles.js y la firma de prueba la lleva public/portada.js. Sin JavaScript se ve todo, quieto.
import { qrSvg } from '../domain/qr.js';
import type { Studio } from '../domain/types.js';
import { esc } from '../domain/util.js';
import { dict } from '../i18n/index.js';
import { tr } from '../profile/types.js';
import type { BusinessProfile, Lang } from '../profile/types.js';
import { figureOf } from './figure.js';
import { anaxLogo, page } from './layout.js';
import { languageLinks, mark, PLATFORM_LINKS } from './public.js';

export interface LandingInput {
  profile: BusinessProfile;
  lang: Lang;
  /** Instalación de un solo estudio: su puerta de entrada. */
  studio: Studio | null;
  /** Estudios de la demo. Vacío fuera de ella: una instalación real no enseña quién la usa. */
  demo: Studio[];
  /** Hay datos de la empresa que presta el programa: se enlazan sus avisos legales. */
  legal: boolean;
  /** Dirección de esta web, para el código del cartel. */
  url: string;
}

const es = {
  enter: 'Entrar', panel: 'Entrar al panel', start: 'Empezar', studioPanel: 'Panel del estudio',
  email: 'Correo', password: 'Contraseña', forgot: 'He olvidado la contraseña',
  access: 'Entra con la cuenta de tu estudio',
  paper: 'CONSENTIMIENTO', paper2: 'PROTECCIÓN DE DATOS',
  sheet: {
    story: 'Soy <b>Laia Puig Ferrer</b>. Vengo para un <b>tatuaje</b> en el <b>antebrazo izquierdo</b> y me atiende <b>Nora Vidal</b>. He leído la información y no tengo alergias.',
    sign: 'Firma aquí. Es una prueba y no se guarda nada.', clear: 'Borrar', button: 'Firmar', signed: 'Firmado', pad: 'Recuadro para firmar de prueba',
  },
  steps: {
    title: 'Del mostrador a tu panel',
    items: [
      ['Escanea el cartel', 'Tu cliente abre el consentimiento en su móvil. También puede usar la tableta del estudio.'],
      ['Lee, contesta y firma', 'Riesgos, cuidados y preguntas de salud, en castellano o en catalán.'],
      ['Compruébalo y empieza', 'Te llega al momento, con su fecha y su hora. Si alguien lo cambia después, se nota.'],
    ],
    scan: 'Lee y firma antes de empezar', zone: 'Antebrazo izquierdo', questions: ['¿Tienes alguna alergia?', '¿Te mareas con las agujas?'], no: 'No', yes: 'Sí',
    waiting: '1 persona espera a que la compruebes', what: 'Tatuaje, Antebrazo izquierdo', when: 'Con Nora Vidal. Firmado hoy, 11:42', check: 'Comprobar',
  },
  team: {
    title: 'Una cuenta para cada persona del estudio',
    text: 'El dueño da acceso a su equipo desde el panel, y lo retira cuando alguien se va. Cada estudio ve solo a sus clientes.',
    owner: 'Dueña', employee: 'Empleado', active: 'Con acceso', removed: 'Acceso retirado',
  },
};

const ca: typeof es = {
  enter: 'Entrar', panel: 'Entrar al panell', start: 'Començar', studioPanel: 'Panell de l’estudi',
  email: 'Correu', password: 'Contrasenya', forgot: 'He oblidat la contrasenya',
  access: 'Entra amb el compte del teu estudi',
  paper: 'CONSENTIMENT', paper2: 'PROTECCIÓ DE DADES',
  sheet: {
    story: 'Soc <b>Laia Puig Ferrer</b>. Vinc per a un <b>tatuatge</b> a l’<b>avantbraç esquerre</b> i m’atén <b>Nora Vidal</b>. He llegit la informació i no tinc al·lèrgies.',
    sign: 'Signa aquí. És una prova i no es desa res.', clear: 'Esborrar', button: 'Signar', signed: 'Signat', pad: 'Requadre per signar de prova',
  },
  steps: {
    title: 'Del taulell al teu panell',
    items: [
      ['Escaneja el cartell', 'El teu client obre el consentiment al mòbil. També pot fer servir la tauleta de l’estudi.'],
      ['Llegeix, contesta i signa', 'Riscos, cures i preguntes de salut, en castellà o en català.'],
      ['Comprova-ho i comença', 'T’arriba al moment, amb la data i l’hora. Si algú ho canvia després, es nota.'],
    ],
    scan: 'Llegeix i signa abans de començar', zone: 'Avantbraç esquerre', questions: ['Tens alguna al·lèrgia?', 'Et mareges amb les agulles?'], no: 'No', yes: 'Sí',
    waiting: '1 persona espera que la comprovis', what: 'Tatuatge, Avantbraç esquerre', when: 'Amb Nora Vidal. Signat avui, 11:42', check: 'Comprovar',
  },
  team: {
    title: 'Un compte per a cada persona de l’estudi',
    text: 'El propietari dona accés al seu equip des del panell, i el retira quan algú marxa. Cada estudi veu només els seus clients.',
    owner: 'Propietària', employee: 'Empleat', active: 'Amb accés', removed: 'Accés retirat',
  },
};

const TEXTS: Record<Lang, typeof es> = { es, ca };

/** La firma de muestra: el nombre y la rúbrica. */
const SIGNATURE = [
  'M16 76C28 58 43 22 47 19c5-2-6 30-9 50-1 11 8 6 16-6 6-9 11-11 8 0-3 12 5 12 13 0 6-9 11-11 9 0-2 11 6 10 13 0 6-10 12-11 9 0-2 11 7 9 14-1 6-9 12-9 9 1-2 9 8 6 20-6',
  'M84 95c44-8 92-14 142-19',
];

function sheet(t: typeof es): string {
  const p = t.sheet;
  return `<div class="stage signed" data-stage data-paper="${esc(t.paper)}" data-paper2="${esc(t.paper2)}">
<div class="leaf"><p class="says">${p.story}</p>
<div class="pad" data-pad role="img" aria-label="${esc(p.pad)}"><svg viewBox="0 0 240 112" aria-hidden="true"><g class="auto">${SIGNATURE.map((d) => `<path pathLength="1" d="${d}"/>`).join('')}</g><g class="own" data-own><path d=""/></g></svg><span class="touch"></span></div>
<p class="under"><span class="try" data-try hidden>${esc(p.sign)}</span><span class="seal" data-seal><time data-time>1 dic 2026, 11:42:07</time></span><button type="button" data-clear hidden>${esc(p.clear)}</button></p>
<button type="button" class="sign" data-sign data-todo="${esc(p.button)}" data-done="${esc(p.signed)}">${esc(p.signed)}</button></div>
</div>`;
}

function accessForm(t: typeof es): string {
  return `<form class="access" id="entrar" method="post" action="/panel/login"><h2>${esc(t.access)}</h2>
<div><label for="email">${esc(t.email)}</label><input id="email" name="email" type="email" autocomplete="username" required></div>
<div><label for="password">${esc(t.password)}</label><input id="password" name="password" type="password" autocomplete="current-password" required></div>
<p><button class="btn">${esc(t.panel)}</button> <a href="/panel/recuperar">${esc(t.forgot)}</a></p></form>`;
}

/** Cada paso enseña la pieza de verdad: el cartel, el formulario y el panel. */
function steps(t: typeof es, url: string): string {
  const s = t.steps;
  const pieces = [
    `<div class="card-qr"><b>${esc(s.scan)}</b>${qrSvg(url, { size: 150, color: '#0b0b0d', margin: 0 }).replace('role="img" aria-label="Código QR"', '')}</div>`,
    `<div class="card-form">${figureOf('cuerpo', s.zone)}<div><p class="written">${esc(s.zone)}</p>${s.questions.map((q) => `<p class="asked"><span>${esc(q)}</span><i class="on">${esc(s.no)}</i><i>${esc(s.yes)}</i></p>`).join('')}</div></div>`,
    `<div class="card-turn"><b>${esc(s.waiting)}</b><div>${figureOf('cuerpo', s.zone)}<p><strong>Laia Puig Ferrer</strong>${esc(s.what)}<br>${esc(s.when)}<br><u>${esc(s.check)}</u></p></div></div>`,
  ];
  return `<section class="steps"><h2>${esc(s.title)}</h2>
<ol>${s.items.map(([title, text], i) => `<li><div><h3>${esc(title)}</h3><p>${esc(text)}</p></div><div aria-hidden="true">${pieces[i] ?? ''}</div></li>`).join('')}</ol></section>`;
}

function team(t: typeof es): string {
  const x = t.team;
  const people: [string, string, boolean][] = [['Nora Vidal', x.owner, true], ['Pau Serra', x.employee, true], ['Irene Costa', x.employee, true], ['Marc Roca', x.employee, false]];
  return `<section class="team"><div><h2>${esc(x.title)}</h2><p>${esc(x.text)}</p></div>
<ul aria-hidden="true">${people.map(([name, role, on]) => `<li${on ? '' : ' class="off"'}><b>${esc(name)}</b><span>${esc(role)}</span><span>${esc(on ? x.active : x.removed)}</span></li>`).join('')}</ul></section>`;
}

export function landing({ profile, lang, studio, demo, legal, url }: LandingInput): string {
  const { brand } = profile;
  const { welcome } = brand;
  const t = TEXTS[lang];
  const form = studio ? `/s/${esc(studio.slug)}` : '';
  const access = studio
    ? `<div class="access actions"><a class="btn" href="${form}?lang=${lang}">${esc(t.start)}</a> <a class="btn line" href="/panel">${esc(t.studioPanel)}</a></div>`
    : accessForm(t);
  const demoList = demo.length ? `<section class="demo"><h2>Demostración</h2>
<p>Los datos son ficticios. Abre el formulario en el móvil, firma y mira cómo llega al panel.</p>
<ul>${demo.map((d) => `<li><b>${esc(d.name)}</b><span><a href="/s/${esc(d.slug)}">Formulario</a> <a href="/panel/login">Panel</a></span></li>`).join('')}</ul></section>` : '';
  const image = welcome.image ? `<img class="welcome-image" src="/marca/${encodeURI(welcome.image.src)}" alt="${esc(tr(welcome.image.alt, lang))}">` : '';
  const l = dict(lang).legal;
  const legalLinks = studio ? `<a href="${form}/privacidad?lang=${lang}">${esc(l.privacy)}</a> <a href="${form}/aviso-legal?lang=${lang}">${esc(l.notice)}</a>` : legal ? PLATFORM_LINKS : '';
  const body = `<div class="hero"><canvas class="papers" data-papers="back" aria-hidden="true"></canvas>
<header class="masthead">${studio ? mark(profile, studio) : anaxLogo()}<div>${languageLinks(profile, lang)}${studio ? '' : `<a class="enter" href="#entrar">${esc(t.enter)}</a>`}</div></header>
<main class="welcome"><div class="claim"><h1>${esc(tr(welcome.title, lang)).replace(/\n/g, '\n<br>')}</h1>
<p>${esc(tr(welcome.text, lang))}</p></div>
${sheet(t)}
${access}</main>
<canvas class="papers front" data-papers="front" aria-hidden="true"></canvas></div>
${image}${steps(t, url)}${team(t)}${demoList}
<footer class="finale"><a class="btn" href="${studio ? `${form}?lang=${lang}` : '/panel'}">${esc(studio ? t.start : t.panel)}</a>${legalLinks ? `<p class="legal">${legalLinks}</p>` : ''}${anaxLogo()}</footer>`;
  return page({
    profile, lang, title: studio?.name ?? brand.name, body, brand: studio?.color, bodyClass: 'landing', top: '#2e7bff',
    head: '<link rel="stylesheet" href="/static/portada.css">\n', scripts: ['papeles.js', 'portada.js'],
  });
}

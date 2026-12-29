// Portada pública: qué hace ANAX Firma, un móvil en el que se puede firmar de prueba y la entrada al panel.
// Los papeles que vuelan los pinta public/papeles.js y la firma de prueba la lleva public/portada.js. Sin JavaScript se ve todo, quieto.
import { qrSvg } from '../domain/qr.js';
import type { Studio } from '../domain/types.js';
import { esc } from '../domain/util.js';
import { dict } from '../i18n/index.js';
import { tr } from '../profile/types.js';
import type { BusinessProfile, Lang } from '../profile/types.js';
import { anaxLogo, icon, page } from './layout.js';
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
  phone: {
    kind: 'Consentimiento informado, tatuaje', what: 'Antebrazo izquierdo, 16 cm',
    checks: ['He leído la información', 'Sin alergias conocidas', 'Acepto los cuidados'],
    sign: 'Firma aquí con el dedo', clear: 'Borrar', button: 'Firmar', signed: 'Firmado', intact: 'Íntegro',
    pad: 'Recuadro para firmar de prueba',
  },
  tryIt: 'Prueba a firmar tú. No se guarda nada.',
  steps: {
    title: 'Del mostrador a tu panel',
    items: [
      ['Escanea el cartel', 'Tu cliente abre el consentimiento en su móvil. También puede usar la tableta del estudio.'],
      ['Lee, contesta y firma', 'Riesgos, cuidados y preguntas de salud, en castellano o en catalán.'],
      ['Compruébalo y empieza', 'Te llega al momento, con su fecha y su hora. Si alguien lo cambia después, se nota.'],
    ],
    scan: 'Escanea y firma', question: '¿Tienes alguna alergia?', no: 'No', yes: 'Sí',
  },
  team: {
    title: 'Una cuenta para cada persona del estudio',
    text: 'El dueño da acceso a su equipo desde el panel, y lo retira cuando alguien se va. Cada estudio ve solo a sus clientes.',
    heading: 'Equipo', owner: 'Dueña', employee: 'Empleado', active: 'Con acceso', removed: 'Acceso retirado', add: 'Dar acceso a un empleado',
  },
  end: 'Consentimientos sin papel',
};

const ca: typeof es = {
  enter: 'Entrar', panel: 'Entrar al panell', start: 'Començar', studioPanel: 'Panell de l’estudi',
  email: 'Correu', password: 'Contrasenya', forgot: 'He oblidat la contrasenya',
  access: 'Entra amb el compte del teu estudi',
  paper: 'CONSENTIMENT', paper2: 'PROTECCIÓ DE DADES',
  phone: {
    kind: 'Consentiment informat, tatuatge', what: 'Avantbraç esquerre, 16 cm',
    checks: ['He llegit la informació', 'Sense al·lèrgies conegudes', 'Accepto les cures'],
    sign: 'Signa aquí amb el dit', clear: 'Esborrar', button: 'Signar', signed: 'Signat', intact: 'Íntegre',
    pad: 'Requadre per signar de prova',
  },
  tryIt: 'Prova de signar tu. No es desa res.',
  steps: {
    title: 'Del taulell al teu panell',
    items: [
      ['Escaneja el cartell', 'El teu client obre el consentiment al mòbil. També pot fer servir la tauleta de l’estudi.'],
      ['Llegeix, contesta i signa', 'Riscos, cures i preguntes de salut, en castellà o en català.'],
      ['Comprova-ho i comença', 'T’arriba al moment, amb la data i l’hora. Si algú ho canvia després, es nota.'],
    ],
    scan: 'Escaneja i signa', question: 'Tens alguna al·lèrgia?', no: 'No', yes: 'Sí',
  },
  team: {
    title: 'Un compte per a cada persona de l’estudi',
    text: 'El propietari dona accés al seu equip des del panell, i el retira quan algú marxa. Cada estudi veu només els seus clients.',
    heading: 'Equip', owner: 'Propietària', employee: 'Empleat', active: 'Amb accés', removed: 'Accés retirat', add: 'Donar accés a un empleat',
  },
  end: 'Consentiments sense paper',
};

const TEXTS: Record<Lang, typeof es> = { es, ca };

/** La firma del móvil: el nombre y la rúbrica. Tres trazos superpuestos le dan volumen. */
const SIGNATURE = [
  'M16 76C28 58 43 22 47 19c5-2-6 30-9 50-1 11 8 6 16-6 6-9 11-11 8 0-3 12 5 12 13 0 6-9 11-11 9 0-2 11 6 10 13 0 6-10 12-11 9 0-2 11 7 9 14-1 6-9 12-9 9 1-2 9 8 6 20-6',
  'M84 95c44-8 92-14 142-19',
];
const tube = (paths: string[]): string => ['t1', 't2', 't3'].map((c) => `<g class="${c}">${paths.map((d) => `<path pathLength="1" d="${d}"/>`).join('')}</g>`).join('');

function phone(t: typeof es): string {
  const p = t.phone;
  return `<div class="stage signed" data-stage data-paper="${esc(t.paper)}" data-paper2="${esc(t.paper2)}">
<div class="phone"><div class="screen">
<p class="bar" aria-hidden="true"><span>11:42</span><i></i><span class="battery"></span></p>
<p class="shop">Tinta Norte Studio</p><p class="kind">${esc(p.kind)}</p>
<p class="who"><i aria-hidden="true">LP</i><span><b>Laia Puig Ferrer</b> <span>${esc(p.what)}</span></span></p>
<ul>${p.checks.map((c) => `<li>${icon('hecho')}${esc(c)}</li>`).join('')}</ul>
<p class="sign-label"><span>${esc(p.sign)}</span><button type="button" data-clear hidden>${esc(p.clear)}</button></p>
<div class="pad" data-pad role="img" aria-label="${esc(p.pad)}"><svg viewBox="0 0 240 112" aria-hidden="true"><path class="rule" d="M14 98H226"/><g class="auto">${tube(SIGNATURE)}</g><g class="own" data-own>${tube([''])}</g></svg><span class="touch"></span></div>
<button type="button" class="sign" data-sign data-todo="${esc(p.button)}" data-done="${esc(p.signed)}">${esc(p.signed)}</button>
</div></div>
<p class="seal" data-seal><span class="tick">${icon('hecho')}</span><span><b>${esc(p.intact)}</b> <time data-time>1 dic 2026, 11:42:07</time></span></p>
<p class="try" data-try hidden>${esc(t.tryIt)}</p>
</div>`;
}

function accessForm(t: typeof es): string {
  return `<form class="access" id="entrar" method="post" action="/panel/login"><h2>${esc(t.access)}</h2>
<div><label for="email">${esc(t.email)}</label><input id="email" name="email" type="email" autocomplete="username" required></div>
<div><label for="password">${esc(t.password)}</label><input id="password" name="password" type="password" autocomplete="current-password" required></div>
<p><button class="btn">${esc(t.panel)}</button> <a href="/panel/recuperar">${esc(t.forgot)}</a></p></form>`;
}

function steps(t: typeof es, url: string): string {
  const s = t.steps;
  const visuals = [
    `<div class="poster">${qrSvg(url, { size: 150, color: '#0b0b0d', margin: 0 }).replace('role="img" aria-label="Código QR"', '')}<b>${esc(s.scan)}</b>${anaxLogo().replace('role="img" aria-label="ANAX"', '')}</div>`,
    `<div class="tablet"><div><i></i><i></i><i></i><i></i><b>${esc(s.question)}</b><p><span class="on">${esc(s.no)}</span><span>${esc(s.yes)}</span></p></div></div>`,
    `<div class="sheet-3d"><b>${esc(t.paper)}</b><i></i><i></i><i></i><i></i><i></i><i></i><svg viewBox="0 0 240 112">${tube(SIGNATURE)}</svg><span class="tick">${icon('hecho')}</span></div>`,
  ];
  return `<section class="steps" data-reveal><h2>${esc(s.title)}</h2>
<svg class="thread" viewBox="0 0 1200 420" preserveAspectRatio="none" aria-hidden="true">${tube(['M-40 300C90 60 210 60 300 210S470 390 600 210 800 30 910 200s180 170 330-60'])}</svg>
<ol>${s.items.map(([title, text], i) => `<li><div class="visual" aria-hidden="true">${visuals[i] ?? ''}</div><h3>${esc(title)}</h3><p>${esc(text)}</p></li>`).join('')}</ol></section>`;
}

function team(t: typeof es): string {
  const x = t.team;
  const people: [string, string, boolean][] = [['Nora Vidal', x.owner, true], ['Pau Serra', x.employee, true], ['Irene Costa', x.employee, true], ['Marc Roca', x.employee, false]];
  return `<section class="team"><div><div><h2>${esc(x.title)}</h2><p>${esc(x.text)}</p></div>
<div class="window" aria-hidden="true"><p class="window-title">${esc(x.heading)}</p>
<ul>${people.map(([name, role, on]) => `<li${on ? '' : ' class="off"'}><i>${esc(name.split(' ').map((w) => w[0]).join(''))}</i><span><b>${esc(name)}</b>${esc(role)}</span><em>${esc(on ? x.active : x.removed)}</em></li>`).join('')}</ul>
<p class="window-add">${esc(x.add)}</p></div></div></section>`;
}

/** El logo del final, en tubos con volumen, como en el vídeo. */
const LOGO_TUBES = `<svg class="logo-3d" viewBox="36 136 854 230" role="img" aria-label="ANAX">${['l1', 'l2', 'l3'].map((c) => `<g class="${c}"><path d="M74 327 148 174 222 327M284 327V174L432 327V174M494 327 568 174 642 327M706 174 852 327"/></g>`).join('')}${['x1', 'x2', 'x3'].map((c) => `<path class="${c}" d="M706 327 852 174"/>`).join('')}</svg>`;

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
  const body = `<div class="hero-light"><canvas class="papers" data-papers="back" aria-hidden="true"></canvas>
<header class="masthead">${studio ? mark(profile, studio) : anaxLogo()}<div>${languageLinks(profile, lang)}${studio ? '' : `<a class="enter" href="#entrar">${esc(t.enter)}</a>`}</div></header>
<main class="welcome"><div class="claim"><h1>${esc(tr(welcome.title, lang)).replace(/\n/g, '\n<br>')}</h1>
<p>${esc(tr(welcome.text, lang))}</p></div>
${phone(t)}
${access}</main>
<canvas class="papers front" data-papers="front" aria-hidden="true"></canvas></div>
${image}${steps(t, url)}${team(t)}${demoList}
<footer class="finale">${LOGO_TUBES}<p class="product">Firma</p><p>${esc(t.end)}</p>
<a class="btn" href="${studio ? `${form}?lang=${lang}` : '/panel'}">${esc(studio ? t.start : t.panel)}</a>${legalLinks ? `<p class="legal">${legalLinks}</p>` : ''}</footer>`;
  return page({
    profile, lang, title: studio?.name ?? brand.name, body, brand: studio?.color, bodyClass: 'landing', top: '#b3bcd8',
    head: '<link rel="stylesheet" href="/static/portada.css">\n', scripts: ['papeles.js', 'portada.js'],
  });
}

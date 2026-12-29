// Aviso de privacidad y aviso legal (AF-26) de cada estudio y de la plataforma. Los datos del estudio salen de Ajustes
// y los de la empresa que presta el servicio, de las variables OPERATOR_*. PENDIENTES DE REVISIÓN por el asesor (AF-23).
import type { TextSection } from '../domain/texts.js';
import { contactOf, holderOf, textsVersion } from '../domain/texts.js';
import type { Studio } from '../domain/types.js';
import { fmtDate } from '../domain/util.js';
import type { BusinessProfile, Lang } from '../profile/types.js';

/** Fecha de la última versión de estos textos. Cambiarla al tocar cualquiera de ellos. */
export const LEGAL_UPDATED = '2026-12-28';

/** Por qué los textos de este negocio son todavía un borrador. null: alguien ha dado por buenos justo estos (AF-23). */
export function draftReason(profile: BusinessProfile): string | null {
  const review = profile.textsReview;
  if (!review) return 'Los textos que se firman son un borrador: todavía no los ha dado por buenos ni un asesor ni el negocio.';
  if (review.version !== textsVersion(profile)) return `Los textos que se firman han cambiado desde que se dieron por buenos, el ${fmtDate(review.date)}.`;
  if (review.date < LEGAL_UPDATED) return `Los avisos legales han cambiado desde que se dieron por buenos, el ${fmtDate(review.date)}.`;
  return null;
}

/** Quién ha dado por buenos los textos y cuándo. Si no los ha visto un asesor, lo dice. */
export function approvalNote(review: NonNullable<BusinessProfile['textsReview']>): string {
  const who = review.by === 'asesor' ? 'revisados por el asesor' : 'aprobados por el estudio y ANAX, sin revisión de un asesor';
  return `${who}, el ${fmtDate(review.date)}`;
}

/** Empresa que presta el programa: encargada del tratamiento para los estudios y titular de la plataforma. */
export interface Operator {
  name: string;
  nif: string;
  address: string;
  email: string;
}

export const hasOperator = (o: Operator): boolean => Boolean(o.name && o.nif && o.email);

const operatorLine = (o: Operator): string => [o.nif ? `${o.name} (${o.nif})` : o.name, o.address, o.email].filter(Boolean).join(', ');
const s = (clave: string, titulo: string, texto: string): TextSection => ({ clave, titulo, texto });

/** Aviso de privacidad para quien firma en un estudio (RGPD, arts. 13 y 14). El responsable es el estudio. */
export function studioPrivacy(profile: BusinessProfile, studio: Studio, operator: Operator, lang: Lang): TextSection[] {
  const { options } = profile;
  const holder = holderOf(studio);
  const contact = contactOf(studio);
  const days = String(options.copyLinkDays);
  if (lang === 'ca') {
    return [
      s('responsable', 'Qui és responsable de les teves dades', `${holder}. Per a qualsevol cosa sobre les teves dades, escriu a ${contact}.`),
      s('datos', 'Quines dades fem servir', [
        '- El teu nom, document, data de naixement, telèfon i, si ens els dones, correu i adreça.',
        '- Les teves respostes al qüestionari de salut.',
        '- El dibuix de la teva signatura. No en registrem la pressió ni la velocitat, així que no serveix per identificar-te amb dades biomètriques.',
        '- La data, l’hora, l’adreça IP i el tipus de dispositiu amb què signes, com a prova de la signatura.',
        '- Què t’hem fet, qui, quan, i la marca i el lot dels productes.',
        '- Si signa algú amb tu perquè ets menor o necessites suport, el seu nom, el seu document i la relació que teniu.',
      ].join('\n')),
      s('para_que', 'Per a què i amb quin permís', [
        '- Informar-te, comprovar qui ets, guardar el teu consentiment i anotar els productes utilitzats: ens hi obliga la normativa sanitària (RGPD, art. 6.1.c; Decret 90/2008).',
        '- Valorar si és segur fer-te el servei amb les teves dades de salut: només amb el teu consentiment explícit (RGPD, art. 9.2.a). Sense aquestes dades no te’l podem fer.',
        '- Prestar-te el servei i enviar-te els teus documents: és necessari per complir el que hem acordat (RGPD, art. 6.1.b).',
        '- Anotar qui consulta la teva fitxa i protegir el sistema: per seguretat (RGPD, arts. 6.1.f i 32).',
        ...(options.marketing ? ['- Enviar-te promocions i una felicitació d’aniversari: només si marques la casella (RGPD, art. 6.1.a).'] : []),
        ...(options.images ? ['- Publicar fotos de la feina acabada: només si marques la casella (RGPD, art. 6.1.a).'] : []),
      ].join('\n')),
      s('quien', 'Qui les veu', `L’equip de l’estudi i les empreses que ens presten el servei informàtic, l’allotjament i l’enviament de correus, amb un contracte que els prohibeix fer-les servir per a res més${operator.name ? `. El programa és de ${operatorLine(operator)}` : ''}.\n\nPer segellar la data d’un document, l’autoritat de segellament rep només una empremta xifrada, sense cap dada teva. No les venem ni les cedim, tret que ens ho demani una autoritat, un jutge o la llei.\n\nTriem proveïdors que les guarden a l’Espai Econòmic Europeu. Si algun les tractés fora, seria amb les garanties del RGPD.`),
      s('cuanto', 'Quant de temps', `Hem de guardar el consentiment i els productes utilitzats almenys 3 anys des de l’última sessió (Decret 90/2008, arts. 7 i 10.3). Després s’esborren, o es bloquegen mentre es puguin reclamar responsabilitats.\n\nL’enllaç per descarregar els teus documents demana la data de naixement i val ${days} dies.${options.marketing ? ' Les promocions s’acaben quan et dones de baixa.' : ''}`),
      s('derechos', 'Els teus drets', `Pots demanar veure, corregir, esborrar o endur-te les teves dades, limitar-ne l’ús o oposar-t’hi, i retirar un permís sense que això afecti el que ja s’ha fet. Escriu a ${contact} i et contestarem en un mes com a màxim.\n\nSi no estàs d’acord amb la resposta, pots reclamar davant l’Agència Espanyola de Protecció de Dades (aepd.es).`),
      s('decisiones', 'Decisions automàtiques', 'Cap. El programa no decideix si es fa el servei: ho valora sempre una persona de l’estudi amb tu.'),
      s('cookies', 'Galetes', 'Només les imprescindibles: recordar l’idioma que tries, no tornar a demanar-te la data de naixement durant una hora i mantenir oberta la sessió de l’equip. No hi ha galetes de publicitat ni d’anàlisi.'),
    ];
  }
  return [
    s('responsable', 'Quién es responsable de tus datos', `${holder}. Para cualquier cosa sobre tus datos, escribe a ${contact}.`),
    s('datos', 'Qué datos usamos', [
      '- Tu nombre, documento, fecha de nacimiento, teléfono y, si nos los das, correo y dirección.',
      '- Tus respuestas al cuestionario de salud.',
      '- El dibujo de tu firma. No registramos la presión ni la velocidad, así que no sirve para identificarte con datos biométricos.',
      '- La fecha, la hora, la dirección IP y el tipo de dispositivo con el que firmas, como prueba de la firma.',
      '- Qué te hemos hecho, quién, cuándo, y la marca y el lote de los productos.',
      '- Si firma alguien contigo porque eres menor o necesitas apoyos, su nombre, su documento y la relación que tenéis.',
    ].join('\n')),
    s('para_que', 'Para qué y con qué permiso', [
      '- Informarte, comprobar quién eres, guardar tu consentimiento y anotar los productos utilizados: nos obliga la normativa sanitaria (RGPD, art. 6.1.c; Decret 90/2008).',
      '- Valorar si es seguro hacerte el servicio con tus datos de salud: solo con tu consentimiento explícito (RGPD, art. 9.2.a). Sin esos datos no podemos hacértelo.',
      '- Prestarte el servicio y enviarte tus documentos: es necesario para cumplir lo que hemos acordado (RGPD, art. 6.1.b).',
      '- Anotar quién consulta tu ficha y proteger el sistema: por seguridad (RGPD, arts. 6.1.f y 32).',
      ...(options.marketing ? ['- Enviarte promociones y una felicitación de cumpleaños: solo si marcas la casilla (RGPD, art. 6.1.a).'] : []),
      ...(options.images ? ['- Publicar fotos del trabajo terminado: solo si marcas la casilla (RGPD, art. 6.1.a).'] : []),
    ].join('\n')),
    s('quien', 'Quién los ve', `El equipo del estudio y las empresas que nos prestan el servicio informático, el alojamiento y el envío de correos, con un contrato que les prohíbe usarlos para nada más${operator.name ? `. El programa es de ${operatorLine(operator)}` : ''}.\n\nPara sellar la fecha de un documento, la autoridad de sellado recibe solo una huella cifrada, sin ningún dato tuyo. No los vendemos ni los cedemos, salvo que nos lo pida una autoridad, un juez o la ley.\n\nElegimos proveedores que los guardan en el Espacio Económico Europeo. Si alguno los tratara fuera, sería con las garantías del RGPD.`),
    s('cuanto', 'Cuánto tiempo', `Tenemos que guardar el consentimiento y los productos utilizados al menos 3 años desde la última sesión (Decret 90/2008, arts. 7 y 10.3). Después se borran, o se bloquean mientras se puedan reclamar responsabilidades.\n\nEl enlace para descargar tus documentos pide la fecha de nacimiento y vale ${days} días.${options.marketing ? ' Las promociones terminan cuando te das de baja.' : ''}`),
    s('derechos', 'Tus derechos', `Puedes pedir ver, corregir, borrar o llevarte tus datos, limitar su uso u oponerte, y retirar un permiso sin que eso afecte a lo que ya se ha hecho. Escribe a ${contact} y te contestaremos en un mes como máximo.\n\nSi no estás de acuerdo con la respuesta, puedes reclamar ante la Agencia Española de Protección de Datos (aepd.es).`),
    s('decisiones', 'Decisiones automáticas', 'Ninguna. El programa no decide si se hace el servicio: lo valora siempre una persona del estudio contigo.'),
    s('cookies', 'Cookies', 'Solo las imprescindibles: recordar el idioma que eliges, no volver a pedirte la fecha de nacimiento durante una hora y mantener abierta la sesión del equipo. No hay cookies de publicidad ni de análisis.'),
  ];
}

/** Aviso legal de la página de un estudio (Ley 34/2002, art. 10). */
export function studioNotice(studio: Studio, operator: Operator, lang: Lang): TextSection[] {
  const list = (items: Array<[string, string]>): string => items.filter(([, v]) => v).map(([k, v]) => `- ${k}: ${v}`).join('\n');
  const address = [studio.address, studio.city].filter(Boolean).join(', ');
  if (lang === 'ca') {
    return [
      s('titular', 'Qui som', list([['Nom comercial', studio.name], ['Titular', studio.legalName], ['NIF', studio.cif], ['Adreça', address], ['Telèfon', studio.phone], ['Correu', studio.email], ['Autorització de l’establiment', studio.authorization]])),
      s('uso', 'Per a què serveix aquesta pàgina', 'Per llegir la informació d’un servei i signar-ne el consentiment. Signar aquí no substitueix la conversa amb l’equip: abans de començar et comprovaran el document i repassaran amb tu les teves respostes.'),
      s('contenido', 'La informació', 'Està redactada per a la majoria de persones i no substitueix el consell d’un metge. Si tens dubtes sobre la teva salut, consulta’l abans.'),
      s('reclamaciones', 'Queixes i reclamacions', 'Pots demanar el full oficial de queixa, reclamació i denúncia a l’establiment o presentar-la per internet a l’Agència Catalana del Consum (consum.gencat.cat).'),
      ...(operator.name ? [s('programa', 'El programa', `Aquest formulari funciona amb un programa de ${operatorLine(operator)}.`)] : []),
      s('ley', 'Llei aplicable', 'S’aplica la llei espanyola i la catalana. Si hi ha un conflicte, el jutge competent és el que correspongui segons la llei de consumidors.'),
    ];
  }
  return [
    s('titular', 'Quiénes somos', list([['Nombre comercial', studio.name], ['Titular', studio.legalName], ['NIF', studio.cif], ['Dirección', address], ['Teléfono', studio.phone], ['Correo', studio.email], ['Autorización del establecimiento', studio.authorization]])),
    s('uso', 'Para qué sirve esta página', 'Para leer la información de un servicio y firmar su consentimiento. Firmar aquí no sustituye la conversación con el equipo: antes de empezar comprobarán tu documento y repasarán contigo tus respuestas.'),
    s('contenido', 'La información', 'Está redactada para la mayoría de las personas y no sustituye el consejo de un médico. Si tienes dudas sobre tu salud, consúltale antes.'),
    s('reclamaciones', 'Quejas y reclamaciones', 'Puedes pedir la hoja oficial de queja, reclamación y denuncia en el establecimiento o presentarla por internet en la Agència Catalana del Consum (consum.gencat.cat).'),
    ...(operator.name ? [s('programa', 'El programa', `Este formulario funciona con un programa de ${operatorLine(operator)}.`)] : []),
    s('ley', 'Ley aplicable', 'Se aplica la ley española y la catalana. Si hay un conflicto, el juez competente es el que corresponda según la ley de consumidores.'),
  ];
}

/** Privacidad de la plataforma: las cuentas del panel. El responsable es quien presta el programa. */
export function platformPrivacy(operator: Operator): TextSection[] {
  return [
    s('responsable', 'Quién es responsable', `${operatorLine(operator)}, para los datos de las cuentas del panel. De los datos de quien firma un consentimiento es responsable cada estudio, y su aviso de privacidad está en el pie de su formulario.`),
    s('datos', 'Qué datos y para qué', 'De cada persona con cuenta: nombre, correo, contraseña cifrada, y el registro de lo que consulta y cambia. Sirven para dar acceso, proteger los datos de salud y saber quién ha hecho qué (RGPD, arts. 6.1.b, 6.1.f y 32).'),
    s('quien', 'Quién los ve', 'El propio estudio y las empresas de alojamiento y de envío de correos, con contrato. No se venden ni se ceden, salvo obligación legal.'),
    s('cuanto', 'Cuánto tiempo', 'Mientras el estudio use el programa y, después, el tiempo en que se puedan reclamar responsabilidades.'),
    s('derechos', 'Tus derechos', `Puedes pedir ver, corregir, borrar o llevarte tus datos, limitar su uso u oponerte escribiendo a ${operator.email}. También puedes reclamar ante la Agencia Española de Protección de Datos (aepd.es).`),
    s('cookies', 'Cookies', 'Solo las imprescindibles: la sesión del panel, el idioma y el acceso a los documentos durante una hora. No hay cookies de publicidad ni de análisis.'),
  ];
}

export function platformNotice(operator: Operator): TextSection[] {
  return [
    s('titular', 'Titular', [`- Nombre: ${operator.name}`, `- NIF: ${operator.nif}`, ...(operator.address ? [`- Dirección: ${operator.address}`] : []), `- Correo: ${operator.email}`].join('\n')),
    s('uso', 'Para qué sirve esta web', 'Es el programa con el que los estudios informan a sus clientes y recogen su consentimiento firmado. Cada estudio es responsable de los servicios que ofrece y de la información que da.'),
    s('acceso', 'Acceso', 'El panel es solo para el equipo de cada estudio. No compartas tu contraseña: lo que se haga con tu cuenta queda a tu nombre.'),
    s('ley', 'Ley aplicable', 'Se aplica la ley española.'),
  ];
}

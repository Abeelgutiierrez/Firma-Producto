// Textos comunes a todos los servicios (AF-38): lo que se acepta al firmar y los apartados finales de la información.
// Admiten {estudio}, {servicio}, {titular}, {contacto} y {edad}. Redactados según el Decret 90/2008 (arts. 5 y 6 y
// anexo 1) y el RGPD (arts. 7, 9.2.a y 13). PENDIENTES DE REVISIÓN por el asesor del negocio (AF-23).
import type { ConsentTexts, InfoSection } from '../profile/types.js';

const withdraw: InfoSection = {
  key: 'cambiar_de_idea',
  title: { es: 'Puedes cambiar de idea', ca: 'Pots canviar d’idea' },
  body: {
    es: 'Puedes decir que no en cualquier momento, también después de firmar y durante la sesión. Solo tienes que decirlo y pararemos en cuanto sea seguro hacerlo.\n\nSi tienes dudas, pregunta antes de firmar. Si necesitas pensarlo, no firmes hoy.',
    ca: 'Pots dir que no en qualsevol moment, també després de signar i durant la sessió. Només ho has de dir i pararem tan bon punt sigui segur fer-ho.\n\nSi tens dubtes, pregunta abans de signar. Si necessites pensar-t’ho, no signis avui.',
  },
};

const data: InfoSection = {
  key: 'proteccion_datos',
  title: { es: 'Qué hacemos con tus datos', ca: 'Què fem amb les teves dades' },
  body: {
    es: 'El responsable de tus datos es {titular}. Los usamos para comprobar tu identidad, valorar si es seguro hacerte el servicio, guardar tu consentimiento y anotar los productos utilizados. Los datos de salud se tratan con tu consentimiento explícito; el resto, porque lo exige la normativa sanitaria y para prestarte el servicio.\n\nSolo los ven el equipo del estudio y las empresas que nos dan el servicio informático, que no pueden usarlos para nada más. No se venden ni se ceden, salvo obligación legal.\n\nLa normativa obliga a guardar este documento al menos 3 años desde la firma. Puedes pedir ver, corregir, borrar o llevarte tus datos, limitar su uso u oponerte escribiendo a {contacto}. Si no estás de acuerdo con la respuesta, puedes reclamar ante la Agencia Española de Protección de Datos (aepd.es).',
    ca: 'El responsable de les teves dades és {titular}. Les fem servir per comprovar la teva identitat, valorar si és segur fer-te el servei, guardar el teu consentiment i anotar els productes utilitzats. Les dades de salut es tracten amb el teu consentiment explícit; la resta, perquè ho exigeix la normativa sanitària i per prestar-te el servei.\n\nNomés les veuen l’equip de l’estudi i les empreses que ens donen el servei informàtic, que no les poden fer servir per a res més. No es venen ni se cedeixen, tret d’obligació legal.\n\nLa normativa obliga a guardar aquest document almenys 3 anys des de la signatura. Pots demanar veure, corregir, esborrar o endur-te les teves dades, limitar-ne l’ús o oposar-t’hi escrivint a {contacto}. Si no estàs d’acord amb la resposta, pots reclamar davant l’Agència Espanyola de Protecció de Dades (aepd.es).',
  },
};

export const CONSENT: ConsentTexts = {
  declarations: [
    {
      es: 'He recibido por escrito y con tiempo la información sobre {servicio}, la he leído, la he entendido y he podido preguntar mis dudas.',
      ca: 'He rebut per escrit i amb temps la informació sobre {servicio}, l’he llegida, l’he entesa i he pogut preguntar els meus dubtes.',
    },
    {
      es: 'Los datos de salud que he dado son ciertos y no he ocultado nada que pueda ser importante.',
      ca: 'Les dades de salut que he donat són certes i no he amagat res que pugui ser important.',
    },
    {
      es: 'Autorizo de forma libre y voluntaria a {estudio} a hacerme el servicio descrito en la zona indicada.',
      ca: 'Autoritzo de manera lliure i voluntària {estudio} a fer-me el servei descrit a la zona indicada.',
    },
  ],
  read: {
    es: 'Es así: confirmo las frases anteriores.',
    ca: 'És així: confirmo les frases anteriors.',
  },
  privacy: {
    es: 'Doy mi consentimiento para que {estudio} trate los datos de salud que he indicado, solo para valorar si es seguro hacerme el servicio y para guardar este documento.',
    ca: 'Dono el meu consentiment perquè {estudio} tracti les dades de salut que he indicat, només per valorar si és segur fer-me el servei i per guardar aquest document.',
  },
  marketing: {
    es: 'Quiero recibir por correo promociones y una felicitación de cumpleaños de {estudio}. Puedo darme de baja cuando quiera.',
    ca: 'Vull rebre per correu promocions i una felicitació d’aniversari de {estudio}. Em puc donar de baixa quan vulgui.',
  },
  images: {
    es: 'Autorizo a {estudio} a hacer fotos o vídeos del trabajo terminado y a publicarlos en su web y sus redes. Puedo retirar este permiso cuando quiera.',
    ca: 'Autoritzo {estudio} a fer fotos o vídeos de la feina acabada i a publicar-los al seu web i a les seves xarxes. Puc retirar aquest permís quan vulgui.',
  },
  sections: [withdraw, data],
  minors: {
    key: 'menores',
    title: { es: 'Si tienes menos de 18 años', ca: 'Si tens menys de 18 anys' },
    body: {
      es: 'Esta decisión es tuya: nadie puede obligarte. Lo que te gusta hoy puede no gustarte dentro de unos años, así que piénsalo con calma y pregunta todo lo que quieras.\n\nTambién tiene que firmar tu madre, tu padre o tu tutor legal, que habrá leído esta misma información. Si tienes menos de 16 años, además tiene que traer un escrito en el que acredite que tienes madurez suficiente para decidirlo (Decret 90/2008, art. 6).',
      ca: 'Aquesta decisió és teva: ningú no et pot obligar. El que t’agrada avui potser no t’agradarà d’aquí a uns anys, així que pensa-t’ho amb calma i pregunta tot el que vulguis.\n\nTambé ha de signar la teva mare, el teu pare o el teu tutor legal, que haurà llegit aquesta mateixa informació. Si tens menys de 16 anys, a més ha de portar un escrit en què acrediti que tens prou maduresa per decidir-ho (Decret 90/2008, art. 6).',
    },
  },
};

/** Avisos de alarma tras el servicio: iguales en todos. */
export const ALARM = {
  es: 'Ve a un centro sanitario y avísanos si el enrojecimiento va a más o notas calor, pus, fiebre, mucho dolor o un picor que no se va.',
  ca: 'Ves a un centre sanitari i avisa’ns si la vermellor va a més o notes calor, pus, febre, molt dolor o una picor que no marxa.',
};

/** Decret 90/2008, anexo 1.g. */
export const DOCTOR: InfoSection = {
  key: 'medico',
  title: { es: 'Cuándo hablar antes con tu médico', ca: 'Quan parlar abans amb el teu metge' },
  body: {
    es: 'Si tienes una enfermedad, tomas medicación, has contestado que sí a alguna pregunta de salud o has tenido complicaciones otras veces, consulta a tu médico antes de seguir. No dejes ninguna medicación por tu cuenta.',
    ca: 'Si tens una malaltia, prens medicació, has contestat que sí a alguna pregunta de salut o has tingut complicacions altres vegades, consulta el teu metge abans de continuar. No deixis cap medicació pel teu compte.',
  },
};

// Tatuaje: información del art. 5.2 del Decret 90/2008 y anexo 1. PENDIENTE DE REVISIÓN por el asesor (AF-23).
import type { ServiceDefinition } from '../../profile/types.js';
import { ALARM, DOCTOR } from '../common.js';
import { pick } from '../health.js';

/** Comprobación de las tintas antes de usarlas (REACH, Reglamento (UE) 2020/2081) y columnas del registro (art. 10.3). */
export const INK_CHECK = {
  key: 'etiqueta_tintas',
  label: 'Le he enseñado la etiqueta de las tintas (ingredientes y avisos) antes de empezar.',
};

export const tattoo: ServiceDefinition = {
  key: 'tatuaje',
  label: { es: 'Tatuaje', ca: 'Tatuatge' },
  summary: { es: 'Tinta permanente en la piel', ca: 'Tinta permanent a la pell' },
  minAge: 0,
  health: pick('alergias', 'tinta_previa', 'piel', 'queloides', 'coagulacion', 'diabetes', 'cardiaco', 'epilepsia', 'inmunidad', 'embarazo', 'medicacion', 'sustancias', 'desmayos', 'fiebre'),
  zone: {
    label: { es: '¿En qué parte del cuerpo?', ca: 'A quina part del cos?' },
    hint: { es: 'Por ejemplo, antebrazo izquierdo por dentro', ca: 'Per exemple, avantbraç esquerre per dins' },
    figure: 'cuerpo',
  },
  description: {
    label: { es: '¿Qué te vas a tatuar?', ca: 'Què et tatuaràs?' },
    hint: { es: 'El diseño, el tamaño aproximado y si lleva color', ca: 'El disseny, la mida aproximada i si porta color' },
    required: true,
  },
  fields: [],
  information: [
    {
      key: 'que_es',
      title: { es: 'En qué consiste', ca: 'En què consisteix' },
      body: {
        es: 'Un tatuaje es un dibujo permanente. Se hace introduciendo tinta en la dermis, la capa de piel que hay debajo de la superficie, con agujas estériles de un solo uso.\n\nSegún el diseño puede llevar desde unos minutos hasta varias sesiones de horas. Duele o molesta, y cada persona lo nota de una forma distinta.',
        ca: 'Un tatuatge és un dibuix permanent. Es fa introduint tinta a la dermis, la capa de pell que hi ha sota la superfície, amb agulles estèrils d’un sol ús.\n\nSegons el disseny pot durar des d’uns minuts fins a diverses sessions d’hores. Fa mal o molesta, i cada persona ho nota d’una manera diferent.',
      },
    },
    {
      key: 'antes',
      title: { es: 'Antes de la sesión', ca: 'Abans de la sessió' },
      body: {
        es: '- Duerme y come bien: ayuda a no marearte.\n- No tomes alcohol ni otras drogas en las 24 horas anteriores.\n- Ven con la zona limpia, sin cremas y sin haberte quemado con el sol.\n- Si estás enfermo o tienes fiebre, avísanos y cambiamos la cita.',
        ca: '- Dorm i menja bé: ajuda a no marejar-te.\n- No prenguis alcohol ni altres drogues en les 24 hores anteriors.\n- Vine amb la zona neta, sense cremes i sense haver-te cremat amb el sol.\n- Si estàs malalt o tens febre, avisa’ns i canviem la cita.',
      },
    },
    {
      key: 'indicaciones',
      title: { es: 'Para qué sirve y cuándo no hacerlo', ca: 'Per a què serveix i quan no fer-ho' },
      body: {
        es: 'Un tatuaje es una decisión estética. No tiene finalidad médica ni sustituye a ningún tratamiento.\n\nNo se hace sobre heridas, quemaduras, infecciones, eccemas o psoriasis activa, ni sobre lunares o manchas, porque puede impedir que se detecte un cáncer de piel.\n\nNo se recomienda durante el embarazo y la lactancia, ni si has tenido alergia a una tinta, tienes las defensas bajas, sangras con facilidad o sueles hacer cicatrices abultadas, salvo que tu médico lo vea bien.',
        ca: 'Un tatuatge és una decisió estètica. No té finalitat mèdica ni substitueix cap tractament.\n\nNo es fa sobre ferides, cremades, infeccions, èczemes o psoriasi activa, ni sobre pigues o taques, perquè pot impedir que es detecti un càncer de pell.\n\nNo es recomana durant l’embaràs i la lactància, ni si has tingut al·lèrgia a una tinta, tens les defenses baixes, sagnes amb facilitat o acostumes a fer cicatrius inflades, tret que el teu metge ho vegi bé.',
      },
    },
    {
      key: 'riesgos',
      title: { es: 'Riesgos', ca: 'Riscos' },
      body: {
        es: 'Trabajamos con todas las medidas de higiene, pero aun así puede haber:\n- Dolor, hinchazón, enrojecimiento, algo de sangre y costras los primeros días. Es lo habitual.\n- Infección de la zona, sobre todo si no se cuida bien. En casos raros puede ser grave.\n- Alergia a la tinta, que puede aparecer semanas o años después. El rojo es el color que más reacciones da.\n- Cicatrices abultadas, bultos o cambios de color.\n- Mareo o desmayo durante la sesión.\n- Contagio de hepatitis B, hepatitis C o VIH si el material no fuera estéril. Por eso es de un solo uso o se esteriliza.\n\nSi te hacen una resonancia magnética, di que llevas un tatuaje: en casos raros la zona se calienta o se hincha. Durante unos meses no podrás donar sangre; pregunta el plazo al Banc de Sang.',
        ca: 'Treballem amb totes les mesures d’higiene, però tot i així hi pot haver:\n- Dolor, inflor, vermellor, una mica de sang i crostes els primers dies. És el més habitual.\n- Infecció de la zona, sobretot si no es cuida bé. En casos rars pot ser greu.\n- Al·lèrgia a la tinta, que pot aparèixer setmanes o anys després. El vermell és el color que dona més reaccions.\n- Cicatrius inflades, bonys o canvis de color.\n- Mareig o desmai durant la sessió.\n- Contagi d’hepatitis B, hepatitis C o VIH si el material no fos estèril. Per això és d’un sol ús o s’esterilitza.\n\nSi et fan una ressonància magnètica, digues que portes un tatuatge: en casos rars la zona s’escalfa o s’infla. Durant uns mesos no podràs donar sang; pregunta el termini al Banc de Sang.',
      },
    },
    {
      key: 'cuidados',
      title: { es: 'Cuidados después', ca: 'Cures després' },
      body: {
        es: `- Lávate las manos antes de tocar la zona.\n- Quita la protección cuando te digamos. Lava con agua tibia y jabón neutro 2 o 3 veces al día y seca con papel limpio, sin frotar.\n- Ponte una capa fina de la crema que te recomendemos.\n- No te rasques ni arranques las costras.\n- Durante 3 o 4 semanas evita el sol directo, la piscina, el mar, la sauna y los baños largos.\n- Usa ropa limpia y holgada. Cuando se cure, ponte siempre protección solar.\n\n${ALARM.es}`,
        ca: `- Renta’t les mans abans de tocar la zona.\n- Treu la protecció quan t’ho diguem. Renta amb aigua tèbia i sabó neutre 2 o 3 vegades al dia i eixuga amb paper net, sense fregar.\n- Posa’t una capa fina de la crema que et recomanem.\n- No et gratis ni arrenquis les crostes.\n- Durant 3 o 4 setmanes evita el sol directe, la piscina, el mar, la sauna i els banys llargs.\n- Fes servir roba neta i folgada. Quan es curi, posa’t sempre protecció solar.\n\n${ALARM.ca}`,
      },
    },
    {
      key: 'reversible',
      title: { es: '¿Se puede quitar?', ca: 'Es pot treure?' },
      body: {
        es: 'No del todo. Un tatuaje es para siempre. El láser puede aclararlo o borrarlo, pero hacen falta muchas sesiones, es caro, duele, puede dejar marcas y no siempre desaparece por completo. Algunos colores responden peor que otros.',
        ca: 'No del tot. Un tatuatge és per sempre. El làser el pot aclarir o esborrar, però calen moltes sessions, és car, fa mal, pot deixar marques i no sempre desapareix del tot. Alguns colors responen pitjor que d’altres.',
      },
    },
    {
      key: 'materiales',
      title: { es: 'Tintas y materiales', ca: 'Tintes i materials' },
      body: {
        es: 'Usamos agujas estériles de un solo uso, guantes desechables y tintas para tatuaje que cumplen la normativa europea. Antes de empezar te enseñaremos la etiqueta, con los ingredientes y los avisos de seguridad.\n\nAl terminar anotaremos la marca, el color, el lote y el número de registro de cada tinta, y te daremos un justificante con esos datos. Guárdalo: sirve si algún día tienes una reacción.',
        ca: 'Fem servir agulles estèrils d’un sol ús, guants d’un sol ús i tintes per a tatuatge que compleixen la normativa europea. Abans de començar t’ensenyarem l’etiqueta, amb els ingredients i els avisos de seguretat.\n\nEn acabar anotarem la marca, el color, el lot i el número de registre de cada tinta, i et donarem un justificant amb aquestes dades. Guarda’l: serveix si algun dia tens una reacció.',
      },
    },
    DOCTOR,
  ],
  staffChecks: [INK_CHECK],
  work: {
    products: {
      title: { es: 'Tintas utilizadas', ca: 'Tintes utilitzades' },
      columns: {
        brand: { es: 'Marca', ca: 'Marca' },
        name: { es: 'Color', ca: 'Color' },
        lot: { es: 'Lote', ca: 'Lot' },
        expiry: { es: 'Caducidad', ca: 'Caducitat' },
        registration: { es: 'N.º de registro AEMPS', ca: 'Núm. de registre AEMPS' },
      },
      required: true,
    },
    fields: [
      { key: 'agujas', type: 'texto', label: { es: 'Agujas o cartuchos (tipo y lote)', ca: 'Agulles o cartutxos (tipus i lot)' } },
    ],
  },
};

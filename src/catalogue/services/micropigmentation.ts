// Micropigmentación: información del art. 5.2 del Decret 90/2008 y anexo 1. PENDIENTE DE REVISIÓN por el asesor (AF-23).
import type { ServiceDefinition } from '../../profile/types.js';
import { ALARM, DOCTOR } from '../common.js';
import { pick } from '../health.js';
import { INK_CHECK, tattoo } from './tattoo.js';

export const micropigmentation: ServiceDefinition = {
  key: 'micropigmentacion',
  label: { es: 'Micropigmentación', ca: 'Micropigmentació' },
  summary: { es: 'Cejas, labios, ojos u otras zonas; dura entre 1 y 5 años', ca: 'Celles, llavis, ulls o altres zones; dura entre 1 i 5 anys' },
  minAge: 0,
  health: pick('alergias', 'tinta_previa', 'piel', 'queloides', 'tratamientos_zona', 'herpes', 'ojos', 'coagulacion', 'diabetes', 'cardiaco', 'epilepsia', 'inmunidad', 'embarazo', 'medicacion', 'sustancias', 'desmayos', 'fiebre'),
  zone: {
    label: { es: '¿Qué zona te vas a hacer?', ca: 'Quina zona et faràs?' },
    hint: { es: 'Por ejemplo, cejas', ca: 'Per exemple, celles' },
    figure: 'cara',
  },
  description: {
    label: { es: '¿Qué técnica y qué tono?', ca: 'Quina tècnica i quin to?' },
    hint: { es: 'Por ejemplo, pelo a pelo en tono castaño', ca: 'Per exemple, pèl a pèl en to castany' },
    required: true,
  },
  fields: [],
  information: [
    {
      key: 'que_es',
      title: { es: 'En qué consiste', ca: 'En què consisteix' },
      body: {
        es: 'La micropigmentación deposita pigmento en la parte más superficial de la dermis para dibujar o corregir cejas, labios, ojos u otras zonas. Se hace con agujas estériles de un solo uso y puede doler o molestar.\n\nLos primeros días el color se ve más intenso y el tamaño más grande. Se asienta entre las 4 y las 6 semanas, y casi siempre hace falta un repaso.',
        ca: 'La micropigmentació diposita pigment a la part més superficial de la dermis per dibuixar o corregir celles, llavis, ulls o altres zones. Es fa amb agulles estèrils d’un sol ús i pot fer mal o molestar.\n\nEls primers dies el color es veu més intens i la mida més gran. S’assenta entre les 4 i les 6 setmanes, i gairebé sempre cal un repàs.',
      },
    },
    {
      key: 'antes',
      title: { es: 'Antes de la sesión', ca: 'Abans de la sessió' },
      body: {
        es: '- No te depiles la zona la semana anterior ni te hagas peelings, láser, bótox o rellenos el mes anterior.\n- No tomes alcohol ni otras drogas en las 24 horas anteriores.\n- Si es en los labios y has tenido herpes, consulta antes a tu médico: puede volver a salir.\n- Si es en los ojos, quítate las lentillas y ven sin rímel ni extensiones de pestañas.\n- Acordaremos contigo la forma y el color sobre la piel antes de empezar.',
        ca: '- No et depilis la zona la setmana anterior ni et facis peelings, làser, bòtox o farciments el mes anterior.\n- No prenguis alcohol ni altres drogues en les 24 hores anteriors.\n- Si és als llavis i has tingut herpes, consulta abans el teu metge: pot tornar a sortir.\n- Si és als ulls, treu-te les lents de contacte i vine sense rímel ni extensions de pestanyes.\n- Acordarem amb tu la forma i el color sobre la pell abans de començar.',
      },
    },
    {
      key: 'indicaciones',
      title: { es: 'Para qué sirve y cuándo no hacerlo', ca: 'Per a què serveix i quan no fer-ho' },
      body: {
        es: 'Es una decisión estética. No tiene finalidad médica ni sustituye a ningún tratamiento.\n\nNo se hace sobre heridas, infecciones, herpes activo, eccemas, psoriasis activa, lunares o manchas sin diagnosticar.\n\nNo se recomienda durante el embarazo y la lactancia, ni si has tenido alergia a un pigmento, tienes las defensas bajas, la diabetes sin controlar, sangras con facilidad o sueles hacer cicatrices abultadas, salvo que tu médico lo vea bien.',
        ca: 'És una decisió estètica. No té finalitat mèdica ni substitueix cap tractament.\n\nNo es fa sobre ferides, infeccions, herpes actiu, èczemes, psoriasi activa, pigues o taques sense diagnosticar.\n\nNo es recomana durant l’embaràs i la lactància, ni si has tingut al·lèrgia a un pigment, tens les defenses baixes, la diabetis sense controlar, sagnes amb facilitat o acostumes a fer cicatrius inflades, tret que el teu metge ho vegi bé.',
      },
    },
    {
      key: 'riesgos',
      title: { es: 'Riesgos', ca: 'Riscos' },
      body: {
        es: 'Trabajamos con todas las medidas de higiene, pero aun así puede haber:\n- Hinchazón, enrojecimiento, costras finas y sensibilidad los primeros días. Es lo habitual.\n- Infección de la zona, sobre todo si no se cuida bien.\n- Alergia al pigmento, que puede aparecer mucho después.\n- Diferencias entre un lado y otro, o un color que con el tiempo se vuelve grisáceo o rojizo.\n- Cicatrices.\n- En los labios, que vuelva a salir un herpes.\n- En los ojos, irritación o una lesión.\n- Mareo o desmayo durante la sesión.\n- Contagio de hepatitis B, hepatitis C o VIH si el material no fuera estéril. Por eso es de un solo uso o se esteriliza.\n\nSi te hacen una resonancia magnética, di que llevas micropigmentación. Durante unos meses no podrás donar sangre; pregunta el plazo al Banc de Sang.',
        ca: 'Treballem amb totes les mesures d’higiene, però tot i així hi pot haver:\n- Inflor, vermellor, crostes fines i sensibilitat els primers dies. És el més habitual.\n- Infecció de la zona, sobretot si no es cuida bé.\n- Al·lèrgia al pigment, que pot aparèixer molt després.\n- Diferències entre un costat i l’altre, o un color que amb el temps es torna grisós o vermellós.\n- Cicatrius.\n- Als llavis, que torni a sortir un herpes.\n- Als ulls, irritació o una lesió.\n- Mareig o desmai durant la sessió.\n- Contagi d’hepatitis B, hepatitis C o VIH si el material no fos estèril. Per això és d’un sol ús o s’esterilitza.\n\nSi et fan una ressonància magnètica, digues que portes micropigmentació. Durant uns mesos no podràs donar sang; pregunta el termini al Banc de Sang.',
      },
    },
    {
      key: 'cuidados',
      title: { es: 'Cuidados después', ca: 'Cures després' },
      body: {
        es: `- Lávate las manos antes de tocar la zona.\n- Límpiala como te expliquemos y ponte una capa fina de la crema que te recomendemos.\n- No te rasques ni arranques las costras: se llevan el color.\n- Durante 2 semanas, no te maquilles la zona y evita el sol, la piscina, el mar, la sauna y sudar mucho.\n- Después usa protección solar: el sol aclara y cambia el color.\n- Espera a que se asiente, entre 4 y 6 semanas, para valorar el resultado y hacer el repaso.\n\n${ALARM.es}`,
        ca: `- Renta’t les mans abans de tocar la zona.\n- Neteja-la com t’expliquem i posa’t una capa fina de la crema que et recomanem.\n- No et gratis ni arrenquis les crostes: s’emporten el color.\n- Durant 2 setmanes, no et maquillis la zona i evita el sol, la piscina, el mar, la sauna i suar molt.\n- Després fes servir protecció solar: el sol aclareix i canvia el color.\n- Espera que s’assenti, entre 4 i 6 setmanes, per valorar el resultat i fer el repàs.\n\n${ALARM.ca}`,
      },
    },
    {
      key: 'reversible',
      title: { es: '¿Se puede quitar?', ca: 'Es pot treure?' },
      body: {
        es: 'No de un día para otro. Se va aclarando sola entre 1 y 5 años, según tu piel, el sol y la técnica, y puede quedar un resto de color. Quitarla antes exige láser u otros métodos, que cuestan dinero, duelen y no siempre la borran del todo.',
        ca: 'No d’un dia per l’altre. Es va aclarint sola entre 1 i 5 anys, segons la teva pell, el sol i la tècnica, i pot quedar-ne un rastre de color. Treure-la abans exigeix làser o altres mètodes, que costen diners, fan mal i no sempre l’esborren del tot.',
      },
    },
    {
      key: 'materiales',
      title: { es: 'Pigmentos y materiales', ca: 'Pigments i materials' },
      body: {
        es: 'Usamos agujas estériles de un solo uso, guantes desechables y pigmentos para maquillaje permanente que cumplen la normativa europea. Antes de empezar te enseñaremos la etiqueta, con los ingredientes y los avisos de seguridad.\n\nAl terminar anotaremos la marca, el color, el lote y el número de registro de cada pigmento, y te daremos un justificante con esos datos.',
        ca: 'Fem servir agulles estèrils d’un sol ús, guants d’un sol ús i pigments per a maquillatge permanent que compleixen la normativa europea. Abans de començar t’ensenyarem l’etiqueta, amb els ingredients i els avisos de seguretat.\n\nEn acabar anotarem la marca, el color, el lot i el número de registre de cada pigment, i et donarem un justificant amb aquestes dades.',
      },
    },
    DOCTOR,
  ],
  staffChecks: [
    INK_CHECK,
    { key: 'diseno_acordado', label: 'Ha visto y aprobado la forma y el color sobre la piel.' },
  ],
  work: {
    products: { ...(tattoo.work.products as NonNullable<typeof tattoo.work.products>), title: { es: 'Pigmentos utilizados', ca: 'Pigments utilitzats' } },
    fields: tattoo.work.fields,
  },
};

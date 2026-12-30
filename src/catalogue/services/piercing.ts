// Piercing: información del art. 5.2 del Decret 90/2008 y anexo 1. PENDIENTE DE REVISIÓN por el asesor (AF-23).
import type { ServiceDefinition } from '../../profile/types.js';
import { ALARM, DOCTOR } from '../common.js';
import { pick } from '../health.js';

export const piercing: ServiceDefinition = {
  key: 'piercing',
  label: { es: 'Piercing', ca: 'Pírcing' },
  summary: { es: 'Perforación para llevar una joya', ca: 'Perforació per portar una joia' },
  minAge: 0,
  health: pick('metales', 'alergias', 'tinta_previa', 'piel', 'queloides', 'coagulacion', 'diabetes', 'cardiaco', 'epilepsia', 'inmunidad', 'embarazo', 'medicacion', 'prueba_medica', 'sustancias', 'desmayos', 'fiebre'),
  zone: {
    label: { es: '¿Dónde te lo vas a hacer?', ca: 'On te’l faràs?' },
    hint: { es: 'Por ejemplo, hélix de la oreja izquierda', ca: 'Per exemple, hèlix de l’orella esquerra' },
    figure: 'joyas',
  },
  description: {
    label: { es: '¿Qué joya te vas a poner?', ca: 'Quina joia et posaràs?' },
    hint: { es: 'Por ejemplo, aro de titanio de 8 mm', ca: 'Per exemple, anella de titani de 8 mm' },
    required: false,
  },
  fields: [],
  information: [
    {
      key: 'que_es',
      title: { es: 'En qué consiste', ca: 'En què consisteix' },
      body: {
        es: 'Un piercing es una perforación en la piel, la mucosa o el cartílago para colocar una joya. Se hace con una aguja hueca, estéril y de un solo uso. Dura unos segundos y el dolor suele ser intenso pero breve.',
        ca: 'Un pírcing és una perforació a la pell, la mucosa o el cartílag per col·locar-hi una joia. Es fa amb una agulla buida, estèril i d’un sol ús. Dura uns segons i el dolor acostuma a ser intens però breu.',
      },
    },
    {
      key: 'antes',
      title: { es: 'Antes de la sesión', ca: 'Abans de la sessió' },
      body: {
        es: '- Come algo antes: ayuda a no marearte.\n- No tomes alcohol ni otras drogas en las 24 horas anteriores.\n- Dinos si algún metal te da alergia.\n- Si es en la boca, lávate bien los dientes y dinos si llevas ortodoncia o tienes prevista una visita al dentista.\n- Si estás enfermo o tienes fiebre, avísanos y cambiamos la cita.',
        ca: '- Menja alguna cosa abans: ajuda a no marejar-te.\n- No prenguis alcohol ni altres drogues en les 24 hores anteriors.\n- Digues-nos si algun metall et fa al·lèrgia.\n- Si és a la boca, renta’t bé les dents i digues-nos si portes ortodòncia o tens prevista una visita al dentista.\n- Si estàs malalt o tens febre, avisa’ns i canviem la cita.',
      },
    },
    {
      key: 'indicaciones',
      title: { es: 'Para qué sirve y cuándo no hacerlo', ca: 'Per a què serveix i quan no fer-ho' },
      body: {
        es: 'Es una decisión estética. No tiene finalidad médica.\n\nNo se hace sobre heridas, infecciones, eccemas, lunares o cicatrices recientes, ni con una joya de un metal que te dé alergia.\n\nNo se recomienda, salvo que tu médico lo vea bien, si estás embarazada o das el pecho, tienes una válvula artificial u otra enfermedad del corazón, las defensas bajas, la diabetes sin controlar, sangras con facilidad o sueles hacer cicatrices abultadas.',
        ca: 'És una decisió estètica. No té finalitat mèdica.\n\nNo es fa sobre ferides, infeccions, èczemes, pigues o cicatrius recents, ni amb una joia d’un metall que et faci al·lèrgia.\n\nNo es recomana, tret que el teu metge ho vegi bé, si estàs embarassada o dones el pit, tens una vàlvula artificial o una altra malaltia del cor, les defenses baixes, la diabetis sense controlar, sagnes amb facilitat o acostumes a fer cicatrius inflades.',
      },
    },
    {
      key: 'riesgos',
      title: { es: 'Riesgos', ca: 'Riscos' },
      body: {
        es: 'Trabajamos con todas las medidas de higiene, pero aun así puede haber:\n- Dolor, hinchazón, algo de sangre y un líquido claro que forma costra los primeros días. Es lo habitual.\n- Infección. En el cartílago de la oreja es menos frecuente, pero puede deformarla.\n- Alergia al metal de la joya.\n- Rechazo: el cuerpo empuja la joya hacia fuera. También puede desgarrarse si se engancha.\n- Cicatrices abultadas.\n- En la lengua, los labios o la nariz: daños en los dientes o las encías, y dificultad para hablar o tragar los primeros días.\n- Mareo o desmayo.\n- Contagio de hepatitis B, hepatitis C o VIH si el material no fuera estéril. Por eso es de un solo uso o se esteriliza.\n\nDurante unos meses no podrás donar sangre; pregunta el plazo al Banc de Sang.',
        ca: 'Treballem amb totes les mesures d’higiene, però tot i així hi pot haver:\n- Dolor, inflor, una mica de sang i un líquid clar que forma crosta els primers dies. És el més habitual.\n- Infecció. Al cartílag de l’orella és menys freqüent, però la pot deformar.\n- Al·lèrgia al metall de la joia.\n- Rebuig: el cos empeny la joia cap enfora. També es pot esquinçar si s’enganxa.\n- Cicatrius inflades.\n- A la llengua, els llavis o el nas: danys a les dents o les genives, i dificultat per parlar o empassar els primers dies.\n- Mareig o desmai.\n- Contagi d’hepatitis B, hepatitis C o VIH si el material no fos estèril. Per això és d’un sol ús o s’esterilitza.\n\nDurant uns mesos no podràs donar sang; pregunta el termini al Banc de Sang.',
      },
    },
    {
      key: 'cuidados',
      title: { es: 'Cuidados después', ca: 'Cures després' },
      body: {
        es: `- Lávate las manos antes de tocarlo.\n- Limpia la zona 2 veces al día con suero fisiológico estéril y seca con papel limpio.\n- No gires, muevas ni quites la joya hasta que cicatrice.\n- Evita la piscina, el mar, la sauna, el maquillaje y las cremas en la zona mientras cicatriza.\n- Si es en la boca, enjuágate después de comer con un colutorio sin alcohol y evita el tabaco, el alcohol y lo picante.\n- Tarda en cicatrizar: unas 6 u 8 semanas en el lóbulo o la boca y de 6 meses a 1 año en el cartílago, el ombligo o el pezón.\n\n${ALARM.es} Si se infecta, no quites la joya sin consultarlo: la herida puede cerrarse con la infección dentro.`,
        ca: `- Renta’t les mans abans de tocar-lo.\n- Neteja la zona 2 vegades al dia amb sèrum fisiològic estèril i eixuga amb paper net.\n- No giris, moguis ni treguis la joia fins que cicatritzi.\n- Evita la piscina, el mar, la sauna, el maquillatge i les cremes a la zona mentre cicatritza.\n- Si és a la boca, esbandeix-te després de menjar amb un col·lutori sense alcohol i evita el tabac, l’alcohol i el picant.\n- Triga a cicatritzar: unes 6 o 8 setmanes al lòbul o la boca i de 6 mesos a 1 any al cartílag, el melic o el mugró.\n\n${ALARM.ca} Si s’infecta, no treguis la joia sense consultar-ho: la ferida es pot tancar amb la infecció a dins.`,
      },
    },
    {
      key: 'reversible',
      title: { es: '¿Se puede deshacer?', ca: 'Es pot desfer?' },
      body: {
        es: 'Casi siempre. Si quitas la joya, el agujero se cierra o se hace pequeño, pero suele quedar una marca y a veces una cicatriz. Cuanto más tiempo lo hayas llevado y más grande sea, más se notará.',
        ca: 'Gairebé sempre. Si treus la joia, el forat es tanca o es fa petit, però acostuma a quedar una marca i de vegades una cicatriu. Com més temps l’hagis portat i més gran sigui, més es notarà.',
      },
    },
    {
      key: 'materiales',
      title: { es: 'Joyas y materiales', ca: 'Joies i materials' },
      body: {
        es: 'Usamos agujas estériles de un solo uso y joyas esterilizadas de materiales aptos para una primera perforación, que respetan el límite europeo de níquel. Al terminar anotaremos la joya que te hemos puesto y su material, y te daremos un justificante.',
        ca: 'Fem servir agulles estèrils d’un sol ús i joies esterilitzades de materials aptes per a una primera perforació, que respecten el límit europeu de níquel. En acabar anotarem la joia que t’hem posat i el seu material, i et donarem un justificant.',
      },
    },
    DOCTOR,
  ],
  staffChecks: [
    { key: 'joya_esteril', label: 'La joya es apta para primera perforación, está esterilizada y no es de un metal que le dé alergia.' },
  ],
  work: {
    products: {
      title: { es: 'Joya colocada', ca: 'Joia col·locada' },
      columns: {
        brand: { es: 'Marca o proveedor', ca: 'Marca o proveïdor' },
        name: { es: 'Joya, medida y material', ca: 'Joia, mida i material' },
        lot: { es: 'Lote o referencia', ca: 'Lot o referència' },
      },
      required: true,
    },
    fields: [
      { key: 'agujas', type: 'texto', label: { es: 'Aguja (calibre y lote)', ca: 'Agulla (calibre i lot)' } },
    ],
  },
};

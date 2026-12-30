// Eliminación de tatuajes y micropigmentación con láser. Información y advertencias del Reglamento (UE) 2022/2346,
// anexo VI (equipos que emiten radiación de alta intensidad sin finalidad médica). PENDIENTE DE REVISIÓN (AF-23).
// OJO: antes de activar este servicio, el negocio tiene que confirmar que puede prestarlo (docs/laser.md).
import type { ServiceDefinition } from '../../profile/types.js';
import { ALARM, DOCTOR } from '../common.js';
import { pick } from '../health.js';

export const laser: ServiceDefinition = {
  key: 'laser',
  label: { es: 'Eliminación con láser', ca: 'Eliminació amb làser' },
  summary: { es: 'Aclarar o borrar un tatuaje o una micropigmentación', ca: 'Aclarir o esborrar un tatuatge o una micropigmentació' },
  // Anexo VI: estos equipos no se usan en menores de 18 años.
  minAge: 18,
  health: pick('laser_embarazo', 'laser_epilepsia', 'laser_diabetes', 'laser_cancer', 'laser_piel', 'laser_sol', 'laser_farmacos', 'queloides', 'laser_previo', 'alergias', 'coagulacion', 'cardiaco', 'inmunidad', 'medicacion', 'desmayos', 'fiebre'),
  zone: {
    label: { es: '¿En qué parte del cuerpo está?', ca: 'A quina part del cos és?' },
    hint: { es: 'Por ejemplo, hombro derecho', ca: 'Per exemple, espatlla dreta' },
    figure: 'cuerpo',
  },
  description: {
    label: { es: '¿Qué quieres quitar o aclarar?', ca: 'Què vols treure o aclarir?' },
    hint: { es: 'El tamaño, los colores y cuántos años tiene', ca: 'La mida, els colors i quants anys té' },
    required: true,
  },
  fields: [
    {
      key: 'reaccion_sol', type: 'opciones', required: true,
      label: { es: '¿Qué le pasa a tu piel si tomas el sol sin protección?', ca: 'Què li passa a la teva pell si prens el sol sense protecció?' },
      help: { es: 'Sirve para ajustar el láser a tu tono de piel.', ca: 'Serveix per ajustar el làser al teu to de pell.' },
      options: [
        { value: 'I', label: { es: 'Se quema siempre y nunca se broncea', ca: 'Es crema sempre i mai es bronzeja' } },
        { value: 'II', label: { es: 'Se quema casi siempre y se broncea poco', ca: 'Es crema gairebé sempre i es bronzeja poc' } },
        { value: 'III', label: { es: 'A veces se quema y se broncea poco a poco', ca: 'De vegades es crema i es bronzeja a poc a poc' } },
        { value: 'IV', label: { es: 'Se quema poco y se broncea con facilidad', ca: 'Es crema poc i es bronzeja amb facilitat' } },
        { value: 'V', label: { es: 'Casi nunca se quema; mi piel es morena', ca: 'Gairebé mai es crema; la meva pell és morena' } },
        { value: 'VI', label: { es: 'Nunca se quema; mi piel es negra', ca: 'Mai es crema; la meva pell és negra' } },
      ],
    },
    {
      key: 'consulta_medica', type: 'opciones', required: true,
      label: { es: '¿Un médico te ha visto la zona para este tratamiento?', ca: 'Un metge t’ha vist la zona per a aquest tractament?' },
      help: { es: 'La normativa europea recomienda hacerlo antes de empezar. Trae el resultado.', ca: 'La normativa europea recomana fer-ho abans de començar. Porta el resultat.' },
      options: [
        { value: 'si', label: { es: 'Sí, y traigo el resultado', ca: 'Sí, i porto el resultat' } },
        { value: 'pendiente', label: { es: 'Sí, pero no lo traigo', ca: 'Sí, però no el porto' } },
        { value: 'no', label: { es: 'Todavía no', ca: 'Encara no' } },
      ],
    },
  ],
  information: [
    {
      key: 'que_es',
      title: { es: 'En qué consiste', ca: 'En què consisteix' },
      body: {
        es: 'El láser lanza pulsos de luz muy cortos que rompen la tinta en trozos diminutos. Tu cuerpo los va eliminando durante las semanas siguientes.\n\nHacen falta varias sesiones, separadas normalmente entre 6 y 8 semanas. No podemos prometer cuántas ni el resultado: dependen de los colores, la cantidad de tinta, su profundidad, los años que tenga y tu piel. El negro responde mejor; el verde, el azul claro, el amarillo y el blanco, peor.',
        ca: 'El làser llança polsos de llum molt curts que trenquen la tinta en trossos diminuts. El teu cos els va eliminant durant les setmanes següents.\n\nCalen diverses sessions, separades normalment entre 6 i 8 setmanes. No podem prometre quantes ni el resultat: depenen dels colors, la quantitat de tinta, la seva profunditat, els anys que tingui i la teva pell. El negre respon millor; el verd, el blau clar, el groc i el blanc, pitjor.',
      },
    },
    {
      key: 'antes',
      title: { es: 'Antes de cada sesión', ca: 'Abans de cada sessió' },
      body: {
        es: '- Pide a tu médico que te examine la zona. La normativa europea lo recomienda antes de empezar, y no te trataremos hasta conocer el resultado.\n- No tomes el sol ni rayos UVA, ni uses autobronceador en la zona, durante las 4 semanas anteriores.\n- Dinos qué medicamentos tomas: algunos hacen la piel más sensible a la luz.\n- Ven con la zona limpia, sin cremas, perfume ni maquillaje, y sin haber usado retinol o ácidos esa semana.\n- Te daremos por escrito la información del fabricante del aparato y haremos primero una prueba en un trozo pequeño.',
        ca: '- Demana al teu metge que t’examini la zona. La normativa europea ho recomana abans de començar, i no et tractarem fins a conèixer el resultat.\n- No prenguis el sol ni raigs UVA, ni facis servir autobronzejador a la zona, durant les 4 setmanes anteriors.\n- Digues-nos quins medicaments prens: alguns fan la pell més sensible a la llum.\n- Vine amb la zona neta, sense cremes, perfum ni maquillatge, i sense haver fet servir retinol o àcids aquella setmana.\n- Et donarem per escrit la informació del fabricant de l’aparell i farem primer una prova en un tros petit.',
      },
    },
    {
      key: 'indicaciones',
      title: { es: 'Para qué sirve y cuándo no hacerlo', ca: 'Per a què serveix i quan no fer-ho' },
      body: {
        es: 'Sirve para aclarar o borrar tatuajes y micropigmentación. Es una decisión estética, sin finalidad médica. Solo se hace a mayores de 18 años.\n\nNo se hace, salvo que tu médico lo autorice por escrito:\n- Si estás embarazada.\n- Si tienes epilepsia o la luz te provoca crisis.\n- Si tienes diabetes.\n- En zonas con lunares, manchas sospechosas o riesgo de cáncer de piel.\n- Sobre heridas, granos, irritación o infección.\n- Con la piel bronceada, o si tomas o te pones productos que la hacen sensible a la luz.',
        ca: 'Serveix per aclarir o esborrar tatuatges i micropigmentació. És una decisió estètica, sense finalitat mèdica. Només es fa a majors de 18 anys.\n\nNo es fa, tret que el teu metge ho autoritzi per escrit:\n- Si estàs embarassada.\n- Si tens epilèpsia o la llum et provoca crisis.\n- Si tens diabetis.\n- En zones amb pigues, taques sospitoses o risc de càncer de pell.\n- Sobre ferides, grans, irritació o infecció.\n- Amb la pell bronzejada, o si prens o et poses productes que la fan sensible a la llum.',
      },
    },
    {
      key: 'riesgos',
      title: { es: 'Riesgos', ca: 'Riscos' },
      body: {
        es: '- Dolor durante la sesión, y enrojecimiento, hinchazón, ampollas y costras los días siguientes. Es lo habitual.\n- Quemaduras.\n- Infección.\n- Cicatrices, también abultadas.\n- Manchas más claras o más oscuras en la piel, que pueden durar meses o quedarse para siempre. Son más frecuentes en pieles morenas o bronceadas.\n- Que algunas tintas blancas, rojas o del color de la piel se oscurezcan de golpe.\n- Alergia al liberarse la tinta.\n- Que el tatuaje no se borre del todo.\n- Lesiones graves en los ojos si les llega la luz. Nadie puede estar en la sala sin las gafas de protección.',
        ca: '- Dolor durant la sessió, i vermellor, inflor, butllofes i crostes els dies següents. És el més habitual.\n- Cremades.\n- Infecció.\n- Cicatrius, també inflades.\n- Taques més clares o més fosques a la pell, que poden durar mesos o quedar-se per sempre. Són més freqüents en pells morenes o bronzejades.\n- Que algunes tintes blanques, vermelles o del color de la pell s’enfosqueixin de cop.\n- Al·lèrgia en alliberar-se la tinta.\n- Que el tatuatge no s’esborri del tot.\n- Lesions greus als ulls si els arriba la llum. Ningú no pot ser a la sala sense les ulleres de protecció.',
      },
    },
    {
      key: 'cuidados',
      title: { es: 'Cuidados después', ca: 'Cures després' },
      body: {
        es: `- Enfría la zona con compresas frías los primeros dos días, sin poner hielo directamente.\n- Mantenla limpia y tapada, con la pomada que te indiquemos.\n- No revientes las ampollas ni arranques las costras.\n- Evita la piscina, el mar, la sauna y el ejercicio intenso hasta que la piel esté cerrada.\n- No tomes el sol en la zona durante todo el tratamiento y usa protección 50 cuando esté curada.\n\n${ALARM.es} Avísanos también si te salen ampollas grandes o manchas nuevas.`,
        ca: `- Refreda la zona amb compreses fredes els primers dos dies, sense posar-hi gel directament.\n- Mantén-la neta i tapada, amb la pomada que t’indiquem.\n- No rebentis les butllofes ni arrenquis les crostes.\n- Evita la piscina, el mar, la sauna i l’exercici intens fins que la pell estigui tancada.\n- No prenguis el sol a la zona durant tot el tractament i fes servir protecció 50 quan estigui curada.\n\n${ALARM.ca} Avisa’ns també si et surten butllofes grans o taques noves.`,
      },
    },
    {
      key: 'reversible',
      title: { es: '¿Se puede deshacer?', ca: 'Es pot desfer?' },
      body: {
        es: 'No. La tinta que se rompe no se recupera, y las cicatrices o los cambios de color de la piel pueden ser permanentes. Puedes dejar el tratamiento cuando quieras: el tatuaje se quedará como esté en ese momento.',
        ca: 'No. La tinta que es trenca no es recupera, i les cicatrius o els canvis de color de la pell poden ser permanents. Pots deixar el tractament quan vulguis: el tatuatge es quedarà com estigui en aquell moment.',
      },
    },
    {
      key: 'materiales',
      title: { es: 'Aparato y materiales', ca: 'Aparell i materials' },
      body: {
        es: 'Usamos un láser para tatuajes con marcado CE, gafas de protección para ti y para el equipo y material de cura de un solo uso. En cada sesión anotaremos el aparato, la longitud de onda, la energía, el tamaño del punto y el número de pulsos, y te daremos un justificante.',
        ca: 'Fem servir un làser per a tatuatges amb marcatge CE, ulleres de protecció per a tu i per a l’equip i material de cura d’un sol ús. A cada sessió anotarem l’aparell, la longitud d’ona, l’energia, la mida del punt i el nombre de polsos, i et donarem un justificant.',
      },
    },
    DOCTOR,
  ],
  staffChecks: [
    { key: 'anexo_fabricante', label: 'Le he entregado el anexo del fabricante del aparato (Reglamento (UE) 2022/2346).' },
    { key: 'consulta_medica', label: 'He visto el resultado de su consulta médica y no desaconseja el tratamiento.' },
    { key: 'piel_sin_broncear', label: 'La zona no está bronceada ni tiene lunares, heridas o irritación.' },
    { key: 'gafas', label: 'Todas las personas de la sala llevarán gafas para la longitud de onda que se usa.' },
  ],
  work: {
    products: null,
    fields: [
      { key: 'aparato', type: 'texto', required: true, label: { es: 'Aparato (marca, modelo y n.º de serie)', ca: 'Aparell (marca, model i núm. de sèrie)' } },
      { key: 'longitud_onda', type: 'texto', required: true, label: { es: 'Longitud de onda (nm)', ca: 'Longitud d’ona (nm)' } },
      { key: 'fluencia', type: 'texto', required: true, label: { es: 'Fluencia (J/cm²)', ca: 'Fluència (J/cm²)' } },
      { key: 'punto', type: 'texto', required: true, label: { es: 'Tamaño del punto (mm)', ca: 'Mida del punt (mm)' } },
      { key: 'pulsos', type: 'texto', label: { es: 'Frecuencia y número de pulsos', ca: 'Freqüència i nombre de polsos' } },
      { key: 'reaccion', type: 'texto', label: { es: 'Reacción de la piel al terminar', ca: 'Reacció de la pell en acabar' } },
    ],
  },
};

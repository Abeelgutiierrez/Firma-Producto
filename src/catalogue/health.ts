// Biblioteca de preguntas de salud (AF-38). Cada servicio elige las suyas; un perfil puede añadir otras.
// Los niveles y avisos son la propuesta de la plantilla: los tiene que validar el asesor sanitario del negocio (AF-23).
// Fuentes: Decret 90/2008 (anexo 1), Reglamento (UE) 2022/2346 (anexo VI) y fichas de la AEMPS sobre tintas.
import type { HealthQuestion } from '../profile/types.js';

const q = (key: string, es: string, ca: string, level: HealthQuestion['level'] = 'revisar', staffNote?: string): HealthQuestion =>
  ({ key, label: { es, ca }, level, ...(staffNote ? { staffNote } : {}) });

const LASER_NOTE = 'El Reglamento (UE) 2022/2346 lo recoge como contraindicación: no tratar sin el resultado de la consulta médica.';

export const HEALTH = {
  alergias: q('alergias',
    '¿Tienes alguna alergia (látex, metales, tintas, desinfectantes, anestésicos)?',
    'Tens alguna al·lèrgia (làtex, metalls, tintes, desinfectants, anestèsics)?'),
  tinta_previa: q('tinta_previa',
    '¿Has tenido alguna reacción o problema con un tatuaje, una micropigmentación o un piercing anterior?',
    'Has tingut alguna reacció o problema amb un tatuatge, una micropigmentació o un pírcing anterior?'),
  piel: q('piel',
    '¿Tienes alguna enfermedad de la piel o heridas, lunares, manchas o infecciones en la zona?',
    'Tens alguna malaltia de la pell o ferides, pigues, taques o infeccions a la zona?', 'revisar',
    'No se trabaja sobre lunares, manchas sin diagnosticar, heridas ni piel infectada.'),
  queloides: q('queloides',
    '¿Se te han quedado cicatrices abultadas o gruesas (queloides) alguna vez?',
    'T’han quedat mai cicatrius inflades o gruixudes (queloides)?'),
  coagulacion: q('coagulacion',
    '¿Sangras con facilidad, tienes hemofilia u otro problema de coagulación, o tomas anticoagulantes o aspirina?',
    'Sagnes amb facilitat, tens hemofília o un altre problema de coagulació, o prens anticoagulants o aspirina?', 'informe',
    'Nunca aconsejes dejar la medicación: tiene que decidirlo su médico.'),
  diabetes: q('diabetes', '¿Tienes diabetes?', 'Tens diabetis?', 'revisar',
    'Cicatriza peor y se infecta con más facilidad si no está controlada.'),
  cardiaco: q('cardiaco',
    '¿Tienes una enfermedad del corazón, una válvula artificial o un marcapasos?',
    'Tens una malaltia del cor, una vàlvula artificial o un marcapassos?', 'informe',
    'Algunas personas necesitan antibiótico preventivo: tiene que indicarlo su médico.'),
  epilepsia: q('epilepsia',
    '¿Tienes epilepsia o has tenido convulsiones?',
    'Tens epilèpsia o has tingut convulsions?'),
  inmunidad: q('inmunidad',
    '¿Tienes una enfermedad infecciosa, o alguna enfermedad o tratamiento que baje tus defensas?',
    'Tens una malaltia infecciosa, o alguna malaltia o tractament que et baixi les defenses?'),
  embarazo: q('embarazo',
    '¿Estás embarazada, crees que puedes estarlo o das el pecho?',
    'Estàs embarassada, creus que ho pots estar o dones el pit?', 'revisar',
    'Se recomienda esperar a que termine el embarazo y la lactancia.'),
  medicacion: q('medicacion',
    '¿Tomas alguna medicación o la has tomado en las últimas dos semanas?',
    'Prens alguna medicació o n’has pres en les últimes dues setmanes?'),
  sustancias: q('sustancias',
    '¿Has tomado alcohol u otras drogas en las últimas 24 horas?',
    'Has pres alcohol o altres drogues en les últimes 24 hores?', 'revisar',
    'Si está bajo los efectos del alcohol u otras drogas, su consentimiento no es válido: cambia la cita.'),
  desmayos: q('desmayos',
    '¿Te mareas o te desmayas con facilidad, por ejemplo cuando te sacan sangre?',
    'Et mareges o et desmaies amb facilitat, per exemple quan et treuen sang?'),
  fiebre: q('fiebre',
    '¿Te encuentras mal hoy o tienes fiebre?',
    'Et trobes malament avui o tens febre?', 'revisar', 'Es mejor cambiar la cita.'),

  // Piercing
  metales: q('metales',
    '¿Te da alergia algún metal, como el níquel de la bisutería o de los botones?',
    'Et fa al·lèrgia algun metall, com el níquel de la bijuteria o dels botons?'),
  prueba_medica: q('prueba_medica',
    '¿Tienes prevista en los próximos meses una operación, una resonancia o un tratamiento dental en la zona?',
    'Tens prevista en els propers mesos una operació, una ressonància o un tractament dental a la zona?'),

  // Micropigmentación
  tratamientos_zona: q('tratamientos_zona',
    '¿Te has hecho en la zona, en el último mes, bótox, rellenos, láser, peeling o tratamientos con ácidos o retinol?',
    'T’has fet a la zona, en l’últim mes, bòtox, farciments, làser, peeling o tractaments amb àcids o retinol?'),
  herpes: q('herpes',
    '¿Has tenido herpes labial (calenturas) alguna vez?',
    'Has tingut mai herpes labial?', 'revisar',
    'En labios puede reactivarse: conviene que consulte antes a su médico.'),
  ojos: q('ojos',
    '¿Tienes algún problema en los ojos, te has operado de la vista o llevas lentillas?',
    'Tens algun problema als ulls, t’has operat de la vista o portes lents de contacte?'),

  // Láser: contraindicaciones del anexo VI del Reglamento (UE) 2022/2346
  laser_embarazo: q('laser_embarazo',
    '¿Estás embarazada, crees que puedes estarlo o das el pecho?',
    'Estàs embarassada, creus que ho pots estar o dones el pit?', 'informe', LASER_NOTE),
  laser_epilepsia: q('laser_epilepsia',
    '¿Tienes epilepsia, o la luz intensa o los destellos te han provocado crisis o convulsiones?',
    'Tens epilèpsia, o la llum intensa o els flaixos t’han provocat crisis o convulsions?', 'informe', LASER_NOTE),
  laser_diabetes: q('laser_diabetes', '¿Tienes diabetes?', 'Tens diabetis?', 'informe', LASER_NOTE),
  laser_cancer: q('laser_cancer',
    '¿Has tenido cáncer de piel, o tienes en la zona un lunar o una mancha que haya cambiado o que no te haya visto un médico?',
    'Has tingut càncer de pell, o tens a la zona una piga o una taca que hagi canviat o que no t’hagi vist un metge?', 'informe', LASER_NOTE),
  laser_piel: q('laser_piel',
    '¿Tienes en la zona heridas, granos, irritación, infección o alguna enfermedad de la piel?',
    'Tens a la zona ferides, grans, irritació, infecció o alguna malaltia de la pell?', 'informe', LASER_NOTE),
  laser_sol: q('laser_sol',
    '¿Has tomado el sol o rayos UVA, o has usado autobronceador en la zona, en las últimas 4 semanas?',
    'Has pres el sol o raigs UVA, o has fet servir autobronzejador a la zona, en les últimes 4 setmanes?', 'revisar',
    'La piel bronceada se quema y se mancha con más facilidad: espera a que recupere su tono.'),
  laser_farmacos: q('laser_farmacos',
    '¿Tomas o te aplicas algo que haga la piel más sensible a la luz (isotretinoína, algunos antibióticos, antiinflamatorios, hipérico, retinol, ácidos)?',
    'Prens o t’apliques res que faci la pell més sensible a la llum (isotretinoïna, alguns antibiòtics, antiinflamatoris, hipèric, retinol, àcids)?', 'informe', LASER_NOTE),
  laser_previo: q('laser_previo',
    '¿Te has tratado antes la zona con láser, luz pulsada, cirugía, cremas o cualquier otro método para borrar el tatuaje?',
    'T’has tractat abans la zona amb làser, llum polsada, cirurgia, cremes o qualsevol altre mètode per esborrar el tatuatge?'),
} as const satisfies Record<string, HealthQuestion>;

export type HealthKey = keyof typeof HEALTH;

export const pick = (...keys: HealthKey[]): HealthQuestion[] => keys.map((k) => HEALTH[k]);

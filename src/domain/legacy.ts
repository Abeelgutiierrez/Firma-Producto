// Consentimientos firmados antes de la versión 1.0 (esquema 1). Entonces no se guardaba una copia íntegra de lo
// firmado: aquí se reconstruye, con los textos de aquella versión, para poder consultarlos. Su huella no se puede
// volver a calcular y la aplicación lo dice. Ya no se crean consentimientos así: NO CAMBIAR ESTOS TEXTOS.
import { reference } from './record.js';
import type { SignedRecord } from './record.js';
import type { Client, Signature, Studio } from './types.js';
import { APP_TZ, fmtInstant } from './util.js';

const SERVICES: Record<string, { label: string; permanent: boolean }> = {
  tatuaje: { label: 'Tatuaje', permanent: true },
  micropigmentacion: { label: 'Micropigmentación', permanent: false },
  piercing: { label: 'Piercing', permanent: false },
};
const serviceOf = (key: string): { label: string; permanent: boolean } => SERVICES[key] ?? { label: key, permanent: false };

const HEALTH_QUESTIONS: ReadonlyArray<{ key: string; label: string }> = [
  { key: 'alergias', label: '¿Tienes alguna alergia conocida (látex, metales, pigmentos, anestésicos, desinfectantes)?' },
  { key: 'piel', label: '¿Tienes alguna afección de la piel en la zona (psoriasis, eccema, lunares, heridas, tendencia a queloides)?' },
  { key: 'diabetes', label: '¿Tienes diabetes?' },
  { key: 'coagulacion', label: '¿Tienes problemas de coagulación o tomas anticoagulantes o antiagregantes (Sintrom, aspirina...)?' },
  { key: 'cardiaco', label: '¿Tienes alguna enfermedad cardíaca o llevas marcapasos?' },
  { key: 'epilepsia', label: '¿Tienes epilepsia o has sufrido convulsiones?' },
  { key: 'inmunidad', label: '¿Tienes alguna enfermedad infecciosa o que afecte a tus defensas?' },
  { key: 'embarazo', label: '¿Estás embarazada o en periodo de lactancia?' },
  { key: 'medicacion', label: '¿Tomas actualmente alguna medicación?' },
  { key: 'sustancias', label: '¿Has consumido alcohol u otras drogas en las últimas 24 horas?' },
  { key: 'desmayos', label: '¿Tienes tendencia a marearte o desmayarte?' },
];

/** Documento informativo que se enseñaba en el formulario. */
function infoDocument(studio: Pick<Studio, 'name' | 'cif' | 'email'>, serviceKey: string): Array<{ title: string; text: string }> {
  const service = serviceOf(serviceKey);
  const nombre = studio.name;
  return [
    {
      title: 'En qué consiste',
      text: serviceKey === 'piercing'
        ? 'El piercing consiste en perforar la piel o el cartílago con una aguja estéril de un solo uso para colocar una joya de material apto para primera colocación.'
        : `La técnica consiste en introducir pigmentos en la dermis mediante agujas estériles de un solo uso. ${service.permanent ? 'El resultado es PERMANENTE y su eliminación posterior es costosa, puede requerir varias sesiones de láser y no siempre es completa.' : 'El resultado es semipermanente y se va aclarando con el tiempo; puede requerir retoques.'}`,
    },
    {
      title: 'Riesgos posibles',
      text: 'Aunque se aplican todas las medidas higiénico-sanitarias exigidas, pueden aparecer: infección local, reacción alérgica a los pigmentos o a los materiales, inflamación, sangrado leve, cicatrices o queloides, y cambios en el resultado por una mala cicatrización. Si tienes previsto hacerte una resonancia magnética, informa de que tienes un tatuaje o micropigmentación. Algunos tatuajes pueden limitar temporalmente la donación de sangre.',
    },
    {
      title: 'Cuidados después de la sesión',
      text: 'Lávate las manos antes de tocar la zona. Limpia con agua y jabón neutro 2 o 3 veces al día y aplica una capa fina de la crema recomendada. No rasques ni arranques las costras. Evita el sol, la piscina, el mar, la sauna y los baños largos durante al menos dos semanas. Si observas enrojecimiento creciente, pus, fiebre o dolor intenso, acude a un centro sanitario.',
    },
    {
      title: 'Material y trazabilidad',
      text: `${nombre} utiliza material estéril de un solo uso y pigmentos autorizados. El aplicador anotará en tu ficha la marca, el color y el lote de las tintas utilizadas para garantizar la trazabilidad.`,
    },
    {
      title: 'Menores de edad',
      text: 'Las personas menores de edad necesitan la autorización por escrito de su padre, madre o tutor legal. Las personas menores de 16 años deben aportar además un certificado de madurez.',
    },
    {
      title: 'Protección de datos',
      text: `Responsable: ${nombre}${studio.cif ? ' (' + studio.cif + ')' : ''}. Finalidad: gestionar tu consentimiento informado, cumplir las obligaciones sanitarias y conservar la trazabilidad del servicio. Base legal: tu consentimiento y el cumplimiento de obligaciones legales. Tus datos de salud solo se usan para valorar si es seguro realizar el servicio. No se ceden a terceros salvo obligación legal. Puedes ejercer tus derechos de acceso, rectificación, supresión, oposición, limitación y portabilidad escribiendo a ${studio.email || 'el establecimiento'}. También puedes reclamar ante la Autoridad Catalana de Protección de Datos o la AEPD.`,
    },
  ];
}

function declarations(studio: Pick<Studio, 'name'>, serviceKey: string): string[] {
  const service = serviceOf(serviceKey);
  return [
    `He leído y entendido el documento informativo sobre la práctica de ${service.label.toLowerCase()} y he podido resolver mis dudas con el aplicador.`,
    'Declaro que los datos de salud que he facilitado son ciertos y que no he omitido información relevante.',
    `Autorizo a ${studio.name} a realizarme el servicio descrito en la zona indicada.`,
  ];
}

/** Datos de un consentimiento antiguo, tal como están en la base. */
export interface LegacyConsent {
  id: string;
  signedAt: string;
  service: string;
  zone: string;
  description: string;
  artist: string;
  ageAtSigning: number;
  checks: { read?: boolean; privacy?: boolean; marketing?: boolean; images?: boolean };
  minor: { tutorName?: string; tutorDni?: string; relation?: string; maturityCert?: boolean } | null;
  signature: Signature;
  tutorSignature: Signature | null;
  ip: string;
  userAgent: string;
  version: string;
  health: { answers?: Record<string, boolean>; notes?: string } | null;
}

export function legacyRecord(c: LegacyConsent, studio: Studio, client: Client): SignedRecord {
  const name = `${client.firstName} ${client.lastName}`.trim();
  const answers = c.health?.answers ?? {};
  const notes = c.health?.notes ?? '';
  const check = (clave: string, texto: string, obligatoria: boolean, aceptada: boolean | undefined) => ({ clave, texto, obligatoria, aceptada: aceptada === true });
  return {
    esquema: 1,
    id: c.id,
    idioma: 'es',
    version_textos: c.version,
    estudio: {
      id: studio.id, nombre: studio.name, titular: studio.legalName || studio.name, nif: studio.cif, autorizacion: studio.authorization,
      direccion: studio.address, poblacion: studio.city, telefono: studio.phone, correo: studio.email,
    },
    servicio: {
      clave: c.service, nombre: serviceOf(c.service).label, profesional: c.artist,
      zona: { pregunta: 'Zona', respuesta: c.zone },
      descripcion: { pregunta: 'Descripción', respuesta: c.description },
      datos: [],
    },
    persona: {
      nombre: client.firstName, apellidos: client.lastName, tipo_documento: 'otro', documento: client.dni, nacimiento: client.birthDate,
      edad: c.ageAtSigning, telefono: client.phone, correo: client.email, direccion: client.address,
    },
    representante: c.minor && {
      motivo: 'menor', nombre: c.minor.tutorName ?? '', tipo_documento: 'otro', documento: c.minor.tutorDni ?? '',
      relacion: c.minor.relation ?? '', escrito_madurez: c.minor.maturityCert === true,
    },
    salud: [
      ...HEALTH_QUESTIONS.map((q) => ({ clave: q.key, pregunta: q.label, respuesta: answers[q.key] === true, detalle: '' })),
      // Entonces había una sola explicación para todas las preguntas.
      ...(notes ? [{ clave: 'observaciones', pregunta: 'Observaciones de salud', respuesta: true, detalle: notes }] : []),
    ],
    informacion: infoDocument(studio, c.service).map((s, i) => ({ clave: `apartado_${i + 1}`, titulo: s.title, texto: s.text })),
    declaraciones: [
      ...declarations(studio, c.service).map((texto, i) => check(`declaracion_${i + 1}`, texto, true, c.checks.read)),
      check('datos_salud', 'Acepto el tratamiento de mis datos, incluidos los de salud, según el apartado de protección de datos.', true, c.checks.privacy),
      check('promociones', 'Quiero recibir promociones y un regalo por mi cumpleaños por correo electrónico.', false, c.checks.marketing),
      check('imagenes', 'Autorizo publicar fotos del trabajo en las redes del estudio, sin que se me vea la cara.', false, c.checks.images),
    ],
    firmas: [
      { firmante: 'persona', nombre: name || reference(c.id), documento: client.dni, trazo: c.signature },
      ...(c.minor && c.tutorSignature ? [{ firmante: 'representante' as const, nombre: c.minor.tutorName ?? '', documento: c.minor.tutorDni ?? '', trazo: c.tutorSignature }] : []),
    ],
    evidencias: { firmado: c.signedAt, hora_local: fmtInstant(c.signedAt), zona_horaria: APP_TZ, ip: c.ip, dispositivo: c.userAgent, lugar: 'movil' },
  };
}

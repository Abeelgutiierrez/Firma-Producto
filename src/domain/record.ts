// Copia íntegra de lo firmado (AF-35): qué se preguntó, qué se contestó, qué se leyó y con qué trazo se firmó.
// Se guarda una sola vez, cifrada, como texto JSON con las claves ordenadas. Su SHA-256 es la huella que figura en
// el PDF: cualquiera puede comprobarla con «sha256sum datos-firmados.json». Las claves van en castellano porque este
// fichero se entrega tal cual a un auditor o a un perito.
import type { Lang } from '../profile/types.js';
import type { DocumentType, Signature, Studio } from './types.js';
import { canonicalJson, sha256 } from './util.js';
import type { TextSection } from './texts.js';

export interface SignedRecord {
  esquema: 1 | 2;
  id: string;
  idioma: Lang;
  version_textos: string;
  estudio: {
    id: string; nombre: string; titular: string; nif: string; autorizacion: string;
    direccion: string; poblacion: string; telefono: string; correo: string;
  };
  servicio: {
    clave: string; nombre: string; profesional: string;
    zona: { pregunta: string; respuesta: string };
    descripcion: { pregunta: string; respuesta: string };
    datos: Array<{ clave: string; pregunta: string; respuesta: string }>;
  };
  persona: {
    nombre: string; apellidos: string; tipo_documento: DocumentType; documento: string; nacimiento: string; edad: number;
    telefono: string; correo: string; direccion: string;
  };
  representante: {
    motivo: 'menor' | 'apoyo'; nombre: string; tipo_documento: DocumentType; documento: string; relacion: string;
    /** Menores de 16 años: declara que aporta el escrito de madurez. */
    escrito_madurez: boolean;
  } | null;
  salud: Array<{ clave: string; pregunta: string; respuesta: boolean; detalle: string }>;
  informacion: TextSection[];
  declaraciones: Array<{ clave: string; texto: string; obligatoria: boolean; aceptada: boolean }>;
  firmas: Array<{ firmante: 'persona' | 'representante'; nombre: string; documento: string; trazo: Signature }>;
  evidencias: {
    firmado: string; hora_local: string; zona_horaria: string; ip: string; dispositivo: string;
    /** Dónde se firmó: en el móvil de la persona o en la tableta del estudio. */
    lugar: 'movil' | 'mostrador';
  };
}

/** Datos del estudio, tal como salen en los documentos. */
export const studioRecord = (s: Studio): SignedRecord['estudio'] => ({
  id: s.id, nombre: s.name, titular: s.legalName || s.name, nif: s.cif, autorizacion: s.authorization,
  direccion: s.address, poblacion: s.city, telefono: s.phone, correo: s.email,
});

/** Líneas del membrete: titular, dirección, contacto y autorización. */
export const letterhead = (studio: SignedRecord['estudio'], authorizationLabel: string): string[] => [
  studio.nif ? `${studio.titular}, ${studio.nif}` : studio.titular,
  [studio.direccion, studio.poblacion].filter(Boolean).join(', '),
  [studio.telefono, studio.correo].filter(Boolean).join(', '),
  studio.autorizacion ? `${authorizationLabel}: ${studio.autorizacion}` : '',
];

export const recordText = (record: SignedRecord): string => canonicalJson(record);
export const hashOf = (text: string): string => sha256(text);

export const personName = (r: SignedRecord): string => `${r.persona.nombre} ${r.persona.apellidos}`.trim();
export const accepted = (r: SignedRecord, clave: string): boolean => r.declaraciones.some((d) => d.clave === clave && d.aceptada);
export const healthYes = (r: SignedRecord): SignedRecord['salud'] => r.salud.filter((h) => h.respuesta);
/** Referencia corta para enseñar: «CS-1A2B3C4D5E6F». */
export const reference = (id: string): string => id.toUpperCase().replace('_', '-');

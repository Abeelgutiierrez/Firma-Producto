// Perfil de negocio (AF-37): todo lo que cambia de un cliente a otro, en una sola carpeta (negocio/).
// El código de la plantilla no sabe nada de un negocio concreto: lee estos tipos.

export const LANGS = ['es', 'ca'] as const;
export type Lang = (typeof LANGS)[number];

/** Texto en los idiomas del perfil. El castellano siempre; los demás, si el perfil los activa (se comprueba al arrancar). */
export type Text = { es: string } & Partial<Record<Lang, string>>;

export const tr = (text: Text, lang: Lang): string => text[lang] ?? text.es;

/** En catalán, «de» se apostrofa ante vocal o hache: «de Rosa», «d’Anna». */
export const deCa = (name: string): string => (/^h?[aeiouàèéíïòóúü]/i.test(name) ? `d’${name}` : `de ${name}`);

/** Sustituye {estudio}, {servicio}… en un texto. Lo que no esté en `vars` se deja como está. */
export function fill(text: string, vars: Record<string, string>, lang: Lang = 'es'): string {
  const t = lang === 'ca' ? text.replace(/\bde \{(\w+)\}/g, (m, k: string) => (vars[k] ? deCa(vars[k]) : m)) : text;
  return t.replace(/\{(\w+)\}/g, (m, k: string) => vars[k] ?? m);
}

/** Apartado del documento informativo. En `body`, los párrafos se separan con una línea en blanco y las listas empiezan por «- ». */
export interface InfoSection {
  key: string;
  title: Text;
  body: Text;
}

export interface Choice {
  value: string;
  label: Text;
}

/** Campo propio de un servicio, en el formulario del cliente o en el registro del trabajo. */
export interface Field {
  key: string;
  label: Text;
  help?: Text;
  type: 'texto' | 'parrafo' | 'opciones';
  options?: Choice[];
  required?: boolean;
}

/**
 * Pregunta del cuestionario de salud. `level` dice qué se pide al equipo si la respuesta es «Sí»:
 * «revisar» → alguien del estudio la valora y anota la decisión; «informe» → además, informe o autorización médica.
 * El programa nunca decide por el profesional: solo exige que la decisión quede escrita.
 */
export interface HealthQuestion {
  key: string;
  label: Text;
  level: 'revisar' | 'informe';
  /** Aviso para el equipo cuando la respuesta es «Sí» (solo castellano, como el panel). */
  staffNote?: string;
}

/** Tabla de productos que el estudio anota al terminar (tintas, joyas…). */
export interface ProductsDefinition {
  title: Text;
  /** Columnas que se piden, con su nombre. */
  columns: Partial<Record<ProductColumn, Text>>;
  /** Hay que anotar al menos uno (Decret 90/2008, art. 10.3). */
  required: boolean;
}
export const PRODUCT_COLUMNS = ['brand', 'name', 'lot', 'expiry', 'registration'] as const;
export type ProductColumn = (typeof PRODUCT_COLUMNS)[number];

/** Comprobación que el equipo confirma antes de empezar, además de la identidad y la salud. */
export interface StaffCheck {
  key: string;
  label: string;
}

export interface ServiceDefinition {
  /** Identificador estable (minúsculas, números, guiones). No se cambia una vez usado. */
  key: string;
  label: Text;
  /** Una frase para elegir el servicio. */
  summary: Text;
  /** Edad mínima para este servicio. Por debajo no se puede firmar, ni con representante. */
  minAge: number;
  health: HealthQuestion[];
  zone: { label: Text; hint: Text };
  description: { label: Text; hint: Text; required: boolean };
  fields: Field[];
  information: InfoSection[];
  staffChecks: StaffCheck[];
  work: {
    products: ProductsDefinition | null;
    fields: Field[];
  };
}

/** Textos comunes que se aceptan al firmar, iguales para todos los servicios. Admiten {estudio} y {servicio}. */
export interface ConsentTexts {
  /** Declaraciones que se aceptan juntas con la casilla `read`. */
  declarations: Text[];
  read: Text;
  /** Consentimiento explícito para los datos de salud (RGPD, art. 9.2.a). Obligatorio. */
  privacy: Text;
  marketing: Text;
  images: Text;
  /** Apartados que se añaden al final del documento informativo de cualquier servicio. */
  sections: InfoSection[];
  /** Apartado que solo ve quien tiene menos de 18 años. */
  minors: InfoSection;
}

export interface FontFile {
  /** Fichero .woff2 dentro de negocio/marca/, o uno de la plantilla («/static/fuentes/…»). */
  src: string;
  /** Peso o rango («400» o «200 800»). */
  weight: string;
  style?: 'normal' | 'italic';
  /** Caracteres que cubre el fichero, si la fuente viene partida. */
  unicodeRange?: string;
}

export interface FontFamily {
  name: string;
  files: FontFile[];
  /** Familias del sistema mientras carga o si falta. */
  fallback: string;
}

/** Colores de la cabecera y de la portada cuando no van sobre el papel: una pared pintada, un color de marca… */
export interface HeaderTheme {
  paper: string;
  ink: string;
  soft: string;
  /** La línea. */
  accent: string;
  /** Color del halo, si la línea brilla como una tira de luz. */
  glow?: string;
}

export interface Theme {
  colors: {
    /** Fondo de la página. */
    paper: string;
    /** Fondo de campos y bloques. */
    surface: string;
    /** Texto. */
    ink: string;
    /** Texto secundario. */
    soft: string;
    /** Bordes y separadores. */
    line: string;
    /** Color de marca: la línea de progreso, los enlaces y el foco. */
    accent: string;
    /** Botón principal. Por defecto, la tinta. */
    button?: string;
  };
  header?: HeaderTheme;
  /** `display` es la de los titulares grandes y el nombre; los títulos pequeños van en la del texto, que se lee mejor. */
  fonts: { text: FontFamily; display: FontFamily };
  /** Peso y espaciado de los titulares. */
  displayWeight: number;
  displayTracking: string;
  /** Grosor añadido a los titulares («0.45px»), si la letra tiene trazos tan finos que en pantalla se pierden. */
  displayStroke?: string;
  /** Redondeo de campos y botones. */
  corner: string;
  /** Trazo de la línea de progreso: recta o en onda. */
  stroke: 'recta' | 'onda';
}

export interface Brand {
  /** Nombre que ve el público en la portada, el título y los correos del sistema. */
  name: string;
  /** Logo para la web (.svg o .png) dentro de negocio/marca/. null: el nombre escrito. */
  logo: string | null;
  /** El logo para la cabecera (.svg o .png), si `theme.header` tiene un fondo en el que el otro no se lee. */
  logoHeader?: string;
  /** Logo en PNG o JPG para los correos y el PDF, que no admiten SVG. */
  logoImage: string | null;
  /** Un salto de línea en `title` («\n») parte el titular justo ahí. */
  welcome: { title: Text; text: Text; image?: { src: string; alt: Text } };
  theme: Theme;
}

export interface Options {
  /** Pedir la dirección postal en el formulario. Desactivado: se pide lo mínimo. */
  askAddress: boolean;
  /** Ofrecer la casilla de promociones y las felicitaciones de cumpleaños. */
  marketing: boolean;
  /** Ofrecer la casilla de permiso para publicar fotos. */
  images: boolean;
  /** Admitir a personas adultas que necesitan representante o apoyos (Decret 90/2008, art. 6.3). */
  supportedAdults: boolean;
  /** Días que vale el enlace a la copia que recibe el cliente. */
  copyLinkDays: number;
  /** Segundos sin tocar la tableta del mostrador antes de borrar lo escrito. */
  kioskIdleSeconds: number;
}

export interface BusinessProfile {
  /** Nombre corto del perfil, para los registros («plantilla», «rosse»). */
  id: string;
  brand: Brand;
  /** Idiomas del formulario, del PDF y de los correos al cliente. El primero es el que sale por defecto. */
  languages: Lang[];
  services: ServiceDefinition[];
  consent: ConsentTexts;
  options: Options;
  /**
   * Visto bueno del asesor a los textos (AF-23): la versión que revisó, que dice `npm run negocio`, y la fecha (2027-01-31).
   * null: todavía son un borrador. Si después cambia una palabra, la app vuelve a avisar.
   */
  textsReview: { version: string; date: string } | null;
  /**
   * Instalación de un solo estudio: su dirección (/s/<slug>) es la portada. null: varios estudios.
   * Los datos fiscales, el equipo y el número de autorización se guardan en la base (Ajustes), no aquí.
   */
  singleStudio: string | null;
}

// Registro del servidor (AF-31): una línea JSON por evento, con contexto técnico y sin datos personales ni de salud.
// Solo se registran identificadores internos (st_, cl_, cs_, em_…), rutas sin tokens y errores depurados.

export type LogLevel = 'info' | 'warn' | 'error';

export interface LogEntry {
  level: LogLevel;
  /** Nombre corto del suceso, p. ej. «consentimiento_firmado», «error_peticion». */
  event: string;
  [key: string]: unknown;
}

export type Logger = (entry: LogEntry) => void;

/** Escribe JSON en la salida estándar (info) o de errores (warn y error); Easypanel guarda ambas. */
export function jsonLogger(out: (line: string) => void = (l) => process.stdout.write(l + '\n'), err: (line: string) => void = (l) => process.stderr.write(l + '\n')): Logger {
  return (entry) => {
    const line = JSON.stringify({ ts: new Date().toISOString(), ...entry });
    (entry.level === 'info' ? out : err)(line);
  };
}

const EMAIL_RE = /[^\s@"'<>()]+@[^\s@"'<>()]+\.[A-Za-z]{2,}/g;
const DNI_RE = /\b[XYZ]?\d{7,8}[A-Z]\b/gi;
const PHONE_RE = /(?<![\w-])(?:\+34\s?)?[6789]\d{2}\s?\d{3}\s?\d{3}(?![\w-])/g;
const LONG_TOKEN_RE = /[A-Za-z0-9_-]{32,}/g;

/** Quita de un texto lo que pueda ser un dato personal o un secreto: correos, documentos, teléfonos y tokens. */
export function scrub(text: string): string {
  return text.replace(EMAIL_RE, '[correo]').replace(DNI_RE, '[documento]').replace(PHONE_RE, '[teléfono]').replace(LONG_TOKEN_RE, '[token]');
}

/** Ruta sin tokens ni consultas: /copia/<token> → /copia/:token. */
export function safePath(pathname: string): string {
  return pathname
    .split('?')[0]!
    .split('/')
    .map((seg) => (seg.length >= 20 || /\./.test(seg) && seg.length > 12 ? ':token' : scrub(seg)))
    .join('/');
}

/** Error listo para el registro: tipo, mensaje depurado y las primeras líneas de la pila. */
export function errorInfo(err: unknown): { error: string; message: string; stack?: string } {
  if (err instanceof Error) {
    const stack = err.stack?.split('\n').slice(1, 6).map((l) => l.trim()).join(' | ');
    return { error: err.name, message: scrub(err.message).slice(0, 300), ...(stack ? { stack: scrub(stack) } : {}) };
  }
  return { error: 'Error', message: scrub(String(err)).slice(0, 300) };
}

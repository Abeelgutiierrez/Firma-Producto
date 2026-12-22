# Arquitectura de ANAX Firma

Este documento explica cómo está organizado el código y por qué. El estado de cada requisito vive en
Confluence (espacio AF); aquí está el cómo.

## Origen

El código sale del mockup `consentimientos-digitales` (demo fase 1, Node sin dependencias). En AF-33 se
ha portado a TypeScript estricto manteniendo el mismo comportamiento: formulario de 5 pasos, menores
y certificado de madurez, firma con el dedo, PDF con evidencias y huella SHA-256, anexo de tintas,
panel del estudio, verificación de integridad, QR, cumpleaños y ajustes de marca.

## Mapa del código

```
src/
  server.ts            arranque: configuración, almacenamiento, servidor HTTP y tarea de cumpleaños
  app.ts               rutas HTTP (público, API del formulario, panel con sesión)
  config.ts            variables de entorno (.env) y dirección pública del QR
  http/http.ts         respuestas, ficheros estáticos, cookies y lectura de formularios
  http/sessions.ts     sesiones del panel en Postgres (AF-18)
  http/rate-limit.ts   límite de intentos en Postgres (AF-20)
  http/csrf.ts         token CSRF y comprobación de origen (AF-20)
  domain/types.ts      tipos: Studio, Client, Consent, Mail…
  domain/content.ts    textos legales, cuestionario de salud y servicios (CONSENT_VERSION)
  domain/consents.ts   validación, registro del consentimiento, huella y anexo
  domain/signature.ts  firma vectorial: validación, normalización, SVG y trazado para el PDF
  domain/email.ts      felicitación de cumpleaños
  domain/mailer.ts     envío único de correos: Brevo o simulado, y registro de cada envío (AF-12)
  domain/qr.ts         QR en SVG
  domain/users.ts      cuentas, contraseñas y permisos de dueño y empleado (AF-17)
  domain/util.ts       escape HTML, ids, SHA-256, JSON canónico, contraseñas, fechas
  pdf/pdf.ts           PDF con pdf-lib
  storage/store.ts     interfaces Store y PdfStorage
  storage/pg-store.ts  implementación sobre Postgres (AF-8)
  storage/pdf-storage.ts PDFs cifrados en Postgres (AF-10)
  db/db.ts             conexión (Postgres real o PGlite) y migraciones
  db/open.ts           elige la base según DATABASE_URL
  crypto/keys.ts       AES-256-GCM y claves de DATA_KEYS (docs/claves.md)
migrations/            SQL versionado del esquema (docs/esquema.md)
  views/*.ts           HTML renderizado en el servidor
public/                CSS y JavaScript del navegador (formulario y firma), sin compilar
scripts/seed.ts        ÚNICO sitio con datos fijos de demo (todos ficticios)
test/unit, test/e2e    pruebas con node:test
```

## Decisiones

### Almacenamiento detrás de una interfaz

Las rutas y la lógica solo usan `Store` y `PdfStorage` (`src/storage/store.ts`). Hoy la implementación
es `PgStore` (Postgres, AF-8; esquema en `docs/esquema.md`) y `PgPdfStorage` (PDFs cifrados con AES-256-GCM en la tabla `consent_pdfs`, AF-10: nada en el disco del contenedor).
Sin `DATABASE_URL` se usa PGlite, el mismo Postgres compilado a WebAssembly, guardado en `DATA_DIR/pglite`:
sirve para desarrollar y para la demo sin instalar nada. En producción `DATABASE_URL` es obligatoria.


- Todas las consultas de datos de un estudio llevan su `studioId`, para que el aislamiento entre
  estudios (AF-6) se pueda reforzar en la base de datos.
- `Store` devuelve copias: un cambio no se guarda hasta llamar a `save*()`, igual que con una base de
  datos real. Así los errores de "olvidé guardar" salen en las pruebas.

### La huella de lo firmado no se recalcula nunca

`evidence.signHash` es el SHA-256 del JSON canónico (claves ordenadas) de todo lo que la persona ha
visto y firmado: datos, salud, autorizaciones, menor, documento informativo, declaraciones, firmas,
fecha y versión del texto (`signedPayload` en `domain/consents.ts`). Los cambios posteriores van al
**anexo** (`annex`), que regenera el PDF con un `pdfVersion` y un `pdfHash` nuevos, pero no toca la
huella. Si cambia un texto que se firma, hay que subir `CONSENT_VERSION`.

### PDF reproducible

El PDF fija sus fechas internas a las del consentimiento, así que el mismo consentimiento genera
siempre los mismos bytes. La verificación de integridad compara el SHA-256 del PDF guardado con
`pdfHash`.

### Datos de demo solo en el script

La app no contiene datos fijos. Si `DEMO_DATA=true` y no hay datos, al arrancar se ejecuta
`scripts/seed.ts`. En producción `DEMO_DATA` es `false` y la página de inicio no lista los estudios.

### Contraseñas: cambio y recuperación (AF-19)

- **Mi cuenta** (`/panel/cuenta`, para dueños y empleados): cambiar la contraseña exige la actual. Los fallos
  de la actual cuentan para el bloqueo de la cuenta (5 en 15 minutos). Al cambiarla se cierran todas sus
  sesiones y se abre una nueva en ese dispositivo.
- **¿Has olvidado la contraseña?** (`/panel/recuperar`): si el correo es de una cuenta activa, se envía un
  enlace `/panel/restablecer/<token>`.
  - El token tiene 256 bits y en `password_resets` solo se guarda su SHA-256.
  - El enlace caduca en una hora y vale una sola vez: usarlo gasta todos los pendientes de esa persona.
- **No revela qué cuentas hay.** La respuesta es siempre la misma, y el envío va en segundo plano para que
  tampoco lo delate el tiempo de respuesta. Un enlace usado, caducado o inventado da la misma página.
- **Límites:**
  - 10 solicitudes por hora desde una IP (después, 429);
  - 3 correos por hora a una misma dirección. Las solicitudes de más se ignoran en silencio, sin delatar
    nada.
- Al restablecer, se cierran todas las sesiones de esa persona y se levanta su bloqueo de acceso.
- **Registro de accesos:** `cambiar_contrasena` y `restablecer_contrasena`.
- **Bandeja del panel:** el correo de recuperación se guarda sin el enlace.

### Cuentas y permisos (AF-17)

Cada persona entra con su correo (único en todo el sistema) y su contraseña (scrypt con sal, mínimo 10
caracteres). El error de acceso es siempre el mismo y tarda lo mismo exista o no el correo. Dos roles:

| Sección | Dueño | Empleado |
| --- | --- | --- |
| Resumen, consentimientos, anexo de tintas, PDF, clientes, QR | Sí | Sí |
| Cumpleaños, correos enviados, enviar felicitación | Sí | No |
| Ajustes del estudio, usuarios (altas y bajas de empleados) | Sí | No |

Los permisos se comprueban en el servidor por ruta (`permissionFor` en `app.ts`) y el menú solo muestra lo
permitido. Dar de baja a un empleado le cierra el acceso al momento, aunque tenga una sesión abierta.

### Cabeceras de seguridad (AF-21)

Todas las páginas HTML llevan esta `Content-Security-Policy` (en `src/http/http.ts`):

```
default-src 'self'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline';
img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none';
form-action 'self'; frame-ancestors 'self'
```

- **Scripts:** solo archivos de `public/` (`form.js`, `signature-pad.js`, `panel.js`), sin `unsafe-inline`.
  Nada de `<script>` en línea ni `onclick`. La configuración del formulario va en un bloque
  `<script type="application/json">`, que el navegador no ejecuta.
- **Estilos:** hojas solo de esta web. Excepción acotada: atributos `style=""` (`style-src-attr`), usados para
  maquetación puntual y para el color del estudio. No permiten ejecutar código.
- **Imágenes `data:`:** los logos que sube el estudio.
- El PDF y los estáticos no llevan CSP (el visor de PDF del navegador no la necesita).
- Se mantienen `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin` y `X-Frame-Options: SAMEORIGIN`.
- **HSTS:** `Strict-Transport-Security: max-age=15552000` (180 días), solo con `NODE_ENV=production`.

### Registro de accesos (AF-22)

Cada acceso a datos personales deja una fila en `access_log`: estudio, persona (o nadie, si es el cliente con su
enlace o un proceso automático), acción, id afectado, IP y fecha. Nunca datos de salud ni contenido.

| Acción | Cuándo |
| --- | --- |
| `ver_consentimiento`, `verificar_integridad` | Abrir el detalle, con o sin verificación |
| `ver_pdf`, `descargar_pdf` | Ver o descargar el PDF desde el panel |
| `editar_anexo` | Guardar el anexo de tintas |
| `ver_cliente` | Abrir la ficha de un cliente |
| `enviar_correo`, `ver_correo` | Enviar una felicitación (también la automática) y abrir un correo enviado |
| `descarga_cliente` | El cliente descarga su copia con el enlace |

Solo se añaden filas: un disparador (migración 005) rechaza cualquier `UPDATE` o `DELETE`. La única excepción es la
purga por plazo de conservación (AF-25), que debe activar `firma.purga_registro` dentro de su transacción. Por eso
borrar un estudio con `DELETE` también exige esa marca. El dueño ve el historial de cada consentimiento en su detalle;
el empleado no.

### Límite de intentos y CSRF (AF-20)

Límites (tabla `rate_limits`, ventana fija; valen con varias instancias):

| Qué | Límite | Al pasarlo |
| --- | --- | --- |
| Accesos desde una IP | 20 cada 15 min | 429 con `Retry-After` |
| Fallos de contraseña de un correo | 5 cada 15 min | la cuenta queda bloqueada hasta que pase la ventana, aunque se acierte; un acceso correcto pone el contador a cero |
| Consentimientos enviados desde una IP | 60 por hora | 429 (la tablet del estudio comparte IP: margen amplio) |

Las claves de correo se guardan con hash. Detrás del proxy de Easypanel (`TRUST_PROXY`, activo por defecto en
producción) la IP es la última entrada de `X-Forwarded-For`, la que pone el proxy; las anteriores las podría
inventar el cliente.

CSRF: todos los POST del panel (también cerrar sesión) llevan un campo `_csrf` derivado de la sesión, que se añade
solo a cada formulario de la página. Además, cualquier POST cuyo `Origin` no sea esta web, o con
`Sec-Fetch-Site: cross-site`, se rechaza con 403 (también el acceso y el formulario público).

### Sesiones (AF-18)

Las sesiones viven en la tabla `sessions`, así que sobreviven a reinicios y despliegues y funcionan con varias
instancias. La cookie `sid` lleva `HttpOnly`, `SameSite=Lax` y, en producción (`NODE_ENV=production`), `Secure`.
Duran 12 horas desde el acceso; cada acceso crea un identificador nuevo. Cerrar sesión borra la fila; dar de baja
a un empleado borra todas las suyas. Las caducadas se borran al arrancar y cada hora.

### Datos personales fuera de los registros

El registro del servidor solo escribe identificadores (por ejemplo, el id del consentimiento), nunca
nombres, documentos ni datos de salud. El mockup escribía el nombre del cliente; se ha quitado.

## Diferencias con el mockup

| Cambio | Motivo |
| --- | --- |
| TypeScript estricto y módulos ES | Decisión de stack (22-12-2026). |
| `pdf-lib` y `qrcode-generator` desde npm en vez de copiados en `lib/vendor` | El mockup no tenía acceso a npm; son las mismas librerías. |
| Almacenamiento detrás de `Store` / `PdfStorage` | Criterio de AF-33, prepara AF-8 y AF-10. |
| Datos de demo solo con `DEMO_DATA=true` | Criterio de AF-33. |
| Registro sin nombres de clientes | Regla del proyecto: datos personales fuera de los logs. |
| Identificador de sesión de 256 bits; en la base solo su SHA-256 | Más difícil de adivinar; un volcado de la tabla no sirve para entrar. |
| PDF con fechas internas fijas | Verificación reproducible. |
| Errores 500 sin detalles al navegador | El detalle solo va al registro. |

## Pendiente (otras tareas)

Postgres en el servidor (AF-7), envío de la copia al cliente
(AF-16), cumpleaños fiable con varias instancias (AF-15).

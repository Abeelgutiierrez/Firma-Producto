# Correos (AF-12)

Todos los correos de la app pasan por una sola función, `deliver()`, en `src/domain/mailer.ts`:
felicitación de cumpleaños, copia al cliente (AF-16), recuperación de contraseña (AF-19)
y la invitación de usuarios.

## Proveedor

**Brevo** (empresa de la UE, plan gratuito de 300 correos al día), llamado directamente por su API transaccional
(`POST https://api.brevo.com/v3/smtp/email`). No hace falta ningún MCP ni librería.

| Variable | Qué es |
| --- | --- |
| `BREVO_API_KEY` | Clave de la API (Brevo → SMTP y API → Claves de API). **Secreto de Easypanel**, nunca en el repositorio. |
| `MAIL_FROM` | Remitente, en el dominio propio verificado en Brevo (AF-13), p. ej. `avisos@<dominio>`. |
| `MAIL_FROM_NAME` | Nombre del remitente. Por defecto, `ANAX Firma`. |

Sin `BREVO_API_KEY` o sin `MAIL_FROM` la app queda en **modo simulado**: los correos no salen y se ven en
«Correos enviados» del panel. Así funcionan el desarrollo, el CI y la demo. En producción, si falta alguna, la app
arranca igual pero avisa en el registro de que ningún correo saldrá.

Las respuestas de los clientes van al estudio: el correo lleva `replyTo` con el correo del estudio.

## Qué queda registrado

Cada envío se guarda en `mails` con su estado (`enviado`, `simulado` o `error`) y, si falla, el motivo que da Brevo
(nunca la clave). También deja una entrada `enviar_correo` en el registro de accesos (AF-22). Los correos no llevan
datos de salud. Para enlaces de un solo uso (recuperación, invitación) se guarda un HTML sin el enlace
(`storedHtml`).

Un fallo del proveedor nunca lanza un error: `deliver()` devuelve el correo con estado `error` y quien lo llama
(por ejemplo, la firma de un consentimiento en AF-16) sigue adelante.

## Copia del consentimiento al cliente (AF-16)

Al firmar, si el cliente dio correo, recibe un **enlace personal** a su copia; el PDF nunca va adjunto.

- El enlace es `PUBLIC_URL/copia/<token>`: 32 bytes aleatorios en base64url. La URL no lleva el id del
  consentimiento ni datos personales. En la base (`copy_links`) solo se guarda el SHA-256 del token.
- **Caduca a los 30 días** (`COPY_LINK_DAYS`). Un enlace caducado muestra cómo pedir la copia al estudio
  (su teléfono y correo). Un token inventado da 404.
- El envío **no hace esperar** al cliente: va en segundo plano tras guardar la firma. Si falla, la firma ya
  está guardada y el error queda en «Copia al cliente» del detalle del consentimiento.
- **Reenviar** desde el detalle (dueño y empleados): crea un enlace nuevo y hace caducar los anteriores
  (por si el primer correo se envió a una dirección equivocada).
- El correo lleva la marca del estudio y ningún dato de salud. En la bandeja se guarda **sin el enlace**.
- La descarga queda en el registro de accesos como `descarga_cliente`.
- La página de gracias del mostrador sigue igual: su propio enlace, también de 30 días.

`PUBLIC_URL` debe ser la dirección pública con HTTPS (AF-29); sin ella, los enlaces usarían la IP local.

## Felicitación de cumpleaños automática (AF-15)

La revisión corre al arrancar y cada 15 minutos en cada instancia. Es segura aunque haya varias o se reinicien:

- **Una felicitación por cliente y año.** Antes de enviar, la instancia reserva la fila `(cliente, año)` de
  `birthday_sends` en una sola sentencia; la clave primaria hace que solo una lo consiga.
- **Reintentos:** si el proveedor falla, se reintenta a los 30 y a los 60 minutos (3 intentos en total). Cada
  intento queda en «Correos enviados» con su estado, y el último motivo en `birthday_sends.last_error`. Una
  reserva que se queda a medias (instancia caída) se retoma pasados 30 minutos.
- **Estado de cada ejecución** en `job_runs`: cuándo, cuántas enviadas, cuántos errores, o el fallo si se cae.
  El panel de Cumpleaños muestra la hora de la última revisión. La alerta si falla es AF-31.
- **Hora de España** (`Europe/Madrid`) para decidir quién cumple hoy y de qué año es la felicitación, esté donde
  esté el servidor. El panel cuenta los días hasta el cumpleaños con la misma fecha.
- Solo estudios con la felicitación activada y clientes con permiso de promociones y correo. Quien cumple el
  29 de febrero, en años no bisiestos la recibe el 1 de marzo.
- «Simular cumpleaños» (envío manual) no pasa por la reserva: no cuenta ni impide la automática.

## Baja de las promociones (AF-14)

Cada correo comercial (hoy, la felicitación de cumpleaños) lleva en el pie un **enlace de baja** y las cabeceras
`List-Unsubscribe` y `List-Unsubscribe-Post: List-Unsubscribe=One-Click` (RFC 8058), para que Gmail, Outlook o
Apple Mail muestren su botón «Cancelar suscripción». Los correos del servicio (copia, recuperación) no las llevan.

- El enlace es `PUBLIC_URL/baja/<clave>.<estudio>.<cliente>.<firma>`: los identificadores internos, que son
  aleatorios, y una firma HMAC-SHA256 con una clave derivada (HKDF) de la vigente en `DATA_KEYS`. **No lleva
  nombre, correo ni DNI** y no se guarda nada en la base. Tras rotar las claves, los enlaces viejos siguen valiendo
  mientras la clave antigua siga en `DATA_KEYS`.
- **Abrir el enlace no da de baja**: muestra una página con la marca del estudio y el botón «Darme de baja».
  Así un antivirus de correo que abre los enlaces solo no da de baja a nadie. El botón del programa de correo
  hace la baja directamente (POST de un clic, sin CSRF: la firma es el permiso).
- La baja pone `marketing = false` y guarda la fecha y el origen (`enlace`, `cabecera` o `panel`). Queda en el
  registro de accesos como `baja_comercial`. La ficha del cliente muestra «Se dio de baja» con la fecha y el origen.
- Desde la ficha, «Dar de baja de las promociones» registra la baja si el cliente la pide respondiendo BAJA o en
  persona (dueño y empleados).
- Después no sale ningún correo comercial, ni la revisión automática ni «Simular cumpleaños». El cliente puede
  volver a aceptar las promociones en un consentimiento nuevo.

## Cambiar de proveedor

Basta con otra clase que implemente `Mailer` (`send()` devuelve `enviado` o `error`) y cambiar `mailerFor()` y sus
variables. Nada más de la app sabe qué proveedor se usa.

## Puesta en marcha (para la prueba real)

1. Abel crea la cuenta de Brevo y una clave de API, y se la pasa a Alejandro por un canal seguro.
2. Alejandro verifica el dominio en Brevo con los registros SPF, DKIM y DMARC (AF-13).
3. Alejandro añade `BREVO_API_KEY`, `MAIL_FROM` y `MAIL_FROM_NAME` en Easypanel y reinicia la app.
4. Prueba: «Simular cumpleaños» con un cliente de prueba cuyo correo sea propio; en el panel debe quedar `enviado`.

# Correos (AF-12)

Todos los correos de la app pasan por una sola función, `deliver()`, en `src/domain/mailer.ts`:
felicitación de cumpleaños y, cuando lleguen, la copia al cliente (AF-16), la recuperación de contraseña (AF-19)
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

## Cambiar de proveedor

Basta con otra clase que implemente `Mailer` (`send()` devuelve `enviado` o `error`) y cambiar `mailerFor()` y sus
variables. Nada más de la app sabe qué proveedor se usa.

## Puesta en marcha (para la prueba real)

1. Abel crea la cuenta de Brevo y una clave de API, y se la pasa a Alejandro por un canal seguro.
2. Alejandro verifica el dominio en Brevo con los registros SPF, DKIM y DMARC (AF-13).
3. Alejandro añade `BREVO_API_KEY`, `MAIL_FROM` y `MAIL_FROM_NAME` en Easypanel y reinicia la app.
4. Prueba: «Simular cumpleaños» con un cliente de prueba cuyo correo sea propio; en el panel debe quedar `enviado`.

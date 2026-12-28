# Correos (AF-12)

Todos salen por una sola función, `deliver()` (`src/domain/mailer.ts`), en el idioma en que firmó la persona y con la marca del negocio.

| Correo | Cuándo sale | Lleva |
| --- | --- | --- |
| Copia de lo firmado | Al **comprobar** el consentimiento en el panel, no al firmar | Enlace personal al PDF |
| Justificante | Al registrar cada sesión | Enlace al justificante y los cuidados de después |
| Cumpleaños | El día que cumple, si aceptó las promociones | Descuento, código y enlace de baja |
| Recuperar la contraseña | Cuando lo pide alguien del equipo | Enlace de una hora |
| Invitación | Al dar de alta el estudio | Enlace de 7 días |

**Ninguno lleva datos de salud ni documentos adjuntos.** Las respuestas van al correo del estudio.

La copia espera a la comprobación porque hasta entonces nadie ha confirmado que la dirección sea de quien ha firmado. Mientras, quien firma en su móvil puede descargarla en la propia pantalla de «Firmado», durante 60 minutos. En la tableta del
mostrador no se enseña ningún enlace.

## Proveedor

**Brevo**, empresa francesa, por su API transaccional. El plan gratuito permite 300 correos al día.

| Variable | Qué es |
| --- | --- |
| `BREVO_API_KEY` | Clave de la API (Brevo, «SMTP y API», «Claves de API»). Secreto de Easypanel |
| `MAIL_FROM` | Remitente, en el dominio propio verificado en Brevo (AF-13), por ejemplo `avisos@<dominio>` |
| `MAIL_FROM_NAME` | Nombre del remitente. Pon el del negocio |

Sin la clave o sin remitente la app queda en **modo simulado**: los correos no salen y se ven en «Correos» del panel. Así funcionan el desarrollo, las pruebas y la demo. En producción, el arranque lo advierte.

Cambiar de proveedor es escribir otra clase `Mailer` (`send()` devuelve `enviado` o `error`) y cambiar `mailerFor()`.

## Lo que ve Brevo

Brevo cambia los enlaces por otros suyos para contar los clics y guarda una copia de cada mensaje. Según [su equipo](https://community.brevo.com/t/no-way-to-disable-by-option-tracking-in-transactional-e-mail/201), eso solo se puede quitar en el plan Enterprise y pidiéndolo.
Por eso:

- ningún correo lleva datos de salud ni documentos;
- el enlace no abre nada sin la fecha de nacimiento;
- quien entre en la cuenta de Brevo puede leer los correos, **también los de crear una contraseña**: hay que activar la verificación en dos pasos y dar acceso solo a quien lo necesite.

## Qué queda guardado

Cada envío queda en «Correos» (solo el dueño) con su estado y, si falla, el motivo. También en el registro de accesos. Los enlaces personales **no** se guardan: en su lugar se ve un botón sin dirección.

Si el proveedor falla, nada se para: el correo queda con estado `error`, llega un aviso al equipo y se puede reenviar.

## El enlace a los documentos (AF-16)

- `PUBLIC_URL/copia/<token>`: 32 bytes al azar. No lleva datos ni el identificador del consentimiento, y en la base solo está su SHA-256.
- Antes de enseñar nada pide la **fecha de nacimiento** que se puso al firmar, con cinco intentos al día. Ese navegador no la vuelve a pedir durante una hora, y quien acaba de firmar en su móvil no tiene que ponerla.
- **Caduca** a los 30 días (`options.copyLinkDays` en el perfil). Después explica cómo pedir la copia al estudio.
- Enseña lo firmado, con sello de tiempo si ya lo tiene, y la última versión de cada justificante.
- **«Enviar otra vez»**, en el consentimiento: crea un enlace nuevo y anula los anteriores, por si se mandó a quien no era.
- Cada descarga queda anotada en el historial del consentimiento.
- Si la persona no dio correo, el panel lo dice y se le entregan los documentos en papel.

## Cumpleaños (AF-15)

Se revisa al arrancar y cada 15 minutos. Si el negocio no usa promociones (`options.marketing: false` en el perfil), no existe.

- **Una por persona y año**, aunque haya varias instancias: antes de enviar se reserva en `birthday_sends`.
- Solo a quien marcó la casilla y tiene correo, y solo desde estudios activos con la felicitación encendida.
- Si falla, se repite a los 30 y a los 60 minutos: tres intentos en total.
- Cuenta el día en España. Quien nació un 29 de febrero la recibe el 1 de marzo los años que no son bisiestos.
- El texto se edita en «Cumpleaños», también en catalán. Sin traducción, sale en castellano.

## Baja de las promociones (AF-14)

Todo correo comercial lleva un enlace de baja en el pie y las cabeceras que hacen aparecer el botón «Cancelar suscripción» en Gmail, Outlook o Apple Mail (RFC 8058).

- El enlace va firmado y no lleva nombre, correo ni documento.
- Abrirlo **no da de baja**: enseña una página con el botón. Así un antivirus que abre los enlaces no da de baja a nadie. El botón del programa de correo sí la hace directamente.
- También se puede hacer desde la ficha, si la persona lo pide en persona o respondiendo al correo.
- Queda anotado cuándo y cómo. Solo vuelve a recibirlos si acepta otra vez en un consentimiento nuevo.

## Puesta en marcha

1. Abel crea la cuenta de Brevo y una clave de API, y acepta su contrato de encargado del tratamiento (Brevo es subencargado: [contrato](legal/contrato-encargado.md)).
2. Alejandro verifica el dominio en Brevo con los registros SPF, DKIM y DMARC (AF-13).
3. Se ponen `BREVO_API_KEY`, `MAIL_FROM` y `MAIL_FROM_NAME` en Easypanel y se reinicia.
4. En la cuenta de Brevo: verificación en dos pasos y, en los ajustes de los correos transaccionales, «Tracking», el [seguimiento anónimo](https://help.brevo.com/hc/en-us/articles/11643306229906).
5. Prueba: una firma con un correo propio. En «Correos» tiene que quedar `enviado`, y el mensaje, en la bandeja de entrada y no en *spam*.

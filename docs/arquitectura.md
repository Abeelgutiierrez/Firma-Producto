# Arquitectura de ANAX Firma

Cómo está hecho el programa y por qué. El estado de cada requisito está en Confluence (espacio AF), y cada parte tiene su guía en el [índice](../README.md#documentación).

## En una página

Un servidor Node en TypeScript estricto, sin framework. El HTML se genera en el servidor; en el navegador solo hay JavaScript para el formulario, la firma y algún detalle del panel. Todo se guarda en
Postgres, también los PDF.

```
Móvil o tableta              Panel del estudio                      Fuera
───────────────────          ────────────────────────────           ─────────────────────────────
Lee, contesta y firma   ──►  Comprueba documento y salud      ──►   Correo con la copia
                             Registra cada sesión y sus lotes ──►   Correo con el justificante
                                                              ──►   Sello de tiempo (solo la huella)
```

Tres ideas mandan sobre lo demás:

1. **Lo firmado no cambia nunca.** Lo que pasa después es un hecho nuevo, con quién y cuándo.
2. **Lo que cambia de un negocio a otro está en `negocio/`.** El resto del código no nombra a ninguno.
3. **La salud es lo más delicado.** Va cifrada, no sale en listados, registros, direcciones ni correos.

## Mapa del código

```
src/
  server.ts            arranque, avisos de configuración y tareas periódicas
  app.ts               entrada de todas las peticiones: origen, sesión, permisos, CSRF y errores
  config.ts            variables de entorno
  routes/              tablas de rutas: public.ts, panel.ts (cada una con su permiso), anax.ts (área de ANAX) y kit.ts (lo común)
  views/               HTML: public.ts, panel*.ts, anax.ts y la estructura de página (layout.ts)
  domain/              las reglas del producto, sin HTTP ni SQL
    consents.ts          validar y guardar una firma
    texts.ts             qué se firma y su versión
    record.ts            la copia exacta de lo firmado
    review.ts            comprobación antes de empezar
    work.ts              sesiones, productos y justificante
    changes.ts           revocar, anular, retirar imágenes, reacción adversa y notas
    verify.ts            comprobar que nada ha cambiado
    dossier.ts           expediente en ZIP
    clients.ts           corregir, entregar y borrar los datos de una persona
    blocking.ts          qué está bloqueado
    copy.ts              enlaces y correos con los documentos
    mailer.ts            envío único de correos
    email.ts             felicitación de cumpleaños
    studios.ts           alta, baja, exportación y borrado de estudios
    users.ts             cuentas y permisos
    legacy.ts            consentimientos anteriores a la 1.0 (no se toca)
  catalogue/           servicios, cuestionario, textos y aspecto de partida; avisos legales (legal.ts)
  profile/             qué es un perfil de negocio, su comprobación y el tema
  i18n/                textos de pantalla, correos y PDF, en castellano y catalán
  pdf/                 consentimiento, justificante e impreso en papel
  stamp/               sello de tiempo: petición, verificación, PDF sellado y cola
  storage/             interfaces Store y PdfStorage, su versión en Postgres, cifrado y conservación
  db/  crypto/  http/  conexión y migraciones; claves; respuestas, sesiones, límites y CSRF
  ops/                 registro, avisos, copias de seguridad y almacén externo
negocio/               perfil y marca del negocio (LEEME.md)
migrations/            SQL versionado (esquema.md)
public/                CSS y JavaScript del navegador, sin compilar
scripts/               comandos: anax, estudios, negocio, copia, sello, conservacion, alerta, keys y seed
test/                  unit, db (PGlite o Postgres) y e2e (la app entera, por HTTP)
```

## El perfil del negocio

`negocio/perfil.ts` dice la marca, los idiomas, los servicios con sus preguntas y textos, y las opciones. Se parte del catálogo (`src/catalogue/`) y se cambia lo que haga falta. Guía: [negocio/LEEME.md](../negocio/LEEME.md).

- Entra **por parámetro** (`profile`). Solo el servidor y los comandos leen el perfil activo (`src/profile/active.ts`); las pruebas usan otro distinto, así que no dependen del negocio.
- Se comprueba al arrancar (`src/profile/check.ts`): traducciones, apartados que exige la ley, edades, contraste de los colores y ficheros que faltan. Con un error, la app no arranca y dice cuál.
- El perfil da la marca y el contenido. Los datos legales del estudio (titular, NIF, autorización, equipo, servicios activos) están en la base y se editan en «Ajustes».

## Vida de un consentimiento

| Estado | En el panel | Llega cuando | Desde ahí se puede |
| --- | --- | --- | --- |
| `pendiente` | Por comprobar | La persona firma | Comprobar, aplazar, revocar, anular |
| `aplazado` | Aplazado | «Hoy no se hace» | Lo mismo |
| `listo` | Se puede empezar | Alguien ha visto el documento y ha repasado la salud | Registrar una sesión, aplazar, revocar, anular |
| `en_curso` | Quedan sesiones | Se registra una sesión y faltan más | Registrar otra, corregir, anotar una reacción, revocar |
| `terminado` | Terminado | Se registra la última | Corregir una sesión, anotar una reacción |
| `revocado` | Revocado | La persona se echa atrás | Anotar |
| `anulado` | Anulado | Se firmó por error | Anotar |

Hasta la comprobación, los datos firmados **no pasan a la ficha** ni se activan las promociones, y **no sale ningún correo**: cualquiera puede escribir el documento o la dirección de otra persona.

## Las pruebas de una firma

Cuatro capas. «Comprobar que no se ha cambiado» (`src/domain/verify.ts`) las revisa todas.

| Capa | Qué guarda | Qué demuestra |
| --- | --- | --- |
| Copia exacta (`consent_records`) | JSON canónico con cada texto, pregunta, respuesta, casilla, trazo, fecha, IP, dispositivo y versión. Cifrado | Qué leyó y contestó. Su SHA-256 (`consents.sign_hash`) va impreso en el PDF |
| Documentos (`consent_pdfs`) | El PDF firmado, el sellado y los justificantes, cifrados y con su huella | Que cada fichero es el que se guardó. Si uno se pierde no se vuelve a generar: se recupera de una copia |
| Hechos (`consent_events`) | Firma, comprobación, sesiones, envíos, descargas y cambios, con quién y cuándo | Que no falta ni sobra nada: cada uno lleva un código (HMAC) calculado con el anterior y con una clave que no está en la base |
| Sello de tiempo ([guía](sello-de-tiempo.md)) | La respuesta firmada de una autoridad externa, dentro del PDF | Que existía en ese momento, sin tener que fiarse del estudio ni de ANAX |

- La base **rechaza** cambiar o borrar cualquiera de ellas, también desde fuera de la app ([esquema](esquema.md#protecciones)).
- Quien tuviera a la vez la base y `DATA_KEYS` podría rehacer la cadena de hechos. Por eso existe el sello: ese no lo puede fabricar.
- La **versión de los textos** se calcula con su contenido (`textsVersion`): si cambia una palabra, cambia sola.
- Lo firmado antes de la 1.0 (`schema_version = 1`) no guardaba copia exacta. Se puede consultar, y la comprobación dice «no consta» donde no hay con qué comparar.

## Almacenamiento

Las rutas y las reglas solo hablan con `Store` y `PdfStorage` (`src/storage/store.ts`). La versión actual es Postgres; sin `DATABASE_URL` se usa PGlite, el mismo Postgres en WebAssembly, para desarrollar sin instalar nada.

- Todo lo de un estudio se pide **con su identificador**. Las únicas consultas sin él son las de los enlaces personales, protegidas por su token.
- `Store` devuelve copias: nada se guarda hasta llamar a `save*()` o `addEvent()`.
- Un consentimiento, su copia, su PDF y su primer hecho se guardan a la vez o no se guardan. Un hecho y todo lo que cambia con él, también.
- Si dos personas cambian lo mismo a la vez, la segunda recibe un aviso (`ConflictError`) y no pisa a la primera.
- Los PDF van en la base: hay una sola cosa que copiar y restaurar.

## Cuentas y permisos (AF-17)

Cada persona entra con su correo, único en todo el sistema, y su contraseña (*scrypt* con sal, 10 caracteres como mínimo). El error de acceso es siempre el mismo y tarda lo mismo, exista o no la cuenta.

| | Dueño | Empleado |
| --- | --- | --- |
| Hoy, consentimientos, comprobar, registrar sesiones, documentos | Sí | Sí |
| Clientes: ver, corregir la ficha, dar de baja de las promociones | Sí | Sí |
| Libro de registro (ver e imprimir), código QR e impresos en papel | Sí | Sí |
| Sacar datos: expedientes, el registro en un fichero, todos los datos de una persona | Sí | No |
| Borrar o bloquear los datos de una persona | Sí | No |
| Cumpleaños, correos, ajustes, usuarios, quién ha consultado cada consentimiento | Sí | No |

El permiso está en la tabla de rutas (`PANEL_ROUTES`) y se comprueba en el servidor; el menú solo enseña lo permitido. Dar de baja a alguien le cierra el acceso al momento.

### Área de ANAX (AF-45)

En `/anax`, con cuentas propias (`anax_users`) y cookie propia (`anax_sid`, `SameSite=Strict`, solo para `/anax`). Una sesión de estudio no vale ahí, ni la de ANAX en `/panel`. Da de alta estudios, les da acceso y registra su contrato. No lee clientes ni consentimientos, y todo queda en `anax_log`.

La **contraseña provisional** (12 caracteres al azar, 7 días) se enseña una vez y se guarda solo su *scrypt*. Mientras `password_until` tenga fecha, lo único que se puede hacer al entrar es cambiarla.

### Contraseñas (AF-19)

- **Mi cuenta:** cambiarla exige la actual y cierra todas las demás sesiones.
- **He olvidado la contraseña:** si el correo es de una cuenta activa, sale un enlace que vale una hora y una sola vez. En la base solo queda el SHA-256 de su token. La respuesta es siempre la misma, para no
  revelar qué cuentas hay.
- Al restablecerla se cierran todas sus sesiones y se levanta el bloqueo por intentos.

### Sesiones (AF-18)

En la tabla `sessions`, así que sobreviven a reinicios y despliegues. La cookie `sid` lleva `HttpOnly`, `SameSite=Lax` y, en producción, `Secure`. Duran 12 horas. En la base solo está el SHA-256 del identificador.

### Enlaces a los documentos (AF-16)

Quien firma no tiene cuenta. Abre sus documentos con dos cosas: el enlace que le llega (un token de 32 bytes que caduca) y la **fecha de nacimiento** que puso al firmar. El enlace solo no basta, porque pasa por el proveedor de correo y puede
acabar en un buzón equivocado.

Al acertar, el navegador recibe la cookie `documentos`: va firmada, vale una hora, solo para ese enlace, y no se guarda en la base. Quien acaba de firmar en su móvil ya la tiene. En la tableta del mostrador no se crea.

## Defensas de la web

### Límites (AF-20)

En la tabla `rate_limits`, con ventana fija; valen con varias instancias.

| Qué | Límite | Al pasarlo |
| --- | --- | --- |
| Accesos desde una IP | 20 cada 15 min | 429 con `Retry-After` |
| Fallos de contraseña de una cuenta | 5 cada 15 min | Bloqueada hasta que pase la ventana, aunque se acierte |
| Consentimientos desde una IP | 60 por hora (la tableta del estudio comparte IP) | 429 |
| Pedir recuperar la contraseña, desde una IP | 10 por hora | 429 |
| Correos de recuperación a una dirección | 3 por hora | Se ignora, sin decirlo |
| Fechas de nacimiento probadas en un enlace a los documentos | 5 al día | 429 hasta el día siguiente, aunque se acierte. El estudio puede enviar otro enlace |

Detrás del proxy de Easypanel (`TRUST_PROXY`, activo en producción), la IP es la **última** de `X-Forwarded-For`, la que pone el proxy. Las anteriores las puede inventar quien llama.

### Peticiones falsificadas (AF-20)

Todos los formularios del panel llevan un campo `_csrf` ligado a la sesión. Además, se rechaza cualquier POST que venga de otra web (`Origin` o `Sec-Fetch-Site`). La única excepción es la baja con un clic desde el programa de correo, que va firmada.

### Cabeceras (AF-21)

```
default-src 'self'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline';
img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none';
form-action 'self'; frame-ancestors 'self'
```

- Nada de código en línea ni de fuera: ni *scripts*, ni tipografías, ni analítica. La única excepción son los atributos `style`, que no ejecutan nada.
- `Cache-Control: no-store` en todas las páginas, `nosniff`, `Referrer-Policy: same-origin`, `X-Frame-Options: SAMEORIGIN` y, en producción, HSTS de 180 días.
- Las tipografías y las imágenes de la marca se sirven desde la propia app.

### Datos fuera de los registros (AF-31)

El registro del servidor solo escribe identificadores internos. Las rutas van sin tokens y los errores se depuran ([operacion.md](operacion.md)).

## Registro de accesos (AF-22)

Cada acceso a datos personales deja una fila en `access_log`: estudio, persona, acción, identificador, IP y fecha. Nunca el contenido. Solo se añade. El dueño lo ve en cada consentimiento, en «Quién lo ha consultado».

| Acción | Cuándo |
| --- | --- |
| `ver_consentimiento`, `verificar_integridad` | Abrir el detalle, o comprobar que no ha cambiado |
| `ver_pdf`, `descargar_pdf`, `descargar_expediente` | Ver o descargar un documento, o el expediente entero |
| `comprobar`, `registrar_sesion`, `cambiar_estado` | Comprobar antes de empezar, registrar o corregir una sesión, y cualquier otro cambio |
| `ver_cliente`, `corregir_cliente`, `exportar_cliente` | Abrir una ficha, corregirla o descargar todos sus datos |
| `bloquear_cliente`, `suprimir_cliente` | Atender a quien pide que se borren sus datos |
| `ver_registro`, `descargar_registro` | Consultar el libro de registro o bajarlo en un fichero |
| `enviar_correo`, `ver_correo` | Enviar un correo, también los automáticos, y abrir uno enviado |
| `descarga_cliente`, `baja_comercial` | La propia persona descarga su copia o se da de baja de las promociones |
| `cambiar_contrasena`, `restablecer_contrasena` | Cambios de contraseña |
| `editar_anexo` | Solo en consentimientos anteriores a la 1.0 |

## Tareas periódicas

Las lanza el propio servidor al arrancar y después cada cierto tiempo. Son seguras con reinicios: el estado está en la base.

| Tarea | Cada | Qué hace | Dónde se ve |
| --- | --- | --- | --- |
| Limpieza | 1 hora | Sesiones caducadas y contadores viejos | Registro, si falla |
| Cumpleaños | 15 min | Felicita a quien cumple hoy, una vez al año ([correos.md](correos.md)) | `job_runs` y panel |
| Conservación | 6 horas | Borra lo que ha cumplido su plazo ([conservacion.md](conservacion.md)) | `job_runs` y `purge_log` |
| Copia de seguridad | 1 hora | Mira si falta la de hoy ([copias.md](copias.md)) | `job_runs` |
| Sellos | Al firmar y cada 5 min | Pide los que faltan ([sello-de-tiempo.md](sello-de-tiempo.md)) | `consent_stamps` |

## Decisiones que conviene conocer

- **Firma sin certificado, con pruebas reforzadas.** El porqué, en [firma.md](firma.md).
- **Todo en hora de España** (`Europe/Madrid`), esté donde esté el servidor: edades, cumpleaños, «hoy» y fechas impresas. En la base, instantes en UTC.
- **El panel está solo en castellano.** Lo que ve el cliente (formulario, correos, PDF, avisos legales) está en los idiomas del perfil.
- **Los PDF usan Helvetica**, que solo tiene letras latinas. Los nombres con signos poco comunes se escriben sin ellos, como en el pasaporte, y el texto exacto queda en la copia firmada. Si alguien escribe en otro
  alfabeto, el formulario le pide que lo ponga en letras latinas.
- **Reenviar no duplica.** Si el móvil repite el envío por un corte, se reconoce (`submission_key`) y no se crea otro consentimiento.
- **Modo mostrador** (`?modo=mostrador`): la tableta no recuerda el idioma, no autocompleta, se limpia al terminar o si nadie la toca, y no enseña datos de nadie.
- **Datos de demostración** solo en `scripts/seed.ts` y con `DEMO_DATA=true`. Fuera de ese modo, la app no arranca si encuentra un estudio de la demo.

## Pruebas

```sh
npm test                                   # todo, con PGlite
TEST_DATABASE_URL=postgres://… npm test    # lo mismo contra un Postgres de verdad (base de pruebas: se vacía)
```

El CI pasa las dos en cada PR, y después construye la imagen Docker y comprueba que arranca y que aguanta un reinicio de la base. `test/perfil-prueba.ts` es un negocio inventado, para no depender del real; `test/e2e/negocio.test.ts` es la
excepción: examina el perfil que haya en `negocio/`.

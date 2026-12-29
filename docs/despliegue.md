# Despliegue en Easypanel (AF-28)

**Un solo servidor para todos los negocios**, desplegado desde `main`: un proyecto de Easypanel, una base y unas claves. La demo va en otro proyecto. Un negocio solo tiene servidor propio si necesita textos o servicios distintos ([negocio/LEEME.md](../negocio/LEEME.md)).

La app se despliega con el `Dockerfile` del repositorio y necesita una base Postgres. Las migraciones se aplican solas al arrancar.

> **No uses datos reales** hasta completar la [lista final](#antes-de-usar-datos-reales).

## 1. Base de datos

En el proyecto: **+ Service → Postgres**.

- Nombre: `db`. Imagen: `postgres:16-alpine`, la versión que prueba el CI.
- No abras el puerto al exterior: la app llega por la red interna.
- Copia la **URL de conexión interna**. Tiene esta forma: `postgres://postgres:<contraseña>@<proyecto>_db:5432/<base>?sslmode=disable`. Si pones una contraseña propia, usa solo letras y números.

## 2. Las dos claves

En tu ordenador, no en el servidor:

```sh
npm run keys:new -- k20270101     # DATA_KEYS: cifra los datos
npm run copia -- clave            # BACKUP_KEYS: cifra las copias de seguridad
```

Guarda cada una en el gestor de contraseñas, en entradas separadas, **antes** de desplegar. Sin ellas no se recupera nada ([claves.md](claves.md)).

## 3. App

**+ Service → App**, nombre `firma`.

1. **Source → GitHub:** este repositorio, la rama `main`, ruta `/`. Con el repositorio privado, Easypanel necesita un token de GitHub de solo lectura.
2. **Build → Dockerfile**, archivo `Dockerfile`.
3. **Storage → Add Volume:** ruta `/app/data`. Ahí quedan las copias de los últimos días. Tiene que ser *Volume*, no *Bind*.
4. **Environment:** lo del cuadro siguiente. No definas `NODE_ENV`, `PORT` ni `DATA_DIR`: vienen en la imagen.
5. **Domains:** el dominio, hacia el puerto **3000** y con HTTPS. Sin HTTPS no se puede entrar al panel.
6. **Deploy.**

```
DATABASE_URL=<URL interna del paso 1>
DATA_KEYS=<la primera del paso 2>
BACKUP_KEYS=<la segunda del paso 2>
PUBLIC_URL=https://<dominio>
DEMO_DATA=false
```

`PUBLIC_URL` va sin barra final: es lo que llevan el código QR impreso y los enlaces de los correos. Si cambia, hay que imprimir otro.

Para trabajar con datos reales hacen falta también estas. Mientras falte alguna, el arranque lo dice en los registros:

| Variables | Para qué | Guía |
| --- | --- | --- |
| `BACKUP_S3_ENDPOINT`, `_REGION`, `_BUCKET`, `_ACCESS_KEY`, `_SECRET_KEY` | Sacar las copias del servidor, a un almacén en la UE | [copias.md](copias.md) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` (o `BREVO_API_KEY`), `MAIL_FROM`, `MAIL_FROM_NAME` | Que los correos salgan | [correos.md](correos.md) |
| `TSA_URL`, `TSA_TRUST` | Sello de tiempo | [sello-de-tiempo.md](sello-de-tiempo.md) |
| `ALERT_EMAIL`, `ALERT_WEBHOOK_URL` | Enterarse si algo falla | [operacion.md](operacion.md) |
| `OPERATOR_NAME`, `OPERATOR_NIF`, `OPERATOR_ADDRESS`, `OPERATOR_EMAIL` | Los datos de ANAX en los avisos legales | [legal](legal/LEEME.md) |
| `RETENTION` | Borrar lo que ha cumplido su plazo | [conservacion.md](conservacion.md) |

Todas están explicadas en [.env.example](../.env.example).

## 4. Comprobar

En el navegador, `https://<dominio>/health` responde `{"ok":true}`. En la consola del servicio:

```sh
node dist/scripts/listo.js tu@correo      # lo prueba todo de una vez y dice qué falta para abrir
```

Si algo sale con ✖ o ○, estas órdenes lo miran por separado:

```sh
node dist/scripts/correo.js probar tu@correo   # manda un correo de prueba
node dist/scripts/negocio.js              # el negocio, sus servicios y qué falta por completar
node dist/scripts/copia.js crear          # hace una copia ahora
node dist/scripts/copia.js listar         # tiene que salir en el servidor y fuera
node dist/scripts/sello.js probar         # pide un sello de prueba
node dist/scripts/alerta.js prueba        # manda un aviso de prueba
```

Después, crea tu cuenta de ANAX. Con ella das de alta a cada negocio en `/anax` ([estudios.md](estudios.md)):

```sh
node dist/scripts/anax.js alta --nombre "Nombre Apellido" --correo nombre@dominio.com
```

Para acabar, una firma de prueba.

## Actualizar

1. Fusiona en `main`, con el CI en verde. La mejora llega a todos los negocios a la vez.
2. **Deploy.** Si la versión cambia la estructura de la base, la app hace antes una copia de seguridad. Si esa copia falla, no toca nada y no arranca.
3. Mira los registros y `/health`.

Basta **una** instancia. Si en un despliegue coinciden dos, no se pisan: una migra y la otra espera.

### De una versión anterior a la 1.0

La 1.0 añade cinco migraciones. La `013` reorganiza lo guardado y no se puede deshacer; la `014` solo añade qué servicios hace cada profesional, la `015`, el correo de prueba, la `016`, el área de ANAX, y la `017`, los fallos que enseña su resumen.

Si Easypanel despliega `main` solo, desactívalo antes de fusionar: estos pasos van primero.

1. En la consola de la **base**, saca una copia aparte: `pg_dump -U postgres -Fc <base> > /var/lib/postgresql/data/antes-de-la-1.dump`. Es la única forma de volver a la versión anterior.
2. Pon `BACKUP_KEYS` y el volumen **antes** de desplegar: sin la clave no hay copia previa.
3. Despliega. En los registros tienen que salir «Copia de seguridad antes de actualizar la base» y «Migraciones aplicadas».
4. Entra, abre un consentimiento antiguo y pulsa «Comprobar que no se ha cambiado». En lo firmado antes de la 1.0, la copia exacta «no consta»: entonces no se guardaba.
5. En «Ajustes», revisa titular, NIF, autorización sanitaria, servicios activos y qué hace cada profesional: son datos nuevos. Hasta que lo marques, todos salen en todos los servicios.
6. Crea tu cuenta de ANAX (`node dist/scripts/anax.js alta …`). En `/anax` salen los estudios que ya había, cada uno con lo que le falta.

## Volver atrás

- Si la versión nueva **no** traía migraciones: despliega el commit anterior.
- Si las traía: despliega el commit anterior y restaura con él, en una base nueva, la copia que se hizo antes de actualizar ([copias.md](copias.md#restaurar)). Lo hecho después de esa copia se pierde.

## Entorno de demostración

En **otro proyecto**, con su propio Postgres y su propia `DATA_KEYS`, y además:

```
DEMO_DATA=true
DEMO_PASSWORD=<mínimo 10 caracteres, distinta de cualquier otra>
APP_ENV=demo
```

Con la base vacía carga estudios y personas ficticios. La pantalla de entrada enseña los correos de las cuentas. Sin `DEMO_PASSWORD`, la contraseña es aleatoria y sale una vez en los registros.

La app se niega a arrancar fuera del modo demo si encuentra en la base los estudios de la demo.

## Antes de usar datos reales

| | Qué | Quién |
| --- | --- | --- |
| ☐ | Repositorio privado, y cambiadas las contraseñas que se hayan enviado por mensaje | Abel |
| ☐ | `DATA_KEYS` y `BACKUP_KEYS` guardadas fuera del servidor, por separado, y otra persona sabe llegar a ellas | Abel |
| ☐ | Dominio definitivo con HTTPS, y `PUBLIC_URL` con él | Alejandro |
| ☐ | `node dist/scripts/listo.js tu@correo`: todo en ✔ y el correo recibido en la bandeja de entrada | ANAX |
| ☐ | Correo conectado: buzón del dominio, o Brevo con contrato y verificación en dos pasos (Abel); SPF, DKIM y DMARC (Alejandro) | Abel y Alejandro |
| ☐ | Almacén de copias en la UE, volumen montado, y una copia **restaurada en el servidor** y anotada | Alejandro |
| ☐ | Avisos probados y vigilancia externa de `/health` | Alejandro |
| ☐ | Autoridad de sellado decidida y `sello.js probar` en verde | Abel |
| ☐ | Datos de ANAX en `OPERATOR_*` | Abel |
| ☐ | Textos revisados por un asesor o aprobados por ANAX, y anotados en `textsReview` ([negocio/LEEME.md](../negocio/LEEME.md#5-visto-bueno-a-los-textos)); plazos (`RETENTION`) y contrato de encargado, también | Asesor o ANAX |
| ☐ | Cuenta de ANAX creada, y con su contraseña propia | Abel |
| ☐ | De cada negocio: contrato y aprobación de los textos firmados, y registrados en `/anax` | Estudio y ANAX |
| ☐ | Titular, NIF, autorización sanitaria, equipo y servicios completos en «Ajustes» | Estudio |
| ☐ | Si ofrece láser, resuelto quién puede hacerlo ([laser.md](laser.md)) | Estudio |
| ☐ | Una cuenta por persona, bloqueo de pantalla en móviles y tableta, y todos saben usar el panel | Estudio |
| ☐ | Recorrido completo con datos ficticios en el móvil, en la tableta y en el panel | ANAX |

## Si algo falla

| Síntoma | Causa probable |
| --- | --- |
| «Falta DATABASE_URL» o «Falta DATA_KEYS» en los registros | Variables sin guardar, o guardadas sin volver a desplegar |
| «BACKUP_KEYS tiene que ser una clave distinta» | Las dos claves son la misma: crea otra |
| No arranca y habla del perfil del negocio | Hay un error en `negocio/perfil.ts`. El mensaje dice cuál |
| `ENOTFOUND` o `ECONNREFUSED` al arrancar | Dirección interna mal escrita, base en otro proyecto o todavía arrancando |
| `password authentication failed` | La contraseña cambió tras crear la base, o lleva símbolos |
| `EACCES` en `/app/data` | El volumen es de otro usuario: usa *Volume*, no *Bind* |
| 502 o «Service is not reachable» | El dominio no apunta al puerto 3000, o la app no ha arrancado: mira los registros |
| El acceso vuelve siempre a la pantalla de entrada | Se está entrando por `http://` |
| Todos los clientes comparten la misma IP | Hay otro proxy delante (Cloudflare, por ejemplo): usa el DNS sin proxy |
| «Hay estudios de la demo fuera del modo demo» | `DATABASE_URL` apunta a la base de la demo |

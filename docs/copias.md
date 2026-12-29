# Copias de seguridad y restauración (AF-30)

La app hace **una copia al día** de toda la base: consentimientos, PDF, historial, clientes, estudios y cuentas. Cada copia
es un solo fichero cifrado que se lee entero nada más escribirlo. Si no se puede abrir, no cuenta como copia y llega un aviso.

## Las dos claves

| Clave | Qué abre | Dónde se guarda |
| --- | --- | --- |
| `BACKUP_KEYS` | El fichero de la copia | Secreto de Easypanel **y** una copia fuera de línea |
| `DATA_KEYS` | Dentro de la copia, la salud, lo firmado y los PDF ([claves.md](claves.md)) | Secreto de Easypanel **y** otra copia fuera de línea |

Tienen que ser distintas (si no lo son, la app no arranca) y guardarse en **sitios distintos**. Quien encuentre una copia no
puede leer nada sin `BACKUP_KEYS`, y con esa sola clave tampoco llega a los datos de salud. **Si se pierden las claves, las
copias no sirven**: nadie las puede recuperar, tampoco ANAX.

```sh
npm run copia -- clave        # imprime una clave nueva para BACKUP_KEYS; no la guarda en ningún sitio
```

## Configurar

| Variable | Qué es |
| --- | --- |
| `BACKUP_KEYS` | La clave. Sin ella no se hacen copias, y el arranque lo advierte. |
| `BACKUP_DAYS` | Días que se guarda cada copia. Por defecto, 30. |
| `BACKUP_DIR` | Carpeta del servidor. Por defecto, `DATA_DIR/copias` (en Docker, `/app/data/copias`). |
| `BACKUP_S3_ENDPOINT`, `_REGION`, `_BUCKET`, `_ACCESS_KEY`, `_SECRET_KEY` | Almacén de fuera del servidor, compatible con S3. O están las cinco o ninguna. |

**El almacén externo es obligatorio con datos reales.** Una copia que solo está en el servidor se pierde con el servidor. Requisitos:

- **En la Unión Europea** y con contrato de encargado del tratamiento: es un subencargado más ([contrato](legal/contrato-encargado.md)).
- Contenedor (*bucket*) **privado**, solo para esto, y en otra cuenta o proveedor que el servidor.
- Una clave de acceso que solo pueda leer, escribir, listar y borrar en ese contenedor.
- Si el proveedor lo permite, bloqueo de objetos unos días: ni quien entre en el servidor podrá borrar las copias.

Ejemplos de almacenes europeos. Confirma la dirección al contratar:

| Proveedor | `BACKUP_S3_ENDPOINT` | `BACKUP_S3_REGION` |
| --- | --- | --- |
| [OVHcloud](https://docs.ovhcloud.com/es/guides/storage-and-backup/object-storage/s3-location), Gravelines | `https://s3.gra.io.cloud.ovh.net` | `gra` |
| Scaleway, París | `https://s3.fr-par.scw.cloud` | `fr-par` |
| Hetzner, Falkenstein | `https://fsn1.your-objectstorage.com` | `fsn1` |

La conexión está probada con un almacén simulado y con los ejemplos oficiales de firma de AWS, **no todavía con un proveedor real**. Al configurarlo, `npm run copia -- crear` y `-- listar` dicen si funciona.

Con almacén externo, en el servidor quedan las de los últimos 3 días, por si hay que restaurar deprisa.

## Qué hace sola

- Una copia al día, en hora de España. Mira cada hora si ya está la de hoy, así que un reinicio no se la salta.
- Otra, en menos de una hora, cuando alguien pide que se borren sus datos: así la última copia nunca los devuelve.
- Antes de actualizar la estructura de una base con datos, otra más. Si esa copia falla, **no actualiza y la app no arranca**.
- Borra las que cumplen `BACKUP_DAYS`, aquí y fuera. Lo que se borra de la base desaparece del todo al vencer la última copia
  que lo contenía: con 30 días, un mes después.
- Si falla, avisa (`copia:fallida`, [operacion.md](operacion.md)) y lo reintenta cada hora.

No se copian las sesiones abiertas ni los contadores de intentos: al restaurar, todo el mundo vuelve a entrar con su contraseña.

## Comprobar que funciona

Al ponerlo en marcha y, después, **una vez al trimestre**:

```sh
npm run copia -- crear                  # hace una ahora
npm run copia -- listar                 # las del servidor y las de fuera
npm run copia -- comprobar <fichero>    # la descifra y la lee entera, sin tocar ninguna base
```

En la imagen Docker: `node dist/scripts/copia.js <orden>`.

## Restaurar

Siempre en una **base nueva y vacía**, nunca encima de la que hay: el comando se niega si encuentra datos. Así, si algo sale mal, la
de antes sigue como estaba. O se carga todo o no se carga nada.

1. **Crea la base nueva.** En Easypanel, otro servicio Postgres (por ejemplo `db2`). No arranques la app con ella todavía.
2. **Abre una consola** en el servicio de la app. Si la app no arranca, pon `sleep infinity` como comando en los ajustes de despliegue
   del servicio y vuelve a desplegar: así el contenedor se queda abierto con sus variables.
3. **Trae la copia**, si está fuera: `node dist/scripts/copia.js listar` y `node dist/scripts/copia.js traer <nombre>`.
4. **Restaura** apuntando a la base nueva:
   ```sh
   DATABASE_URL="<URL interna de db2>" node dist/scripts/copia.js restaurar <nombre>
   ```
   Comprueba la copia entera, la carga, aplica las migraciones que falten y revisa **cada consentimiento** (huella, historial, documentos y sello).
   Tiene que terminar con «N consentimientos comprobados: todos cuadran».
5. **Cambia `DATABASE_URL`** del servicio a la base nueva, quita el comando del paso 2 y despliega.
6. **Entra en el panel** y abre dos o tres consentimientos recientes.
7. **Si no has usado la última copia**, repite los borrados posteriores (apartado siguiente).
8. Anota en el registro de incidencias qué pasó, qué copia se usó y qué se perdió. Si se han perdido o han podido verse datos, sigue
   [legal/brechas.md](legal/brechas.md): perder el acceso a los datos también es una brecha.

Lo hecho entre la copia y el fallo se pierde: como mucho, un día. Los consentimientos de ese tiempo hay que volver a firmarlos: los enlaces
que recibieron por correo dejan de funcionar, y solo tiene su copia quien se la descargó.

### Si no se puede usar la última copia

Una copia más antigua puede llevar los datos de alguien que después pidió que se borraran. Repite cada borrado en
`/panel/clientes/<identificador>`, con «Borrar sus datos». Para saber cuáles son:

- En los registros del servidor, los eventos `cliente_suprimido` y `cliente_bloqueado` posteriores a la copia. Solo llevan el identificador interno:
  ```json
  {"ts":"…","level":"info","event":"cliente_suprimido","client":"cl_…","studio":"st_…"}
  ```
  Easypanel los pierde al desplegar una versión nueva: si se pueden enviar a otro sitio, mejor.
- En las peticiones que haya recibido el estudio por correo o por teléfono desde esa fecha. Ahí están también las bajas de promociones.

## Ensayo de restauración

| Fecha | Qué se restauró | Resultado | Tiempo |
| --- | --- | --- | --- |
| 28-12-2026 | Demo ficticia: 186 filas, 14 consentimientos, copia de 542 KB, en una base nueva | Todos cuadran | 3,9 s |

El ensayo es de un equipo de desarrollo con la base embebida. **Falta repetirlo en el servidor**, con Postgres y con la copia traída del almacén
externo, antes de usar datos reales. Las pruebas automáticas (`test/db/backup.test.ts`) lo repiten en cada cambio con los dos motores, con una copia cortada,
con un byte cambiado, con otra clave y con una copia de una versión anterior.

## Si falla

| Mensaje | Qué hacer |
| --- | --- |
| «BACKUP_KEYS tiene que ser una clave distinta de la de DATA_KEYS» | Crea otra con `npm run copia -- clave`. |
| «Para sacar las copias del servidor faltan BACKUP_S3_…» | Completa las cinco variables, o quítalas todas. |
| Aviso `copia:fallida` | El motivo va en el aviso: suele ser el almacén (clave, permisos, espacio). Se reintenta cada hora. |
| «La base de destino ya tiene datos» o «ya tiene las tablas de otra versión» | Crea una base nueva y no arranques la app con ella antes de restaurar. |
| «Falta la clave «…» en BACKUP_KEYS» | La copia se hizo con una clave anterior: añádela al final de `BACKUP_KEYS`, separada por una coma. |
| «La copia está dañada o incompleta» | Usa la anterior. Si pasa con más de una, mira el disco y el almacén. |
| «La copia es de una versión más nueva de la app» | Restáurala con esa versión, o con una posterior. |

## Cambiar la clave

Crea otra y ponla **delante** en `BACKUP_KEYS`, sin quitar la anterior: las copias nuevas usan la primera y las antiguas se siguen abriendo. Cuando
venza la última copia hecha con la anterior (`BACKUP_DAYS`), quítala.

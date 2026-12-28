# Claves de cifrado (AF-9, AF-10, AF-35)

Hay **dos**, distintas y guardadas en sitios distintos. Con solo una no se llega a la salud ni a lo firmado.

| Variable | Qué protege | Crear una |
| --- | --- | --- |
| `DATA_KEYS` | Los datos sensibles dentro de la base, y la cadena de hechos | `npm run keys:new -- k20270101` |
| `BACKUP_KEYS` | Los ficheros de las copias de seguridad ([copias.md](copias.md)) | `npm run copia -- clave` |

> **Perder `DATA_KEYS` es perder los consentimientos.** Nadie puede recuperarlos, tampoco ANAX. Antes de guardar el primer dato real, comprueba que hay una copia de cada clave fuera del servidor.

## Qué cifra `DATA_KEYS`

AES-256-GCM, dato a dato. Si alguien cambia un byte, la lectura falla. Cada dato va atado a su fila: copiado a otra, no se abre.

| Cifrado | Sin cifrar, para poder buscar |
| --- | --- |
| La copia exacta de lo firmado, con la salud y la firma | Nombre, documento y contacto de la ficha |
| Todos los PDF | Servicio, zona, fecha y estado |
| Los hechos del historial | Productos y lotes de cada sesión |
| Notas y parámetros de cada sesión | Correos enviados: nombre, servicio y fecha |
| Salud de lo firmado antes de la 1.0 | |

De la misma clave salen, derivadas (HKDF), la que encadena los hechos y la que firma los enlaces de baja de las promociones.

## Dónde viven

- Como **secreto de Easypanel**. Nunca en el repositorio, la base, los registros, Jira o Confluence.
- **Fuera de línea**, por ejemplo en un gestor de contraseñas: las custodia Abel, y conviene que otra persona de confianza sepa llegar a ellas. `DATA_KEYS` y `BACKUP_KEYS`, en entradas separadas.

Formato: `identificador:clave_en_base64` (32 bytes), separadas por comas. La **primera** cifra lo nuevo; las demás solo abren lo antiguo:

```
DATA_KEYS=k20280101:<clave nueva>,k20270101:<clave anterior>
```

En producción la app no arranca sin `DATA_KEYS`. En desarrollo, si falta, crea una local en `DATA_DIR/dev-key`, que no vale para producción.

## Cambiar `DATA_KEYS`

Una vez al año, o enseguida si se sospecha que alguien la ha visto:

1. Haz una copia de seguridad: `npm run copia -- crear`.
2. Crea la clave nueva y ponla **delante**, sin quitar la anterior. Guárdala también fuera de línea.
3. Reinicia la app. Lo nuevo ya se cifra con ella.
4. En el servidor, `npm run keys:rotate` (en Docker, `node dist/scripts/keys.js rotate`). Vuelve a cifrar todo lo antiguo y rehace la cadena de hechos, **después** de comprobarla: si alguna no cuadra, no la toca y dice cuál. Se puede interrumpir y repetir.
5. Abre un consentimiento antiguo y pulsa «Comprobar que no se ha cambiado».
6. Quita la clave anterior y reinicia. Si el paso 4 ha señalado alguno, **no la quites** hasta aclararlo.
7. De la copia fuera de línea, destrúyela solo cuando ya no quede ninguna copia de seguridad que la necesite (`BACKUP_DAYS`).

Los enlaces de baja que se enviaron con la clave retirada dejan de funcionar; la persona puede pedir la baja respondiendo al correo.

`BACKUP_KEYS` se cambia de otra forma, más simple: [copias.md](copias.md#cambiar-la-clave).

## Qué protege y qué no

- **Sí:** una copia robada de la base o de las copias de seguridad no enseña salud, firmas ni documentos. Lo comprueba una prueba automática.
- **No:** quien tenga a la vez la base y `DATA_KEYS`, o entre en el servidor en marcha, puede leerlo todo. Por eso las claves viven solo en los secretos del servidor y cada acceso desde el panel queda apuntado.
- Cambiar la clave no cambia lo firmado: su huella se calcula sobre el texto sin cifrar.

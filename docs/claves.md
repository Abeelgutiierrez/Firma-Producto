# Claves de cifrado (AF-9, AF-10)

Los datos de salud (cuestionario y notas) y los PDFs firmados se guardan cifrados campo a campo con **AES-256-GCM** (cifrado
autenticado: si alguien cambia un byte, la lectura falla). Cada dato va ligado a su consentimiento (y cada PDF a su nombre), así
que copiar un dato cifrado de un consentimiento a otro tampoco funciona.

## Dónde viven las claves

- En la variable **`DATA_KEYS`**, como **secreto de Easypanel**. Nunca en el repositorio, en la base de datos,
  en los registros, en Jira ni en Confluence.
- **Copia fuera de línea custodiada por Abel** (por ejemplo, en un gestor de contraseñas). Sin la clave, los
  datos de salud y las copias de seguridad (AF-30) no se pueden leer: perderla es perder los datos.

Formato: una lista separada por comas de `identificador:clave_en_base64` (32 bytes). La **primera** cifra lo
nuevo; las demás solo sirven para leer lo cifrado antes:

```
DATA_KEYS=k20270601:<clave nueva>,k20261222:<clave anterior>
```

En producción la app no arranca sin `DATA_KEYS`. En desarrollo y en la demo, si falta, la app crea una clave
local en `DATA_DIR/dev-key` (carpeta ignorada por Git) que no vale para producción.

## Crear la primera clave

```sh
npm run keys:new -- k20261222
```

Imprime la línea para `DATA_KEYS`. Guárdala como secreto en Easypanel y en la copia fuera de línea. El
comando no la guarda en ningún sitio.

## Rotar la clave

Cuando toque (al menos una vez al año, o enseguida si se sospecha que la clave se ha filtrado):

1. `npm run keys:new -- k<fecha>` y añade la clave nueva **delante** en `DATA_KEYS`, sin quitar la anterior.
   Guarda también la nueva en la copia fuera de línea.
2. Reinicia la app: a partir de aquí lo nuevo se cifra con la clave nueva.
3. Ejecuta `npm run keys:rotate` en el servidor. Vuelve a cifrar con la clave nueva la salud y los PDFs
   antiguos (y cifra la salud que hubiera en claro de antes de AF-9). Muestra cuántos registros ha cambiado y se puede repetir sin
   peligro.
4. Comprueba en el panel que un consentimiento antiguo se ve bien y que «Verificar integridad» dice «Íntegro».
5. Quita la clave antigua de `DATA_KEYS` y reinicia. Destrúyela de la copia fuera de línea **solo cuando** ya no
   haya copias de seguridad que la necesiten (AF-30).

Este procedimiento está probado en `test/db/health-crypto.test.ts` y `test/db/pdf-storage.test.ts`.

## Qué protege y qué no

- Protege: una copia de la base de datos o de sus copias de seguridad, sin la clave, no muestra ningún dato
  de salud (lo comprueba una prueba automática).
- No protege: quien tenga a la vez la base de datos y `DATA_KEYS`, o el servidor en marcha. Por eso la clave
  vive solo en los secretos del servidor y los accesos se registran (AF-22).
- La huella firmada (`signHash`) se calculó sobre los datos en claro al firmar y no cambia. «Verificar
  integridad» lee el PDF guardado; los datos descifrados generan exactamente el mismo PDF (también probado).

# Alta y baja de estudios (AF-32, AF-45)

Todos los estudios usan la misma web. ANAX les da de alta y les da su acceso en **`/anax`**; cada uno entra en **`/panel`** con su cuenta y solo ve a sus clientes.

## Tu cuenta de ANAX

No es la de ningún estudio, y no abre el panel de ninguno. La primera se crea en la consola del servicio, en Easypanel:

```sh
node dist/scripts/anax.js alta --nombre "Nombre Apellido" --correo nombre@dominio.com
```

Enseña una vez una contraseña provisional, que vale 7 días. Entra con ella en `https://<dominio>/anax` y pon la tuya. Una cuenta por persona. Las otras órdenes son `contrasena --correo …` (si se olvida), `baja --correo …` y `lista`.

## Dar de alta un estudio, en resumen

1. En `/anax`, **«Dar de alta un negocio»**: quién lo lleva, su correo, el nombre y los servicios.
2. Sale su usuario y una **contraseña provisional**, con un mensaje listo para copiar. Se ve una sola vez.
3. Entra en `/panel`, pone su contraseña y completa «Ajustes». El formulario todavía está cerrado.
4. Con el contrato y la aprobación de los textos firmados, en su ficha de `/anax`: **«Registrar y abrir»**.

Si pierde la contraseña, puede pedir otra en «He olvidado la contraseña». Si no le llega el correo, o cambió de correo, en su ficha: **«Dar una contraseña nueva»**. La anterior deja de valer, se cierran sus sesiones y queda en su registro de accesos.

## Con comandos

Lo mismo se puede hacer desde la consola. La baja, la exportación y el borrado **solo** se hacen así:

```sh
npm run estudio -- <orden> …             # en local, con .env apuntando a la base
node dist/scripts/estudios.js <orden> …  # en la consola del servicio, en Easypanel
```

- Con Postgres se puede lanzar con el servidor en marcha. Con la base embebida (solo desarrollo), para antes el servidor.
- No funciona con `DEMO_DATA=true`: la demo vive aparte y nunca comparte base con estudios reales.

## Ciclo de vida

| Estado | Formulario | Panel | Felicitaciones |
| --- | --- | --- | --- |
| `pendiente`, tras el alta | Cerrado | El dueño entra y prepara sus datos; ve un aviso | No |
| `activo`, con el contrato registrado | Abierto | Normal | Sí |
| `baja` | Cerrado | Nadie entra | No |

## Alta paso a paso

### 1. Pedir los datos

| Dato | Opción | Para qué |
| --- | --- | --- |
| Nombre comercial | `--nombre` | Lo que ve el cliente |
| Dirección del formulario | `--slug` | `/s/<dirección>`. Si el perfil tiene `singleStudio`, tiene que ser la misma. **No se cambia después**: va en el QR |
| Responsable y su correo | `--responsable`, `--correo-responsable` | Será el dueño en el panel |
| **Titular** (razón social o nombre) y NIF | `--titular`, `--cif` | Obligatorios en el justificante y en los avisos legales |
| **N.º de autorización** municipal | `--autorizacion` | Obligatorio en el justificante (Decret 90/2008, art. 5.3) |
| Dirección, población, teléfono y correo | `--direccion`, `--ciudad`, `--telefono`, `--correo-estudio` | Documentos y contacto |
| Quién aplica | `--artistas "Una,Otro"` | Salen en el formulario y en cada sesión. Al principio, todos en todos los servicios: marca después en «Ajustes» qué hace cada uno |
| Servicios | `--servicios tatuaje,piercing` | Los del perfil que ofrece ahora. Sin la opción, todos |
| Solo mayores de 18 | `--solo-mayores` | El formulario no deja firmar a menores, ni con representante. Se cambia en «Ajustes» |
| Color y logo (PNG o JPG, hasta 400 KB) | `--color`, `--logo` | Solo si no usa los del perfil |

Se pueden completar después en «Ajustes». Mientras falte alguno obligatorio, el panel lo avisa.

### 2. Crear el estudio

En `/anax`, o con el comando:

```sh
npm run estudio -- alta --nombre "Estudio Ejemplo" --slug estudio-ejemplo \
  --responsable "Nombre Apellido" --correo-responsable responsable@estudio-ejemplo.example \
  --titular "Titular Ficticio, S.L." --cif B00000000 --autorizacion "SP-0000" \
  --direccion "Calle Ejemplo, 1" --ciudad "00000 Ciudad" --telefono "900 000 000" --correo-estudio hola@estudio-ejemplo.example \
  --servicios tatuaje,piercing --artistas "Persona Uno,Persona Dos"
```

Queda **pendiente**. Con el comando no hay contraseña provisional: el dueño recibe un enlace para crear su contraseña: vale 7 días y una sola vez. Si caduca, `npm run estudio -- invitar --slug estudio-ejemplo`. Con el correo simulado, el comando enseña el enlace para dárselo en mano.

### 3. Registrar el contrato y los textos

Con el [contrato](legal/contrato-encargado.md) y la [aprobación de los textos](legal/aprobacion-textos.md) firmados, y solo entonces, se abre el formulario. En la ficha de `/anax`, o con el comando:

```sh
npm run estudio -- activar --slug estudio-ejemplo --contrato-version DPA-2027-01 --aceptado-por "Nombre Apellido" --fecha 2027-01-10 --textos plantilla-0123456789ab
```

Los documentos firmados se guardan fuera de la app. Si después cambian los textos, `/anax` avisa de qué estudios tienen que volver a aprobarlos.

### 4. Preparar el mostrador

En el panel, **«Código QR y tableta»**: el dueño imprime el cartel, prepara la tableta (modo mostrador) e imprime unas cuantas hojas de cada servicio por si se va la luz. ANAX también puede sacar el QR:
`npm run estudio -- qr --slug estudio-ejemplo --salida qr.svg`.

`PUBLIC_URL` tiene que ser ya el dominio definitivo (AF-29): un QR impreso no se puede corregir.

### 5. Comprobar

- `npm run estudio -- lista`: activo y con su contrato.
- Una firma de prueba con datos ficticios: formulario, comprobación, los correos y «Comprobar que no se ha cambiado». Después, en el mismo consentimiento, **«Se firmó por error»** para anularla: nada de lo firmado se puede borrar antes de su plazo,
  tampoco una prueba. El recorrido entero, con sesiones, es mejor hacerlo en el entorno de demostración.

### 6. Enseñar al equipo

Lo que tiene que saber quien atiende:

1. Dar el enlace o la tableta **antes** de la cita, si se puede: la persona tiene que poder leer sin prisa.
2. **Comprobar antes de empezar**: documento original delante, repasar la salud con la persona y escribir qué se ha valorado.
3. **Registrar la sesión** con la marca, el lote y la caducidad de cada producto, el mismo día.
4. Preguntar por la salud otra vez en cada sesión.
5. Si aparece una reacción, anotarla y avisar a Salut.
6. Si alguien pide ver, corregir o borrar sus datos, decírselo al dueño el mismo día.
7. Cada persona con su cuenta. No se comparten contraseñas, y se cierra la sesión al irse.

## Baja de un estudio

1. **Cerrar:** `npm run estudio -- baja --slug estudio-ejemplo`. Se cierra el formulario y el equipo pierde el acceso. No se borra nada.
2. **Devolver los datos.** Son del estudio; ANAX solo los guarda:
   ```sh
   npm run estudio -- exportar --slug estudio-ejemplo --carpeta ./entrega-estudio-ejemplo
   ```
   La carpeta lleva `clientes.csv`, `consentimientos.csv`, `accesos.csv` (quién ha consultado qué) y, en `consentimientos/<id>/`, el expediente de cada uno: PDF, copia exacta, sesiones, historial y su comprobación. Si a alguno le falta un documento o no cuadra, el comando lo dice. **Va sin cifrar y tiene datos de salud**: se entrega por
   un canal seguro y se borra en cuanto el estudio confirme que la tiene. Desde entonces, conservarla el tiempo que exige la ley es cosa suya.
3. **Borrar**, pasado el plazo del contrato:
   ```sh
   npm run estudio -- borrar --slug estudio-ejemplo --confirmar estudio-ejemplo
   npm run copia -- crear
   ```
   Borra el estudio y todo lo suyo. Solo funciona de baja y escribiendo su dirección. La copia nueva evita que la última siga teniéndolo; las anteriores caducan solas ([copias.md](copias.md)).

## Qué se guarda de cada alta

`studios.status`, `dpa_version`, `dpa_accepted_at`, `dpa_accepted_by`, `texts_approved` y `closed_at`. En `anax_log`, quién de ANAX lo dio de alta, le dio acceso y registró su contrato. La invitación queda en «Correos», sin el enlace.

# Alta y baja de estudios (AF-32)

El alta la hace ANAX, con un comando:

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
| Color y logo (PNG o JPG, hasta 400 KB) | `--color`, `--logo` | Solo si no usa los del perfil |

Se pueden completar después en «Ajustes». Mientras falte alguno obligatorio, el panel lo avisa.

### 2. Crear el estudio

```sh
npm run estudio -- alta --nombre "Estudio Ejemplo" --slug estudio-ejemplo \
  --responsable "Nombre Apellido" --correo-responsable responsable@estudio-ejemplo.example \
  --titular "Titular Ficticio, S.L." --cif B00000000 --autorizacion "SP-0000" \
  --direccion "Calle Ejemplo, 1" --ciudad "00000 Ciudad" --telefono "900 000 000" --correo-estudio hola@estudio-ejemplo.example \
  --servicios tatuaje,piercing --artistas "Persona Uno,Persona Dos"
```

Queda **pendiente**. El dueño recibe un enlace para crear su contraseña: vale 7 días y una sola vez. Si caduca, `npm run estudio -- invitar --slug estudio-ejemplo`. Con el correo simulado, el comando enseña el enlace para dárselo en mano.

### 3. Registrar el contrato de encargado

Con el [contrato](legal/contrato-encargado.md) firmado, y solo entonces, se abre el formulario:

```sh
npm run estudio -- activar --slug estudio-ejemplo --contrato-version DPA-2027-01 --aceptado-por "Nombre Apellido" --fecha 2027-01-10
```

El documento firmado se guarda fuera de la app.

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

`studios.status`, `dpa_version`, `dpa_accepted_at`, `dpa_accepted_by` y `closed_at`. La invitación queda en «Correos», sin el enlace.

# Alta y baja de estudios (AF-32)

El alta la hace ANAX a mano, sin autoservicio ni pago. Todo pasa por un comando que se lanza en el servidor de
producción (consola de Easypanel) o en local contra esa base:

```bash
npm run estudio -- <orden> …            # en local, con .env apuntando a la base
node dist/scripts/estudios.js <orden> …  # dentro de la imagen Docker
```

En producción (Postgres) el comando se puede lanzar con el servidor en marcha. Con PGlite (solo desarrollo),
la base es de un único proceso: para el servidor antes de usar el comando y arráncalo después.

El comando se niega a funcionar con `DEMO_DATA=true`: la demo vive en su propio entorno y nunca comparte base
con los estudios reales (el servidor tampoco arranca en producción si encuentra estudios de la demo).

## Ciclo de vida

| Estado | Formulario de clientes | Panel | Felicitaciones |
| --- | --- | --- | --- |
| `pendiente` (tras el alta) | Cerrado (404) | El dueño entra, prepara marca, equipo y QR; ve un aviso | No |
| `activo` (contrato registrado) | Abierto | Normal | Sí |
| `baja` | Cerrado (404) | Nadie entra | No |

## Alta paso a paso

1. **Datos que hay que pedir al estudio:** nombre comercial, dirección del formulario (`slug`, p. ej.
   `aguja-fina`), nombre y correo del responsable (será el dueño en el panel), servicios, artistas,
   CIF, dirección, teléfono, correo de contacto, color de marca y logo (PNG o JPG de menos de 400 KB).
2. **Crear el estudio y su dueño:**
   ```bash
   npm run estudio -- alta --nombre "Estudio Ejemplo" --slug estudio-ejemplo \
     --responsable "Nombre Apellido" --correo-responsable responsable@estudio-ejemplo.example \
     --servicios tatuaje,piercing --artistas "Artista Uno,Artista Dos" --color "#1F6FEB" --logo logo.png \
     --cif B00000000 --direccion "Calle Ejemplo, 1" --ciudad "00000 Ciudad" --telefono "900 000 000" \
     --correo-estudio hola@estudio-ejemplo.example
   ```
   El estudio queda **pendiente**. El dueño recibe una invitación con un enlace para crear su contraseña:
   vale 7 días y un solo uso. Si caduca: `npm run estudio -- invitar --slug estudio-ejemplo`.
   Con el correo en modo simulado (sin Brevo), el comando muestra el enlace para hacérselo llegar en mano.
3. **Contrato de encargado del tratamiento (AF-24):** el estudio lo firma o lo acepta. ANAX lo registra con su
   versión, quién lo aceptó y la fecha; solo entonces se abre el formulario:
   ```bash
   npm run estudio -- activar --slug estudio-ejemplo --contrato-version DPA-2027-01 \
     --aceptado-por "Nombre Apellido" --fecha 2027-01-10
   ```
   Guarda el documento firmado fuera de la app (carpeta de contratos de ANAX).
4. **QR del mostrador:** el dueño lo imprime desde «QR del mostrador» en el panel. ANAX también puede
   generarlo: `npm run estudio -- qr --slug estudio-ejemplo --salida qr.svg`. Necesita `PUBLIC_URL` con el
   dominio definitivo (AF-29): el QR impreso no se puede cambiar.
5. **Comprobar:** `npm run estudio -- lista`, abrir `PUBLIC_URL/s/estudio-ejemplo` y hacer una firma de prueba
   con datos ficticios.

## Baja de un estudio

1. **Cerrar:** `npm run estudio -- baja --slug estudio-ejemplo`. El formulario deja de aceptar firmas, todo el
   equipo queda sin acceso y se cierran sus sesiones. No se borra nada todavía.
2. **Devolver los datos** (el estudio es el responsable del tratamiento; ANAX, el encargado):
   ```bash
   npm run estudio -- exportar --slug estudio-ejemplo --carpeta ./entrega-estudio-ejemplo
   ```
   La carpeta contiene `clientes.csv`, `consentimientos.csv` (con la huella SHA-256 de cada PDF) y `pdf/` con
   todos los consentimientos firmados, descifrados. **Tiene datos de salud:** se entrega por un canal seguro
   (p. ej. comprimida con contraseña, que se da por otro canal) y se borra en cuanto el estudio confirme.
3. **Borrar:** pasado el plazo acordado en el contrato de encargado,
   ```bash
   npm run estudio -- borrar --slug estudio-ejemplo --confirmar estudio-ejemplo
   ```
   Borra el estudio y **todo** lo suyo: clientes, consentimientos, PDFs, datos de salud, correos, equipo,
   enlaces y su registro de accesos. Solo funciona con el estudio de baja y escribiendo su dirección.
   Las copias de seguridad que aún lo contengan caducan según su propio plazo (AF-30).

## Qué se guarda de cada alta

- `studios.status`, `dpa_version`, `dpa_accepted_at`, `dpa_accepted_by` y `closed_at` (migración 011).
- La invitación queda en «Correos enviados» del estudio **sin el enlace** (`kind = 'invitacion'`).

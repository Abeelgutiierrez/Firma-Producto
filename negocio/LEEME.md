# El perfil de la plantilla, y un negocio con el suyo (AF-37)

> **Para la mayoría de negocios no hace falta nada de esto.** Todos usan la misma web: se dan de alta en `/anax` ([guía](../docs/estudios.md)) y ponen su nombre, color, logo, equipo y servicios en «Ajustes». `negocio/perfil.ts` de `main` es lo común a todos.
>
> Solo si uno necesita **textos, preguntas o servicios distintos** se le hace una rama, y entonces también un servidor propio. Es lo que explica esta guía.

Todo lo que cambia en una instalación propia está en esta carpeta. El resto del código es igual para todos: así, una mejora de la plantilla llega a cada negocio con un `git merge`.

| Qué | Dónde |
| --- | --- |
| Marca, idiomas, servicios, preguntas, textos legales y opciones | `negocio/perfil.ts` |
| Logo, imágenes y tipografías | `negocio/marca/` (ver su [LEEME](marca/LEEME.md)) |
| Titular, NIF, dirección, autorización, equipo, servicios activos | Panel, «Ajustes». **Nunca en el repositorio** |
| Claves, correos, sello, copias, plazos | Variables del servidor ([.env.example](../.env.example)) |

Si para un negocio hace falta tocar algo fuera de `negocio/`, es que le falta una opción a la plantilla: añádela en `main` y luego úsala en la rama. El CI lo vigila: en una rama `estudio/…` falla si hay cambios fuera de esta carpeta.

## Paso a paso

### 1. Crear la rama

```sh
git switch main && git pull
git switch -c estudio/nombre-del-negocio
```

### 2. Rellenar `perfil.ts`

- **`id`**: nombre corto, sin espacios. Sale en la versión de los textos firmados: no se cambia después.
- **`brand.name`** y **`brand.welcome`**: el nombre y la frase de la portada. El resto de la portada (papeles, móvil y pasos) está en `src/views/landing.ts`. Un `\n` en el titular lo parte justo ahí.
- **`brand.logo`** (`.svg` o `.png`, para la web) y **`brand.logoImage`** (`.png` o `.jpg`, para el PDF y los correos, que no admiten SVG). Sin logo se escribe el nombre.
- **`brand.theme`**: el aspecto es siempre el de ANAX, y cada negocio pone sus detalles encima. Normalmente basta con uno o dos colores:
  ```ts
  theme: { ...THEME, colors: { ...THEME.colors, brand: '#2b2118', accent: '#8a6a2f' } },
  ```
  - **`brand`**: cabecera del formulario, botones, cartel del QR, correos y PDF. El estudio lo puede cambiar en «Ajustes».
  - **`accent`**: enlaces, foco y destacados.
  - Los logos van sobre una placa blanca en la cabecera. Si hay una versión para fondo oscuro, ponla en `brand.logoHeader` y saldrá sin placa.

  El panel y la portada son de ANAX, y su logo sale al pie del formulario, del cartel, de los correos y de los PDF. No se quita: es un programa de ANAX.

  `npm run negocio` avisa si un texto no se lee bien sobre su fondo.
- **`languages`**: `es`, `ca` o los dos. El primero es el que sale por defecto. En Catalunya, los dos.
- **`services`**: los que ofrece. En «Ajustes» se pueden apagar y encender, pero solo los que estén aquí.
- **`options`**: pedir dirección, promociones, permiso de fotos, adultos con apoyo, días del enlace y segundos de la tableta.
- **`singleStudio`**: la dirección del estudio (`'mi-estudio'` para `/s/mi-estudio`) si la instalación es solo suya: su formulario será la portada. `null` si hay varios.

### 3. Ajustar un servicio

`customize()` cambia una parte y deja lo demás igual:

```ts
services: [
  customize(tattoo, {
    minAge: 16,
    information: { cuidados: { body: { es: '…', ca: '…' } } },   // otro texto para un apartado
    addInformation: [{ key: 'retoque', title: { es: 'Retoque', ca: 'Retoc' }, body: { es: '…', ca: '…' } }],
    removeHealth: ['desmayos'],
    addHealth: [{ key: 'pregunta_propia', label: { es: '¿…?', ca: '…?' }, level: 'revisar' }],
  }),
  micropigmentation,
],
```

- Si te equivocas en una clave, la app no arranca y dice cuál es.
- No se pueden quitar los apartados que exige el Decret 90/2008 (art. 5.2), ni bajar de 18 años la edad del láser.
- Un servicio nuevo es otro objeto como los de `src/catalogue/services/`. Si les sirve a más negocios, va a la plantilla.
- **La `key` de un servicio no se cambia nunca** después de usarlo: los consentimientos firmados la llevan.

La versión de los textos se calcula sola: cambia en cuanto cambia una palabra de lo que se firma. Lo ya firmado guarda su propia copia y no cambia.

### 4. Comprobar

```sh
npm run negocio                    # errores y avisos del perfil, y un resumen de lo que ofrece
npm run negocio -- textos          # todo lo que se lee y se firma, en un documento por idioma, para el asesor
npm run negocio -- muestras        # un PDF de cada documento, servicio e idioma, con datos ficticios
npm run check                      # tipos, estilo, pruebas y compilación
```

`test/e2e/negocio.test.ts` recorre **el perfil que haya aquí**: cada servicio en cada idioma, de la firma al justificante, el papel, los avisos legales, el panel y la demo. No hay que adaptarla.

Después, míralo con tus ojos: `npm run dev` con `DEMO_DATA=true`, en el móvil y en una tableta.

### 5. Visto bueno a los textos

Los textos de la plantilla son un borrador fundado en la norma, no un dictamen. Alguien tiene que leer lo que genera `-- textos` y darlos por buenos (AF-23):

- **Un asesor.** Es lo recomendable. Pasa sus cambios a `perfil.ts` y anota `by: 'asesor'`.
- **ANAX**, si no hay asesor. Los lee, asume la decisión y anota `by: 'anax'`. La app dice siempre que no los ha revisado un asesor.

Además, **cada negocio** los lee y firma su [aprobación](../docs/legal/aprobacion-textos.md) antes de empezar. Se registra en su ficha de `/anax`.

Guarda la respuesta o el documento firmado fuera del repositorio y anota en `perfil.ts` quién, qué versión y cuándo:

```ts
textsReview: { by: 'asesor', version: 'plantilla-0123456789ab', date: '2027-01-31' },
```

Mientras no esté, `npm run negocio` y el arranque del servidor avisan de que los textos son un borrador. También avisan si después cambia una palabra, por ejemplo al traer mejoras de la plantilla: entonces hay que volver a darlos por buenos.

### 6. Dar de alta el estudio

Con el servidor en marcha ([despliegue](../docs/despliegue.md)), sigue la guía de [alta de estudios](../docs/estudios.md). Si has puesto `singleStudio`, usa esa misma dirección en `--slug`.

## Llevar las mejoras de la plantilla a un negocio

```sh
git switch estudio/nombre-del-negocio
git merge main
npm run negocio && npm run check
```

Solo puede haber conflictos en `negocio/perfil.ts`: quédate con lo del negocio y revisa si la plantilla trae una opción nueva. Al revés no se fusiona nunca: la rama de un negocio no entra en `main`.

## Antes de entregarlo

- [ ] `npm run negocio` sin errores, y los avisos entendidos.
- [ ] Un asesor o ANAX ha dado el visto bueno a los textos, a la edad mínima de cada servicio y a los plazos, y está anotado en `textsReview`.
- [ ] Hay permiso para usar el logo, las fotos y las tipografías.
- [ ] En «Ajustes» están el titular, el NIF, la dirección, el n.º de autorización y el equipo, con lo que hace cada uno (el panel avisa si falta algo).
- [ ] El láser, solo si la Administración ha contestado que puede hacerlo ([laser.md](../docs/laser.md)).
- [ ] Contrato de encargado firmado y registrado ([contrato](../docs/legal/contrato-encargado.md)).
- [ ] Una firma de prueba completa, en el móvil y en la tableta, con datos ficticios.
- [ ] Impresos en papel, por si se va la luz.
- [ ] El equipo sabe comprobar, registrar una sesión y atender a quien pida que se borren sus datos.

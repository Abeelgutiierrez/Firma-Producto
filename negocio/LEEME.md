# Personalizar la plantilla para un negocio (AF-37)

Todo lo que cambia de un cliente a otro está en esta carpeta. El resto del código es igual para todos: así, una mejora de la plantilla llega a cada negocio con un `git merge`.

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
- **`brand.name`** y **`brand.welcome`**: el nombre y la frase de la portada. Un `\n` en el titular lo parte justo ahí.
- **`brand.logo`** (`.svg` o `.png`, para la web) y **`brand.logoImage`** (`.png` o `.jpg`, para el PDF y los correos, que no admiten SVG). Sin logo se escribe el nombre.
- **`brand.theme`**: colores, tipografías, esquinas y trazo. Parte de la plantilla y cambia lo que haga falta:
  ```ts
  theme: { ...THEME, colors: { ...THEME.colors, paper: '#f6f1ea', accent: '#8a6a2f' }, stroke: 'onda' },
  ```
  - **`theme.fonts.display`** es la letra de los titulares grandes y del nombre; los títulos pequeños y el panel usan la del texto. Si es muy fina, `displayStroke: '0.5px'` la engrosa lo justo para que se lea en pantalla.
  - **`theme.header`** da otro color a la cabecera del formulario y a la portada entera: `{ paper, ink, soft, accent, glow }`. `glow` hace que la línea brille. Sin él, van sobre el papel. Si el logo no se lee encima, pon otra versión en `brand.logoHeader`; el que suba el estudio en «Ajustes» va sobre una placa del color del papel.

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

### 5. Textos con el asesor

Los textos de la plantilla son un borrador fundado en la norma, no un dictamen. Manda al asesor del negocio lo que genera `-- textos` y pasa sus cambios a `perfil.ts` (AF-23).

Cuando los dé por buenos, guarda su respuesta fuera del repositorio y anota en `perfil.ts` qué versión revisó y cuándo:

```ts
textsReview: { version: 'plantilla-0123456789ab', date: '2027-01-31' },
```

Mientras no esté, `npm run negocio` y el arranque del servidor avisan de que los textos son un borrador. También avisan si después cambia una palabra, por ejemplo al traer mejoras de la plantilla: entonces, que vea los cambios.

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
- [ ] El asesor ha dado el visto bueno a los textos, a la edad mínima de cada servicio y a los plazos, y está anotado en `textsReview`.
- [ ] Hay permiso para usar el logo, las fotos y las tipografías.
- [ ] En «Ajustes» están el titular, el NIF, la dirección, el n.º de autorización y el equipo, con lo que hace cada uno (el panel avisa si falta algo).
- [ ] El láser, solo si la Administración ha contestado que puede hacerlo ([laser.md](../docs/laser.md)).
- [ ] Contrato de encargado firmado y registrado ([contrato](../docs/legal/contrato-encargado.md)).
- [ ] Una firma de prueba completa, en el móvil y en la tableta, con datos ficticios.
- [ ] Impresos en papel, por si se va la luz.
- [ ] El equipo sabe comprobar, registrar una sesión y atender a quien pida que se borren sus datos.

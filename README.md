# ANAX Firma

Consentimientos informados con firma digital para estudios de **tatuaje, piercing, micropigmentación y láser** en Catalunya.

1. La persona escanea un código QR, o usa la tableta del estudio, y rellena el formulario en castellano o catalán. Lee la información, contesta sobre su salud y firma con el dedo. Si es menor, firma también quien lo representa.
2. Alguien del estudio mira su documento, repasa con ella lo que ha contestado y lo confirma. Entonces recibe su copia por correo.
3. Al terminar, se anotan los productos y sus lotes. Recibe el justificante con los cuidados, y el estudio tiene al día el libro de registro.

Cada firma guarda la copia exacta de lo que se leyó, su huella, el PDF, un historial que no se puede cambiar y un sello de tiempo de una autoridad externa. Qué firma es y por qué basta: [docs/firma.md](docs/firma.md).

> **Versión 1.0.** Antes de usarla con datos reales, completa la [lista de puesta en marcha](docs/despliegue.md#antes-de-usar-datos-reales): textos revisados por el asesor, contrato de encargado, claves, copias, correo y dominio.

## Una web para todos los negocios

Hay un solo servidor, desplegado desde `main`. ANAX da de alta cada negocio en **`/anax`** y le da su usuario y una contraseña provisional. El negocio entra en **`/panel`**, pone su propia contraseña y trabaja con sus clientes, su equipo, su color y su logo. Nadie ve los datos de otro negocio, y ANAX no ve los clientes de nadie en su área.

Cómo se da de alta: [docs/estudios.md](docs/estudios.md). Si un negocio necesita textos o servicios distintos, puede tener su propia rama y su servidor: [negocio/LEEME.md](negocio/LEEME.md).

## Arrancar en local

Con Node.js 22 o superior (el CI y la imagen usan Node 24):

```sh
npm install
cp .env.example .env      # deja DEMO_DATA=true para tener datos ficticios
npm run dev               # http://localhost:3000, con el panel en /panel
```

La contraseña de las cuentas de la demo sale una vez en la consola, o la pones tú en `DEMO_PASSWORD`. No hace falta instalar Postgres.

Con Docker:

```sh
docker build -t anax-firma .
docker run --rm -p 3000:3000 -e DEMO_DATA=true anax-firma
```

## Comandos

En la imagen de Docker, `npm run <x> -- …` es `node dist/scripts/<fichero>.js …`.

| Comando | Qué hace |
| --- | --- |
| `npm run dev` | Servidor de desarrollo. Se recarga al guardar |
| `npm run check` | Tipos, estilo, pruebas y compilación, igual que el CI |
| `npm run carga` | Muchas personas firmando a la vez, con el recorrido entero. `CARGA=1000 A_LA_VEZ=20` para elegir cuántas |
| `npm run negocio` | Comprueba el perfil del negocio. Con `textos` o `muestras`, saca los textos para el asesor o un PDF de cada documento |
| `npm run anax -- <orden>` | Cuentas del equipo de ANAX para entrar en `/anax`: alta, contraseña, baja y lista ([guía](docs/estudios.md)) |
| `npm run estudio -- <orden>` | Alta, invitación, activación, código QR, baja, exportación y borrado de un estudio ([guía](docs/estudios.md)) |
| `npm run listo -- [correo]` | Prueba de verdad correo, sello, copias, avisos y datos, y dice qué falta para entregar ([guía](docs/despliegue.md#4-comprobar)) |
| `npm run correo -- conectar` | Conecta un buzón y manda una prueba ([guía](docs/correos.md)) |
| `npm run copia -- <orden>` | Copias de seguridad: crear, listar, comprobar, traer y restaurar ([guía](docs/copias.md)) |
| `npm run sello -- <orden>` | Sello de tiempo: probar, ver lo pendiente y repetir lo que falló ([guía](docs/sello-de-tiempo.md)) |
| `npm run conservacion -- simular` | Qué borraría hoy el plazo de conservación, sin borrar nada ([guía](docs/conservacion.md)) |
| `npm run alerta -- prueba` | Manda un aviso de prueba al equipo ([guía](docs/operacion.md)) |
| `npm run keys:new -- <id>`, `npm run keys:rotate` | Crear una clave de cifrado, o volver a cifrar con la vigente ([guía](docs/claves.md)) |
| `npm run seed` | **Borra** la base y carga la demo |

`npm run seed` solo funciona con `DEMO_DATA=true` y se niega si encuentra un estudio que no sea de la demo. Y al revés: fuera del modo demo, la app no arranca con los estudios de la demo.

## Variables de entorno

Están todas, explicadas, en [.env.example](.env.example). Los secretos viven solo en `.env`, que Git ignora, o en Easypanel. En producción son obligatorias `DATABASE_URL` y `DATA_KEYS`; de las demás que hacen falta con datos reales, el arranque avisa si no están.

## Documentación

**Para el negocio y su asesor**

- [Qué firma es y qué resiste una auditoría](docs/firma.md)
- [Láser: qué está claro y qué hay que preguntar](docs/laser.md)
- [Documentos legales](docs/legal/LEEME.md): contrato de encargado, registro de actividades, evaluación de impacto y protocolo de brechas

**Para ponerlo en marcha y cuidarlo**

- [Personalizarlo para un negocio](negocio/LEEME.md)
- [Despliegue en Easypanel](docs/despliegue.md), con la lista de lo que falta antes de usar datos reales
- [Alta, baja y exportación de estudios](docs/estudios.md)
- [Vigilancia, registro y avisos](docs/operacion.md)
- [Copias de seguridad y restauración](docs/copias.md)
- [Claves de cifrado](docs/claves.md)
- [Correos](docs/correos.md)
- [Sello de tiempo](docs/sello-de-tiempo.md)
- [Conservación y borrado de datos](docs/conservacion.md)

**Para programar**

- [Arquitectura y decisiones](docs/arquitectura.md)
- [Esquema de la base de datos](docs/esquema.md)
- [Reglas del proyecto](CLAUDE.md)

El estado de cada requisito está en Jira (proyecto AF) y en Confluence, «Documentación ANAX Firma».

## Licencias

El código no tiene licencia de uso público (`UNLICENSED`). Las letras Unbounded e Instrument Sans, en `public/fuentes/`, tienen la SIL Open Font License 1.1, incluida en la misma carpeta.

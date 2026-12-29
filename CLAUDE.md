# CLAUDE.md · ANAX Firma

Contexto permanente para Claude Code. Léelo antes de tocar nada. La arquitectura está en `docs/arquitectura.md`.

## Reglas del proyecto
- Interfaz, textos, comentarios y documentación **en español**.
- Datos de salud = categoría especial RGPD: minimizar, nunca en logs ni en URLs.
- Marketing y cumpleaños **solo** si `client.marketing === true`; casillas opcionales nunca premarcadas.
- Menores: tutor obligatorio; menores de 16, certificado de madurez.
- Escapar siempre el HTML generado (`esc()`); validar en el servidor aunque el navegador ya valide.
- Lo firmado no cambia nunca: la copia exacta, su huella, los PDF y los hechos solo se añaden (`store.addEvent`). La versión de los textos se
  calcula sola (`textsVersion`). Los de `src/domain/legacy.ts` son los de lo ya firmado antes de la 1.0: no se tocan.
- Lo que cambia de un negocio a otro va solo en `negocio/`. Cada negocio tiene su rama, `estudio/<negocio>`, y las mejoras van a `main`.
- El aspecto es el de ANAX en todos los negocios, que solo ponen detalles (color, logo, frase). El logo de ANAX sale siempre: panel, portada, formulario, cartel, correos y PDF.
- Una migración ya fusionada en `main` no se edita: se añade otra.
- Todo texto de `src/i18n` va en castellano y en catalán.
- Rutas y lógica solo usan `Store` y `PdfStorage`, nunca el almacenamiento concreto.
- Datos fijos de demo solo en `scripts/seed.ts`, y siempre ficticios.
- Nunca secretos, claves ni datos personales reales en el repositorio, Jira o Confluence.
- Cada requisito: rama `feat/...`, pruebas, PR con el CI en verde. Nada se fusiona sin el visto bueno de Abel.
- Antes de dar algo por terminado: `npm run check` y recorrer el flujo en el navegador
  (formulario → firma → comprobar → sesión → PDF → «Comprobar que no se ha cambiado»).

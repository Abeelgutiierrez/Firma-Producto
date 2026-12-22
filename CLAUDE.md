# CLAUDE.md · ANAX Firma

Contexto permanente para Claude Code. Léelo antes de tocar nada. La arquitectura está en `docs/arquitectura.md`.

## Reglas del proyecto
- Interfaz, textos, comentarios y documentación **en español**.
- Datos de salud = categoría especial RGPD: minimizar, nunca en logs ni en URLs.
- Marketing y cumpleaños **solo** si `client.marketing === true`; casillas opcionales nunca premarcadas.
- Menores: tutor obligatorio; menores de 16, certificado de madurez.
- Escapar siempre el HTML generado (`esc()`); validar en el servidor aunque el navegador ya valide.
- `evidence.signHash` nunca se recalcula: los cambios posteriores van al anexo. Si cambia un texto firmado, sube `CONSENT_VERSION`.
- Rutas y lógica solo usan `Store` y `PdfStorage`, nunca el almacenamiento concreto.
- Datos fijos de demo solo en `scripts/seed.ts`, y siempre ficticios.
- Nunca secretos, claves ni datos personales reales en el repositorio, Jira o Confluence.
- Cada requisito: rama `feat/...`, pruebas, PR con el CI en verde. Nada se fusiona sin el visto bueno de Abel.
- Antes de dar algo por terminado: `npm run check` y recorrer el flujo en el navegador
  (formulario → firma → panel → PDF → verificar integridad).

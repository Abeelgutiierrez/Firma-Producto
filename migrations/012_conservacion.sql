-- AF-25 · Constancia de cada borrado por plazo de conservación: qué tipo de dato, de qué estudio, cuántos y cuándo.
-- Sin datos personales ni identificadores de clientes. Se guarda sin plazo (es la prueba de que se cumple la política).
-- studio_ref (no studio_id): sin clave ajena ni obligatoria, para que la constancia sobreviva al borrado del estudio.
CREATE TABLE purge_log (
  id         bigserial PRIMARY KEY,
  at         timestamptz NOT NULL,
  studio_ref text,
  kind       text NOT NULL CHECK (kind IN ('consentimientos', 'pdfs', 'clientes', 'correos', 'accesos', 'caducados')),
  deleted    integer NOT NULL,
  policy     text NOT NULL
);
CREATE INDEX purge_log_at_idx ON purge_log (at DESC);

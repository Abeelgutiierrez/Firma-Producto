-- El resumen de «/anax»: qué ha fallado en el programa, para verlo sin abrir el registro del servidor.
-- Una fila por tipo de fallo y día. Sin el detalle, sin estudio y sin datos de nadie.
CREATE TABLE incidents (
  day      date NOT NULL,
  key      text NOT NULL,
  title    text NOT NULL,
  times    integer NOT NULL DEFAULT 1,
  last_at  timestamptz NOT NULL,
  PRIMARY KEY (day, key)
);

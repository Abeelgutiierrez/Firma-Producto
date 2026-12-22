-- AF-20 · Límite de intentos. Ventana fija por clave (p. ej. «login-ip:1.2.3.4»). En la base, para que
-- valga con varias instancias y sobreviva a reinicios. Las claves de correo se guardan con hash.
CREATE TABLE rate_limits (
  key           text PRIMARY KEY,
  window_start  timestamptz NOT NULL,
  hits          integer NOT NULL
);
CREATE INDEX rate_limits_window_idx ON rate_limits (window_start);

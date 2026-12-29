-- AF-45 · Una sola web para todos los negocios: ANAX da las cuentas desde «/anax».

-- Quién trabaja en ANAX. No son cuentas de un estudio y no pueden ver los datos de los clientes de ninguno.
CREATE TABLE anax_users (
  id              text PRIMARY KEY,
  email           text NOT NULL,
  name            text NOT NULL,
  salt            text NOT NULL,
  password_hash   text NOT NULL,
  password_until  timestamptz,
  active          boolean NOT NULL DEFAULT true,
  created_at      timestamptz NOT NULL
);
CREATE UNIQUE INDEX anax_users_email_idx ON anax_users (lower(email));

CREATE TABLE anax_sessions (
  id_hash     text PRIMARY KEY,
  user_id     text NOT NULL REFERENCES anax_users(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL,
  expires_at  timestamptz NOT NULL
);

-- Qué ha hecho ANAX en cada estudio. Se borra con el estudio.
CREATE TABLE anax_log (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  studio_id  text NOT NULL REFERENCES studios(id) ON DELETE CASCADE,
  user_id    text NOT NULL REFERENCES anax_users(id),
  action     text NOT NULL CHECK (action IN ('alta', 'acceso', 'contrato')),
  ip         text,
  at         timestamptz NOT NULL
);
CREATE INDEX anax_log_studio_idx ON anax_log (studio_id, at);

-- Contraseña provisional: hasta cuándo vale. Quien entra con ella tiene que cambiarla. NULL: es la suya.
ALTER TABLE studio_users ADD COLUMN password_until timestamptz;

-- Lo que antes se decidía por instalación y ahora decide cada estudio.
ALTER TABLE studios ADD COLUMN adults_only boolean NOT NULL DEFAULT false;
-- Qué versión de los textos ha aprobado el estudio (docs/legal/aprobacion-textos.md).
ALTER TABLE studios ADD COLUMN texts_approved text;

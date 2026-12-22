-- AF-15 · Felicitación de cumpleaños fiable con varias instancias.
-- Una fila por cliente y año: la clave primaria impide que dos instancias la envíen a la vez.
-- Cada intento suma uno; los errores se reintentan hasta un límite y quedan con su motivo.
CREATE TABLE birthday_sends (
  client_id        text NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  year             integer NOT NULL,
  studio_id        text NOT NULL REFERENCES studios(id) ON DELETE CASCADE,
  status           text NOT NULL CHECK (status IN ('pendiente', 'enviado', 'error')),
  attempts         integer NOT NULL DEFAULT 1,
  last_error       text,
  mail_id          text,
  claimed_at       timestamptz NOT NULL,
  updated_at       timestamptz NOT NULL,
  next_attempt_at  timestamptz,
  PRIMARY KEY (client_id, year)
);
CREATE INDEX birthday_sends_studio_idx ON birthday_sends (studio_id, year);

-- Estado de cada ejecución de las tareas programadas (no es de ningún estudio).
CREATE TABLE job_runs (
  id           bigserial PRIMARY KEY,
  job          text NOT NULL,
  started_at   timestamptz NOT NULL,
  finished_at  timestamptz,
  status       text NOT NULL CHECK (status IN ('en_curso', 'correcta', 'con_errores', 'fallida')),
  sent         integer NOT NULL DEFAULT 0,
  errors       integer NOT NULL DEFAULT 0,
  error        text
);
CREATE INDEX job_runs_job_started_idx ON job_runs (job, started_at DESC);

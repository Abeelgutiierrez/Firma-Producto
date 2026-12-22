-- AF-6 · Esquema inicial de ANAX Firma (Postgres 15 o superior).
-- Documentación: docs/esquema.md. Las migraciones no se editan una vez fusionadas: los cambios van en una nueva.

-- Estudios (clientes de ANAX). La contraseña del panel sigue aquí hasta que AF-17
-- la mueva a studio_users (una cuenta por persona).
CREATE TABLE studios (
  id             text PRIMARY KEY,
  slug           text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]+$'),
  name           text NOT NULL,
  color          text NOT NULL,
  services       text[] NOT NULL DEFAULT '{}',
  artists        text[] NOT NULL DEFAULT '{}',
  city           text NOT NULL DEFAULT '',
  address        text NOT NULL DEFAULT '',
  cif            text NOT NULL DEFAULT '',
  phone          text NOT NULL DEFAULT '',
  email          text NOT NULL DEFAULT '',
  logo           text,
  salt           text NOT NULL,
  password_hash  text NOT NULL,
  birthday       jsonb NOT NULL,
  created_at     timestamptz NOT NULL
);

-- Personas que entran al panel de un estudio (AF-17). Roles decididos: dueño y empleado.
CREATE TABLE studio_users (
  id             text PRIMARY KEY,
  studio_id      text NOT NULL REFERENCES studios(id) ON DELETE CASCADE,
  email          text NOT NULL,
  name           text NOT NULL,
  role           text NOT NULL CHECK (role IN ('dueño', 'empleado')),
  salt           text NOT NULL,
  password_hash  text NOT NULL,
  active         boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL,
  UNIQUE (studio_id, email)
);
CREATE INDEX studio_users_studio_idx ON studio_users (studio_id);

-- Clientes de cada estudio. El mismo DNI en dos estudios son dos clientes distintos.
CREATE TABLE clients (
  id             text PRIMARY KEY,
  studio_id      text NOT NULL REFERENCES studios(id) ON DELETE CASCADE,
  first_name     text NOT NULL,
  last_name      text NOT NULL,
  dni            text NOT NULL,
  birth_date     date NOT NULL,
  email          text NOT NULL DEFAULT '',
  phone          text NOT NULL DEFAULT '',
  address        text NOT NULL DEFAULT '',
  marketing      boolean NOT NULL DEFAULT false,
  marketing_at   timestamptz,
  created_at     timestamptz NOT NULL,
  updated_at     timestamptz NOT NULL,
  UNIQUE (studio_id, dni)
);
CREATE INDEX clients_studio_idx ON clients (studio_id);

-- Consentimientos firmados. Lo firmado (incluida la huella) no cambia nunca:
-- el disparador de abajo lo impide incluso desde fuera de la aplicación.
CREATE TABLE consents (
  id               text PRIMARY KEY,
  studio_id        text NOT NULL REFERENCES studios(id) ON DELETE CASCADE,
  client_id        text NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  created_at       timestamptz NOT NULL,
  service          text NOT NULL CHECK (service IN ('tatuaje', 'micropigmentacion', 'piercing')),
  zone             text NOT NULL,
  description      text NOT NULL DEFAULT '',
  artist           text NOT NULL DEFAULT '',
  age_at_signing   integer NOT NULL,
  checks           jsonb NOT NULL,
  minor            jsonb,
  signature        jsonb NOT NULL,
  tutor_signature  jsonb,
  public_token     text NOT NULL,
  -- Evidencias de la firma
  signed_at        timestamptz NOT NULL,
  ip               text NOT NULL,
  user_agent       text NOT NULL,
  consent_version  text NOT NULL,
  sign_hash        text NOT NULL CHECK (sign_hash ~ '^[0-9a-f]{64}$'),
  -- PDF vigente (cambia con cada anexo)
  pdf_version      integer NOT NULL DEFAULT 1,
  pdf_file         text NOT NULL,
  pdf_hash         text NOT NULL
);
CREATE INDEX consents_studio_created_idx ON consents (studio_id, created_at DESC);
CREATE INDEX consents_studio_client_idx ON consents (studio_id, client_id);

CREATE FUNCTION consents_signed_is_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(NEW.studio_id, NEW.client_id, NEW.created_at, NEW.service, NEW.zone, NEW.description, NEW.artist,
         NEW.age_at_signing, NEW.checks, NEW.minor, NEW.signature, NEW.tutor_signature, NEW.public_token,
         NEW.signed_at, NEW.ip, NEW.user_agent, NEW.consent_version, NEW.sign_hash)
     IS DISTINCT FROM
     ROW(OLD.studio_id, OLD.client_id, OLD.created_at, OLD.service, OLD.zone, OLD.description, OLD.artist,
         OLD.age_at_signing, OLD.checks, OLD.minor, OLD.signature, OLD.tutor_signature, OLD.public_token,
         OLD.signed_at, OLD.ip, OLD.user_agent, OLD.consent_version, OLD.sign_hash) THEN
    RAISE EXCEPTION 'Lo firmado no se puede modificar (consentimiento %)', OLD.id;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER consents_signed_is_immutable BEFORE UPDATE ON consents
  FOR EACH ROW EXECUTE FUNCTION consents_signed_is_immutable();

-- Datos de salud, separados para poder cifrarlos (AF-9). payload = JSON
-- {"answers": {...}, "notes": "..."}; con AF-9 pasa a ser texto cifrado.
CREATE TABLE consent_health (
  consent_id  text PRIMARY KEY REFERENCES consents(id) ON DELETE CASCADE,
  studio_id   text NOT NULL REFERENCES studios(id) ON DELETE CASCADE,
  payload     text NOT NULL
);
CREATE INDEX consent_health_studio_idx ON consent_health (studio_id);

-- Anexos de tintas y lotes. Cada guardado es una fila nueva ligada a la versión del PDF
-- que generó, así queda el historial. El vigente es el de mayor pdf_version.
CREATE TABLE consent_annexes (
  consent_id   text NOT NULL REFERENCES consents(id) ON DELETE CASCADE,
  pdf_version  integer NOT NULL,
  studio_id    text NOT NULL REFERENCES studios(id) ON DELETE CASCADE,
  inks         jsonb NOT NULL,
  needles      text NOT NULL DEFAULT '',
  notes        text NOT NULL DEFAULT '',
  applicator   text NOT NULL DEFAULT '',
  updated_at   timestamptz NOT NULL,
  pdf_hash     text NOT NULL,
  PRIMARY KEY (consent_id, pdf_version)
);
CREATE INDEX consent_annexes_studio_idx ON consent_annexes (studio_id);

-- Correos enviados o simulados.
CREATE TABLE mails (
  id           text PRIMARY KEY,
  studio_id    text NOT NULL REFERENCES studios(id) ON DELETE CASCADE,
  client_id    text NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  kind         text NOT NULL CHECK (kind IN ('cumpleaños')),
  manual       boolean NOT NULL DEFAULT false,
  recipient    text NOT NULL,
  subject      text NOT NULL,
  html         text NOT NULL,
  code         text NOT NULL DEFAULT '',
  valid_until  date,
  created_at   timestamptz NOT NULL,
  year         integer NOT NULL,
  status       text NOT NULL CHECK (status IN ('simulado', 'enviado', 'error')),
  error        text
);
CREATE INDEX mails_studio_created_idx ON mails (studio_id, created_at DESC);
CREATE INDEX mails_birthday_idx ON mails (client_id, year) WHERE kind = 'cumpleaños' AND NOT manual;

-- Sesiones del panel (AF-18). Solo se guarda el SHA-256 del identificador.
CREATE TABLE sessions (
  id_hash     text PRIMARY KEY,
  studio_id   text NOT NULL REFERENCES studios(id) ON DELETE CASCADE,
  user_id     text REFERENCES studio_users(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL,
  expires_at  timestamptz NOT NULL
);
CREATE INDEX sessions_studio_idx ON sessions (studio_id);
CREATE INDEX sessions_expires_idx ON sessions (expires_at);

-- Registro de accesos a datos personales (AF-22). Solo se añaden filas.
CREATE TABLE access_log (
  id          bigserial PRIMARY KEY,
  studio_id   text NOT NULL REFERENCES studios(id) ON DELETE CASCADE,
  user_id     text,
  action      text NOT NULL,
  target      text,
  ip          text,
  at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX access_log_studio_at_idx ON access_log (studio_id, at DESC);

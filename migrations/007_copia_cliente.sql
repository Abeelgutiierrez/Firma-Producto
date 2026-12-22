-- AF-16 · Copia del consentimiento al cliente por enlace con caducidad.
-- Cada envío crea un enlace propio: solo se guarda el SHA-256 del token (la URL no lleva el id del consentimiento
-- ni datos personales). Al reenviar desde el panel, los enlaces anteriores de ese consentimiento caducan.
CREATE TABLE copy_links (
  token_hash  text PRIMARY KEY,
  studio_id   text NOT NULL REFERENCES studios(id) ON DELETE CASCADE,
  consent_id  text NOT NULL REFERENCES consents(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL,
  expires_at  timestamptz NOT NULL
);
CREATE INDEX copy_links_studio_consent_idx ON copy_links (studio_id, consent_id);

-- Los correos de copia quedan ligados a su consentimiento (historial en el detalle).
ALTER TABLE mails ADD COLUMN consent_id text REFERENCES consents(id) ON DELETE CASCADE;
CREATE INDEX mails_consent_idx ON mails (consent_id) WHERE consent_id IS NOT NULL;

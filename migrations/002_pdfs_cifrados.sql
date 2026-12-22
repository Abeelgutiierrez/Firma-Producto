-- AF-10 · Los PDFs firmados se guardan cifrados (AES-256-GCM) en la base de datos, no en el disco del contenedor.
-- data = texto cifrado con las claves de DATA_KEYS (docs/claves.md). Solo el servidor lo lee.
CREATE TABLE consent_pdfs (
  name        text PRIMARY KEY,
  studio_id   text NOT NULL REFERENCES studios(id) ON DELETE CASCADE,
  -- Sin clave ajena: el PDF se guarda justo antes que el consentimiento. Se borra con su estudio (cascada) o por consent_id (AF-25).
  consent_id  text NOT NULL,
  data        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX consent_pdfs_studio_idx ON consent_pdfs (studio_id);
CREATE INDEX consent_pdfs_consent_idx ON consent_pdfs (consent_id);

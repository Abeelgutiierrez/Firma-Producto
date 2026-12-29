-- AF-34 · Plantilla 1.0: copia firmada íntegra, hechos encadenados, sesiones y justificantes, sello de tiempo,
-- ficha comprobada y servicios definidos en el perfil del negocio (negocio/perfil.ts). Documentación: docs/esquema.md.

-- Texto en minúsculas y sin acentos, para buscar. Con translate(), porque lower() solo conoce las letras acentuadas
-- si el idioma de la base lo permite, y eso depende de cómo se creó. Equivale a norm() de src/domain/util.ts.
CREATE FUNCTION firma_norm(t text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT lower(translate(t, 'ÁÀÄÂÃÅáàäâãåÉÈËÊéèëêÍÌÏÎíìïîÓÒÖÔÕóòöôõÚÙÜÛúùüûÑñÇç', 'AAAAAAaaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuNnCc'))
$$;

-- ── Estudios: lo que exige el justificante del servicio (Decret 90/2008, art. 5.3) ──────────────────────────────
ALTER TABLE studios ADD COLUMN legal_name text NOT NULL DEFAULT '';
ALTER TABLE studios ADD COLUMN authorization_no text NOT NULL DEFAULT '';

-- ── Clientes: idioma, documento comprobado y bloqueo (LOPDGDD, art. 32) ─────────────────────────────────────────
ALTER TABLE clients ADD COLUMN lang text NOT NULL DEFAULT 'es' CHECK (lang ~ '^[a-z]{2}$');
ALTER TABLE clients ADD COLUMN verified_at timestamptz;
ALTER TABLE clients ADD COLUMN blocked_at timestamptz;

-- ── Consentimientos ─────────────────────────────────────────────────────────────────────────────────────────────
DROP TRIGGER consents_signed_is_immutable ON consents;
DROP FUNCTION consents_signed_is_immutable();

ALTER TABLE consents DROP CONSTRAINT consents_service_check;
ALTER TABLE consents ADD CONSTRAINT consents_service_check CHECK (service ~ '^[a-z][a-z0-9_-]{1,39}$');
-- 1: firmado antes de la versión 1.0 (los datos están en estas columnas y en consent_health).
-- 2: todo lo firmado está en consent_records; aquí solo queda lo que hace falta para listar y buscar.
ALTER TABLE consents ADD COLUMN schema_version integer NOT NULL DEFAULT 1 CHECK (schema_version IN (1, 2));
ALTER TABLE consents ALTER COLUMN schema_version DROP DEFAULT;
ALTER TABLE consents ADD COLUMN status text NOT NULL DEFAULT 'pendiente'
  CHECK (status IN ('pendiente', 'aplazado', 'listo', 'en_curso', 'terminado', 'revocado', 'anulado'));
ALTER TABLE consents ADD COLUMN lang text NOT NULL DEFAULT 'es' CHECK (lang ~ '^[a-z]{2}$');
ALTER TABLE consents ADD COLUMN signer_name text NOT NULL DEFAULT '';
ALTER TABLE consents ADD COLUMN signer_document text NOT NULL DEFAULT '';
ALTER TABLE consents ADD COLUMN represented text CHECK (represented IN ('menor', 'apoyo'));
-- Huella del envío: si el móvil lo repite por un corte de conexión, no se crea otro consentimiento.
ALTER TABLE consents ADD COLUMN submission_key text;
CREATE UNIQUE INDEX consents_submission_idx ON consents (studio_id, submission_key) WHERE submission_key IS NOT NULL;
CREATE INDEX consents_studio_status_idx ON consents (studio_id, status, signed_at DESC);

UPDATE consents c SET signer_name = trim(k.first_name || ' ' || k.last_name), signer_document = k.dni
  FROM clients k WHERE k.id = c.client_id;
UPDATE consents SET represented = 'menor' WHERE minor IS NOT NULL;
-- Los de antes no tienen comprobación previa: quedan como hechos, o a falta de anotar los productos.
UPDATE consents c SET status = CASE
  WHEN c.service = 'piercing' OR EXISTS (SELECT 1 FROM consent_annexes a WHERE a.consent_id = c.id AND jsonb_array_length(a.inks) > 0) THEN 'terminado'
  ELSE 'listo' END;

-- ── PDF: de «el vigente» a documentos con su tipo y su huella, que no cambian ───────────────────────────────────
ALTER TABLE consent_pdfs ADD COLUMN kind text NOT NULL DEFAULT 'firmado' CHECK (kind IN ('firmado', 'sellado', 'justificante'));
ALTER TABLE consent_pdfs ALTER COLUMN kind DROP DEFAULT;
ALTER TABLE consent_pdfs ADD COLUMN session integer;
ALTER TABLE consent_pdfs ADD COLUMN version integer;
ALTER TABLE consent_pdfs ADD COLUMN sha256 text CHECK (sha256 ~ '^[0-9a-f]{64}$');
UPDATE consent_pdfs SET version = (regexp_match(name, '-v(\d+)\.pdf$'))[1]::integer;
UPDATE consent_pdfs p SET sha256 = a.pdf_hash FROM consent_annexes a
 WHERE a.consent_id = p.consent_id AND a.pdf_version = p.version AND a.pdf_hash ~ '^[0-9a-f]{64}$';
UPDATE consent_pdfs p SET sha256 = c.pdf_hash FROM consents c WHERE c.pdf_file = p.name AND c.pdf_hash ~ '^[0-9a-f]{64}$';

ALTER TABLE consents DROP COLUMN public_token, DROP COLUMN pdf_version, DROP COLUMN pdf_file, DROP COLUMN pdf_hash;
ALTER TABLE consents ALTER COLUMN signature DROP NOT NULL;
ALTER TABLE consents ALTER COLUMN ip SET DEFAULT '';
ALTER TABLE consents ALTER COLUMN user_agent SET DEFAULT '';

-- ── Copia íntegra de lo firmado. data = JSON canónico cifrado; su SHA-256 en claro es consents.sign_hash ────────
CREATE TABLE consent_records (
  consent_id  text PRIMARY KEY REFERENCES consents(id) ON DELETE CASCADE,
  studio_id   text NOT NULL REFERENCES studios(id) ON DELETE CASCADE,
  data        text NOT NULL
);
CREATE INDEX consent_records_studio_idx ON consent_records (studio_id);

-- ── Hechos posteriores a la firma. Cada fila lleva un código (HMAC) calculado con la anterior y con una clave que
--    no está en la base: si alguien cambia, quita o reordena una fila, la cadena deja de cuadrar. ────────────────
CREATE TABLE consent_events (
  consent_id  text NOT NULL REFERENCES consents(id) ON DELETE CASCADE,
  seq         integer NOT NULL CHECK (seq >= 1),
  studio_id   text NOT NULL REFERENCES studios(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('firmado', 'comprobado', 'aplazado', 'sesion', 'sellado', 'copia_enviada',
                                           'copia_descargada', 'revocado', 'anulado', 'imagenes_retiradas', 'reaccion', 'nota')),
  at          timestamptz NOT NULL,
  user_id     text,
  user_name   text NOT NULL DEFAULT '',
  data        text NOT NULL,
  prev_mac    text NOT NULL,
  mac         text NOT NULL,
  mac_key     text NOT NULL,
  PRIMARY KEY (consent_id, seq)
);
CREATE INDEX consent_events_studio_kind_idx ON consent_events (studio_id, kind, at DESC);

-- ── Sesiones realizadas: productos y lotes (en claro, para buscarlos) y el resto cifrado ────────────────────────
CREATE TABLE work_sessions (
  consent_id  text NOT NULL REFERENCES consents(id) ON DELETE CASCADE,
  session     integer NOT NULL CHECK (session >= 1),
  version     integer NOT NULL CHECK (version >= 1),
  studio_id   text NOT NULL REFERENCES studios(id) ON DELETE CASCADE,
  done_on     date NOT NULL,
  applicator  text NOT NULL DEFAULT '',
  products    jsonb NOT NULL DEFAULT '[]',
  data        text NOT NULL,
  document    text,
  created_at  timestamptz NOT NULL,
  created_by  text NOT NULL DEFAULT '',
  PRIMARY KEY (consent_id, session, version)
);
CREATE INDEX work_sessions_studio_idx ON work_sessions (studio_id, done_on DESC);

-- Los anexos de tintas pasan a ser las versiones de la primera sesión. data se queda en claro hasta que la app lo
-- cifra al arrancar (encryptPlainData). consent_annexes se conserva, sin uso, hasta comprobar la migración en producción.
INSERT INTO work_sessions (consent_id, session, version, studio_id, done_on, applicator, products, data, document, created_at, created_by)
SELECT a.consent_id, 1, row_number() OVER (PARTITION BY a.consent_id ORDER BY a.pdf_version), a.studio_id,
       (c.signed_at AT TIME ZONE 'Europe/Madrid')::date, a.applicator,
       COALESCE((SELECT jsonb_agg(jsonb_build_object('brand', i->>'brand', 'name', i->>'color', 'lot', i->>'lot',
                                                     'expiry', i->>'expiry', 'registration', i->>'aemps'))
                   FROM jsonb_array_elements(a.inks) i), '[]'::jsonb),
       jsonb_build_object('fields', CASE WHEN a.needles = '' THEN '[]'::jsonb ELSE
         jsonb_build_array(jsonb_build_object('clave', 'agujas', 'pregunta', 'Agujas o material', 'respuesta', a.needles)) END,
         'notes', a.notes)::text,
       NULL, a.updated_at, a.applicator
  FROM consent_annexes a JOIN consents c ON c.id = a.consent_id;

-- ── Sello de tiempo de cada consentimiento (AF-36): estado del envío a la autoridad de sellado ──────────────────
CREATE TABLE consent_stamps (
  consent_id       text PRIMARY KEY REFERENCES consents(id) ON DELETE CASCADE,
  studio_id        text NOT NULL REFERENCES studios(id) ON DELETE CASCADE,
  status           text NOT NULL CHECK (status IN ('pendiente', 'sellado', 'error')),
  attempts         integer NOT NULL DEFAULT 0,
  claimed_at       timestamptz,
  next_attempt_at  timestamptz,
  last_error       text,
  stamped_at       timestamptz,
  authority        text,
  updated_at       timestamptz NOT NULL
);
CREATE INDEX consent_stamps_pending_idx ON consent_stamps (next_attempt_at) WHERE status <> 'sellado';

-- ── Protecciones: lo firmado y su historial no se cambian ni se borran, tampoco desde fuera de la aplicación ─────
CREATE FUNCTION consents_signed_is_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- Todo menos el estado, que avanza con cada hecho.
  IF (to_jsonb(NEW) - 'status') IS DISTINCT FROM (to_jsonb(OLD) - 'status') THEN
    RAISE EXCEPTION 'Lo firmado no se puede modificar (consentimiento %)', OLD.id;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER consents_signed_is_immutable BEFORE UPDATE ON consents
  FOR EACH ROW EXECUTE FUNCTION consents_signed_is_immutable();

-- Dos excepciones, cada una con un ajuste que dura lo que dura su transacción: el borrado por plazo o por baja
-- (firma.purga_registro) y el cambio de clave (firma.cambio_clave), que solo puede tocar las columnas cifradas.
CREATE FUNCTION firma_solo_anadir() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  cifradas text[] := ARRAY['data', 'mac', 'prev_mac', 'mac_key'];
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('firma.purga_registro', true) = 'on' THEN
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' AND current_setting('firma.cambio_clave', true) = 'on'
     AND (to_jsonb(NEW) - cifradas) IS NOT DISTINCT FROM (to_jsonb(OLD) - cifradas) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION '%: solo se pueden añadir filas', TG_TABLE_NAME;
END $$;
CREATE TRIGGER consent_records_solo_anadir BEFORE UPDATE OR DELETE ON consent_records FOR EACH ROW EXECUTE FUNCTION firma_solo_anadir();
CREATE TRIGGER consent_events_solo_anadir BEFORE UPDATE OR DELETE ON consent_events FOR EACH ROW EXECUTE FUNCTION firma_solo_anadir();
CREATE TRIGGER work_sessions_solo_anadir BEFORE UPDATE OR DELETE ON work_sessions FOR EACH ROW EXECUTE FUNCTION firma_solo_anadir();
CREATE TRIGGER consent_pdfs_solo_anadir BEFORE UPDATE OR DELETE ON consent_pdfs FOR EACH ROW EXECUTE FUNCTION firma_solo_anadir();

-- ── Correos y registro de accesos: tipos nuevos ─────────────────────────────────────────────────────────────────
ALTER TABLE mails DROP CONSTRAINT mails_kind_check;
ALTER TABLE mails ADD CONSTRAINT mails_kind_check CHECK (kind IN ('cumpleaños', 'copia', 'justificante', 'recuperacion', 'invitacion'));
ALTER TABLE access_log DROP CONSTRAINT access_log_action_check;
ALTER TABLE access_log ADD CONSTRAINT access_log_action_check CHECK (action IN (
  'ver_consentimiento', 'ver_pdf', 'descargar_pdf', 'editar_anexo', 'verificar_integridad',
  'ver_cliente', 'enviar_correo', 'ver_correo', 'descarga_cliente',
  'cambiar_contrasena', 'restablecer_contrasena', 'baja_comercial',
  'comprobar', 'registrar_sesion', 'cambiar_estado', 'descargar_expediente', 'ver_registro', 'descargar_registro',
  'corregir_cliente', 'exportar_cliente', 'bloquear_cliente', 'suprimir_cliente'
));

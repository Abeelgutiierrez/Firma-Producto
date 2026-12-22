-- AF-19 · Recuperación de contraseña: enlaces de un solo uso que caducan en una hora.
-- Solo se guarda el SHA-256 del token. Usar uno invalida todos los pendientes de esa persona.
CREATE TABLE password_resets (
  token_hash  text PRIMARY KEY,
  studio_id   text NOT NULL REFERENCES studios(id) ON DELETE CASCADE,
  user_id     text NOT NULL REFERENCES studio_users(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL,
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz
);
CREATE INDEX password_resets_studio_user_idx ON password_resets (studio_id, user_id);

-- Los cambios de contraseña quedan en el registro de accesos.
ALTER TABLE access_log DROP CONSTRAINT access_log_action_check;
ALTER TABLE access_log ADD CONSTRAINT access_log_action_check CHECK (action IN (
  'ver_consentimiento', 'ver_pdf', 'descargar_pdf', 'editar_anexo', 'verificar_integridad',
  'ver_cliente', 'enviar_correo', 'ver_correo', 'descarga_cliente',
  'cambiar_contrasena', 'restablecer_contrasena'
));

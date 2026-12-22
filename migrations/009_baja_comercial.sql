-- AF-14 · Baja de las comunicaciones comerciales con un clic.
-- Se guarda de dónde salió el último cambio del permiso (la fecha ya está en marketing_at).
ALTER TABLE clients ADD COLUMN marketing_source text
  CHECK (marketing_source IN ('formulario', 'enlace', 'cabecera', 'panel'));
UPDATE clients SET marketing_source = 'formulario' WHERE marketing_at IS NOT NULL;

-- Las bajas quedan también en el registro de accesos.
ALTER TABLE access_log DROP CONSTRAINT access_log_action_check;
ALTER TABLE access_log ADD CONSTRAINT access_log_action_check CHECK (action IN (
  'ver_consentimiento', 'ver_pdf', 'descargar_pdf', 'editar_anexo', 'verificar_integridad',
  'ver_cliente', 'enviar_correo', 'ver_correo', 'descarga_cliente',
  'cambiar_contrasena', 'restablecer_contrasena', 'baja_comercial'
));

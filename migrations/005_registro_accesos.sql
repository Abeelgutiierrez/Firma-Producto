-- AF-22 · Registro de accesos: solo se añaden filas. Nadie puede editarlas, y borrarlas solo es posible
-- en la purga por plazo de conservación (AF-25), que activa firma.purga_registro en su transacción.
ALTER TABLE access_log ADD CONSTRAINT access_log_action_check CHECK (action IN (
  'ver_consentimiento', 'ver_pdf', 'descargar_pdf', 'editar_anexo', 'verificar_integridad',
  'ver_cliente', 'enviar_correo', 'ver_correo', 'descarga_cliente'
));
CREATE INDEX access_log_target_idx ON access_log (studio_id, target, at DESC);

CREATE FUNCTION access_log_append_only() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('firma.purga_registro', true) = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'access_log: el registro de accesos solo admite añadir entradas';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER access_log_append_only
  BEFORE UPDATE OR DELETE ON access_log
  FOR EACH ROW EXECUTE FUNCTION access_log_append_only();

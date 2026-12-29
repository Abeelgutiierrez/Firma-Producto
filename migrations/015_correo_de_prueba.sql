-- El correo de prueba que se manda el dueño desde «Correos», para ver si llegan (AF-12).
ALTER TABLE mails DROP CONSTRAINT mails_kind_check;
ALTER TABLE mails ADD CONSTRAINT mails_kind_check CHECK (kind IN ('cumpleaños', 'copia', 'justificante', 'recuperacion', 'invitacion', 'prueba'));

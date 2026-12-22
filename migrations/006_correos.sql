-- AF-12 · Todos los correos pasan por un único envío y quedan en `mails`: además de las felicitaciones,
-- la copia al cliente (AF-16), la recuperación de contraseña (AF-19) y la invitación de usuarios.
-- Estos dos últimos no van dirigidos a un cliente, así que client_id pasa a ser opcional.
ALTER TABLE mails ALTER COLUMN client_id DROP NOT NULL;
ALTER TABLE mails DROP CONSTRAINT mails_kind_check;
ALTER TABLE mails ADD CONSTRAINT mails_kind_check CHECK (kind IN ('cumpleaños', 'copia', 'recuperacion', 'invitacion'));

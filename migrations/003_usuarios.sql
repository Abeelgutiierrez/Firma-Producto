-- AF-17 · Cuentas por persona. La contraseña única de cada estudio pasa a ser la de su primer usuario (dueño)
-- y desaparece de la tabla de estudios. Se entra con correo y contraseña: el correo es único en todo el sistema.
INSERT INTO studio_users (id, studio_id, email, name, role, salt, password_hash, active, created_at)
SELECT 'us_' || substr(md5(s.id), 1, 12), s.id,
       lower(COALESCE(NULLIF(s.email, ''), s.slug || '@sin-correo.invalid')),
       'Dueño', 'dueño', s.salt, s.password_hash, true, s.created_at
  FROM studios s;

ALTER TABLE studios DROP COLUMN salt, DROP COLUMN password_hash;

CREATE UNIQUE INDEX studio_users_email_idx ON studio_users (lower(email));

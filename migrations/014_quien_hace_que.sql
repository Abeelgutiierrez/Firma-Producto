-- Qué servicios hace cada profesional del estudio (AF-40): {"Nombre Apellidos": ["tatuaje", "piercing"]}.
-- Quien no aparece los hace todos, como hasta ahora.
ALTER TABLE studios ADD COLUMN artist_services jsonb NOT NULL DEFAULT '{}';

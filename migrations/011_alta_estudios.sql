-- AF-32 · Alta y baja de estudios por ANAX.
-- Un estudio nuevo queda «pendiente» hasta registrar la aceptación del contrato de encargado del
-- tratamiento (AF-24) con su versión. Los existentes (demo) quedan activos. «baja»: cerrado, a la espera
-- de devolver los datos y borrarlos (docs/estudios.md).
ALTER TABLE studios ADD COLUMN status text NOT NULL DEFAULT 'activo'
  CHECK (status IN ('pendiente', 'activo', 'baja'));
ALTER TABLE studios ADD COLUMN dpa_version text;
ALTER TABLE studios ADD COLUMN dpa_accepted_at timestamptz;
ALTER TABLE studios ADD COLUMN dpa_accepted_by text;
ALTER TABLE studios ADD COLUMN closed_at timestamptz;
-- La regla «activo solo con contrato registrado» la aplica activateStudio(): los estudios de la demo no tienen contrato.

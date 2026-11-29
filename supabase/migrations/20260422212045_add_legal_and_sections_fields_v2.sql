ALTER TABLE inventario 
ADD COLUMN IF NOT EXISTS lote TEXT,
ADD COLUMN IF NOT EXISTS registro_invima TEXT,
ADD COLUMN IF NOT EXISTS seccion TEXT;

COMMENT ON COLUMN inventario.seccion IS 'Sección terapéutica: Analgésicos, Fitoterapéuticos, etc.';

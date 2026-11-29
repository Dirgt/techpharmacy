ALTER TABLE inventario ADD COLUMN IF NOT EXISTS ubicacion TEXT;
COMMENT ON COLUMN inventario.ubicacion IS 'Ubicación física o módulo en la droguería';
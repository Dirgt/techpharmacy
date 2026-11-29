ALTER TABLE inventario 
ADD COLUMN IF NOT EXISTS margen_blister NUMERIC DEFAULT 0,
ADD COLUMN IF NOT EXISTS margen_unidad NUMERIC DEFAULT 0;

COMMENT ON COLUMN inventario.margen_blister IS 'Margen de ganancia específico para venta por blíster';
COMMENT ON COLUMN inventario.margen_unidad IS 'Margen de ganancia específico para venta por unidad individual';
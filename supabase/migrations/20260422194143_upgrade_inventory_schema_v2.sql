-- Renombrar precio_costo a precio_caja para claridad
ALTER TABLE inventario RENAME COLUMN precio_costo TO precio_caja;

-- Añadir los campos de costo faltantes
ALTER TABLE inventario ADD COLUMN IF NOT EXISTS precio_blister NUMERIC DEFAULT 0;
ALTER TABLE inventario ADD COLUMN IF NOT EXISTS precio_unidad NUMERIC DEFAULT 0;

-- Crear una vista para facilitar el acceso a datos combinados
CREATE OR REPLACE VIEW vista_inventario_completo AS
SELECT 
    i.id as inventario_id,
    p.id as producto_id,
    p.codigo,
    p.nombre as nombre_producto,
    l.nombre as laboratorio,
    l.id as laboratorio_id,
    i.cajas,
    i.blisters,
    i.unidades,
    i.precio_caja,
    i.precio_blister,
    i.precio_unidad,
    i.porcentaje_ganancia,
    i.fecha_vencimiento,
    i.updated_at,
    prof.full_name as actualizado_por
FROM inventario i
JOIN productos p ON i.producto_id = p.id
LEFT JOIN laboratorios l ON p.laboratorio_id = l.id
LEFT JOIN profiles prof ON i.usuario_id = prof.id;
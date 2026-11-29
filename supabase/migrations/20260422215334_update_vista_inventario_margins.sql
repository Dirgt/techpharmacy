DROP VIEW IF EXISTS vista_inventario_completo;

CREATE VIEW vista_inventario_completo AS
 SELECT i.id AS inventario_id,
    p.id AS producto_id,
    p.codigo,
    p.nombre AS nombre_producto,
    l.nombre AS laboratorio,
    l.id AS laboratorio_id,
    i.cajas,
    i.blisters,
    i.unidades,
    i.precio_caja,
    i.precio_blister,
    i.precio_unidad,
    i.porcentaje_ganancia AS margen_caja,
    i.margen_blister,
    i.margen_unidad,
    i.fecha_vencimiento,
    i.lote,
    i.registro_invima,
    i.seccion,
    i.ubicacion,
    i.updated_at,
    prof.full_name AS actualizado_por
   FROM inventario i
     JOIN productos p ON i.producto_id = p.id
     LEFT JOIN laboratorios l ON p.laboratorio_id = l.id
     LEFT JOIN profiles prof ON i.usuario_id = prof.id;

-- =============================================
-- CLIENTES: campos de negocio para distribuidoras
-- =============================================
ALTER TABLE clientes
  ADD COLUMN IF NOT EXISTS condicion_pago_default INTEGER DEFAULT 0,  -- 0=Contado, 30, 60, 90 días
  ADD COLUMN IF NOT EXISTS descuento_default       NUMERIC(5,2) DEFAULT 0, -- % descuento habitual
  ADD COLUMN IF NOT EXISTS iva_default             NUMERIC(5,2) DEFAULT 0; -- % IVA habitual

-- =============================================
-- FACTURAS: campos para crédito, descuento, IVA
-- =============================================
ALTER TABLE facturas
  ADD COLUMN IF NOT EXISTS tipo_venta          TEXT DEFAULT 'contado',       -- contado | credito
  ADD COLUMN IF NOT EXISTS condicion_pago_dias INTEGER DEFAULT 0,            -- días de plazo
  ADD COLUMN IF NOT EXISTS fecha_vencimiento   DATE,                         -- fecha límite con descuento
  ADD COLUMN IF NOT EXISTS orden_compra        TEXT,                         -- Nro. OC del cliente
  ADD COLUMN IF NOT EXISTS subtotal_bruto      NUMERIC(12,2) DEFAULT 0,      -- antes de descuento
  ADD COLUMN IF NOT EXISTS descuento_porcentaje NUMERIC(5,2) DEFAULT 0,      -- % descuento aplicado
  ADD COLUMN IF NOT EXISTS descuento_monto     NUMERIC(12,2) DEFAULT 0,      -- $ descuento
  ADD COLUMN IF NOT EXISTS iva_porcentaje      NUMERIC(5,2) DEFAULT 0,       -- % IVA
  ADD COLUMN IF NOT EXISTS iva_total           NUMERIC(12,2) DEFAULT 0,      -- $ IVA
  ADD COLUMN IF NOT EXISTS estado_pago         TEXT DEFAULT 'pagado';        -- pagado|pendiente|vencido

-- Índice para consultas de cartera
CREATE INDEX IF NOT EXISTS idx_facturas_estado_pago   ON facturas (estado_pago);
CREATE INDEX IF NOT EXISTS idx_facturas_fecha_venc    ON facturas (fecha_vencimiento);
CREATE INDEX IF NOT EXISTS idx_facturas_tipo_venta    ON facturas (tipo_venta);

-- Vista de cartera (cuentas por cobrar)
CREATE OR REPLACE VIEW vista_cartera AS
SELECT 
  f.id,
  f.numero,
  f.created_at,
  f.fecha_vencimiento,
  f.tipo_venta,
  f.condicion_pago_dias,
  f.orden_compra,
  f.subtotal_bruto,
  f.descuento_porcentaje,
  f.descuento_monto,
  f.iva_total,
  f.total                                             AS total_con_descuento,
  ROUND(f.subtotal_bruto * (1 + f.iva_porcentaje/100), 2) AS total_sin_descuento,
  f.estado_pago,
  f.metodo_pago,
  f.cliente_nombre,
  f.cliente_documento,
  p.full_name                                         AS vendedor,
  CASE 
    WHEN f.fecha_vencimiento IS NULL THEN 'contado'
    WHEN f.fecha_vencimiento >= CURRENT_DATE THEN 'vigente'
    WHEN f.fecha_vencimiento < CURRENT_DATE THEN 'vencido'
  END AS estado_plazo,
  (f.fecha_vencimiento - CURRENT_DATE)               AS dias_restantes
FROM facturas f
LEFT JOIN profiles p ON f.vendedor_id = p.id
WHERE f.tipo_venta = 'credito';

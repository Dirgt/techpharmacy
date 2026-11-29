-- ============================================================================
-- Optimización integral de rendimiento PostgreSQL / PostgREST:
-- 1. Crear los 19 índices de llaves foráneas faltantes + índices de caja y detalle
-- 2. RPC unificado pos_estado_caja(uuid) para bajar de 12 peticiones HTTP a 1 en POS
-- ============================================================================

-- Índices de cobertura sobre llaves foráneas y lecturas críticas de sesión
CREATE INDEX IF NOT EXISTS idx_api_keys_created_by ON public.api_keys (created_by);
CREATE INDEX IF NOT EXISTS idx_caja_sesiones_abierto_por ON public.caja_sesiones (abierto_por);
CREATE INDEX IF NOT EXISTS idx_caja_sesiones_cerrado_por ON public.caja_sesiones (cerrado_por);
CREATE INDEX IF NOT EXISTS idx_caja_sesiones_tenant_estado_apertura
  ON public.caja_sesiones (drogueria_id, estado, fecha_apertura DESC);
CREATE INDEX IF NOT EXISTS idx_compras_proveedor_id ON public.compras (proveedor_id);
CREATE INDEX IF NOT EXISTS idx_cronogramas_creado_por ON public.cronogramas (creado_por);
CREATE INDEX IF NOT EXISTS idx_cronogramas_usuario_id ON public.cronogramas (usuario_id);
CREATE INDEX IF NOT EXISTS idx_devoluciones_registrado_por ON public.devoluciones (registrado_por);
CREATE INDEX IF NOT EXISTS idx_devoluciones_proveedor_created_by ON public.devoluciones_proveedor (created_by);
CREATE INDEX IF NOT EXISTS idx_devoluciones_proveedor_inventario_id ON public.devoluciones_proveedor (inventario_id);
CREATE INDEX IF NOT EXISTS idx_devoluciones_proveedor_lote_id ON public.devoluciones_proveedor (lote_id);
CREATE INDEX IF NOT EXISTS idx_devoluciones_proveedor_producto_id ON public.devoluciones_proveedor (producto_id);
CREATE INDEX IF NOT EXISTS idx_devoluciones_proveedor_resuelta_por ON public.devoluciones_proveedor (resuelta_por);
CREATE INDEX IF NOT EXISTS idx_factura_abonos_registrado_por ON public.factura_abonos (registrado_por);
CREATE INDEX IF NOT EXISTS idx_factura_detalles_drogueria_id ON public.factura_detalles (drogueria_id);
CREATE INDEX IF NOT EXISTS idx_factura_detalles_factura_id ON public.factura_detalles (factura_id);
CREATE INDEX IF NOT EXISTS idx_facturas_anulada_por ON public.facturas (anulada_por);
CREATE INDEX IF NOT EXISTS idx_facturas_vendedor_id ON public.facturas (vendedor_id);
CREATE INDEX IF NOT EXISTS idx_inventario_usuario_id ON public.inventario (usuario_id);
CREATE INDEX IF NOT EXISTS idx_logs_actividad_usuario_id ON public.logs_actividad (usuario_id);
CREATE INDEX IF NOT EXISTS idx_registros_ambientales_registrado_por ON public.registros_ambientales (registrado_por);

-- RPC unificado del mostrador POS: devuelve ventas de la sesión, gastos, compras en efectivo,
-- abonos, devoluciones y cartera pendiente en 1 sola llamada (SECURITY INVOKER, respeta RLS).
CREATE OR REPLACE FUNCTION public.pos_estado_caja(p_caja_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  v_tenant uuid := public.get_current_drogueria_id();
  v_ventas jsonb := '[]'::jsonb;
  v_gastos jsonb := '[]'::jsonb;
  v_compras jsonb := '[]'::jsonb;
  v_abonos jsonb := '[]'::jsonb;
  v_devoluciones jsonb := '[]'::jsonb;
  v_cartera jsonb := '[]'::jsonb;
BEGIN
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'Cuenta inactiva o sin droguería';
  END IF;

  IF p_caja_id IS NOT NULL THEN
    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'id', f.id,
          'numero', f.numero,
          'created_at', f.created_at,
          'cliente_nombre', f.cliente_nombre,
          'cliente_documento', f.cliente_documento,
          'tipo_venta', f.tipo_venta,
          'metodo_pago', f.metodo_pago,
          'estado_pago', f.estado_pago,
          'total', f.total,
          'subtotal_bruto', f.subtotal_bruto,
          'descuento_porcentaje', f.descuento_porcentaje,
          'descuento_monto', f.descuento_monto,
          'iva_total', f.iva_total,
          'pago_efectivo', f.pago_efectivo,
          'pago_tarjeta', f.pago_tarjeta,
          'pago_transferencia', f.pago_transferencia,
          'monto_abonado', f.monto_abonado,
          'total_devuelto', f.total_devuelto,
          'motivo_anulacion', f.motivo_anulacion,
          'fecha_vencimiento', f.fecha_vencimiento,
          'orden_compra', f.orden_compra,
          'condicion_pago_dias', f.condicion_pago_dias,
          'vendedor', CASE
            WHEN pv.id IS NOT NULL THEN jsonb_build_object('full_name', pv.full_name, 'role', pv.role)
            ELSE NULL
          END,
          'detalles', COALESCE(det.arr, '[]'::jsonb)
        )
        ORDER BY f.created_at DESC, f.id DESC
      ),
      '[]'::jsonb
    )
    INTO v_ventas
    FROM public.facturas f
    LEFT JOIN public.profiles pv ON pv.id = f.vendedor_id
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', d.id,
          'producto_id', d.producto_id,
          'cantidad_cajas', d.cantidad_cajas,
          'cantidad_blisters', d.cantidad_blisters,
          'cantidad_unidades', d.cantidad_unidades,
          'precio_unitario', d.precio_unitario,
          'iva_porcentaje', d.iva_porcentaje,
          'iva_monto', d.iva_monto,
          'precios', d.precios,
          'producto', CASE
            WHEN pr.id IS NOT NULL THEN jsonb_build_object('nombre', pr.nombre, 'codigo', pr.codigo)
            ELSE NULL
          END
        )
        ORDER BY d.id ASC
      ) AS arr
      FROM public.factura_detalles d
      LEFT JOIN public.productos pr ON pr.id = d.producto_id
      WHERE d.factura_id = f.id
        AND d.drogueria_id = v_tenant
    ) det ON TRUE
    WHERE f.drogueria_id = v_tenant
      AND f.caja_sesion_id = p_caja_id;

    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'id', g.id,
          'concepto', g.concepto,
          'monto', g.monto,
          'tipo', g.tipo,
          'comprobante', g.comprobante,
          'created_at', g.created_at
        )
        ORDER BY g.created_at DESC
      ),
      '[]'::jsonb
    )
    INTO v_gastos
    FROM public.gastos g
    WHERE g.drogueria_id = v_tenant
      AND g.caja_sesion_id = p_caja_id;

    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'id', c.id,
          'numero_factura', c.numero_factura,
          'total', c.total,
          'created_at', c.created_at
        )
      ),
      '[]'::jsonb
    )
    INTO v_compras
    FROM public.compras c
    WHERE c.drogueria_id = v_tenant
      AND c.caja_sesion_id = p_caja_id
      AND c.estado_pago = 'pagado'
      AND c.metodo_pago = 'efectivo';

    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'id', fa.id,
          'factura_id', fa.factura_id,
          'monto', fa.monto,
          'metodo_pago', fa.metodo_pago,
          'created_at', fa.created_at,
          'factura', jsonb_build_object('estado_pago', f.estado_pago)
        )
      ),
      '[]'::jsonb
    )
    INTO v_abonos
    FROM public.factura_abonos fa
    JOIN public.facturas f ON f.id = fa.factura_id
    WHERE fa.drogueria_id = v_tenant
      AND fa.caja_sesion_id = p_caja_id
      AND fa.metodo_pago = 'efectivo'
      AND f.estado_pago <> 'anulada';

    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'id', dv.id,
          'factura_id', dv.factura_id,
          'total', dv.total,
          'reembolso', dv.reembolso,
          'metodo_reembolso', dv.metodo_reembolso,
          'abono_credito', dv.abono_credito,
          'motivo', dv.motivo,
          'created_at', dv.created_at
        )
        ORDER BY dv.created_at DESC
      ),
      '[]'::jsonb
    )
    INTO v_devoluciones
    FROM public.devoluciones dv
    WHERE dv.drogueria_id = v_tenant
      AND dv.caja_sesion_id = p_caja_id;
  END IF;

  SELECT COALESCE(
    jsonb_agg(to_jsonb(vc) ORDER BY vc.fecha_vencimiento ASC NULLS LAST, vc.id ASC),
    '[]'::jsonb
  )
  INTO v_cartera
  FROM public.vista_cartera vc
  WHERE vc.estado_pago = 'pendiente';

  RETURN jsonb_build_object(
    'ventas', v_ventas,
    'gastos', v_gastos,
    'comprasEfectivo', v_compras,
    'abonosEfectivo', v_abonos,
    'devoluciones', v_devoluciones,
    'cartera', v_cartera
  );
END;
$$;

REVOKE ALL ON FUNCTION public.pos_estado_caja(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pos_estado_caja(uuid) TO authenticated, service_role;

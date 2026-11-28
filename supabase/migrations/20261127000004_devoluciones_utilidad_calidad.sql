-- Fase 2: devoluciones parciales, ganancia real, planilla de temperatura y humedad
-- (Resolución 1403 de 2007), devoluciones a proveedor y datos de "primeros pasos".
-- Todo se calcula en la base y viaja agregado: no aumenta el tráfico del navegador.

-- 1. Venta: precio de cada presentación y costo de la línea al momento de vender.
-- Con ellos una devolución parcial reintegra el valor exacto cobrado y la ganancia
-- usa el costo real de los lotes consumidos.
ALTER TABLE public.factura_detalles
  ADD COLUMN IF NOT EXISTS precios jsonb,
  ADD COLUMN IF NOT EXISTS costo numeric;
COMMENT ON COLUMN public.factura_detalles.precios IS
  'Precio de venta por presentación antes de descuento e IVA: {"c": caja, "b": blíster, "u": unidad}. Solo las presentaciones vendidas.';
COMMENT ON COLUMN public.factura_detalles.costo IS
  'Costo de la línea al vender (unidades de cada lote por el costo de su caja). NULL en ventas anteriores: se estima.';

ALTER TABLE public.facturas
  ADD COLUMN IF NOT EXISTS total_devuelto numeric NOT NULL DEFAULT 0;
ALTER TABLE public.facturas DROP CONSTRAINT IF EXISTS facturas_total_devuelto_check;
ALTER TABLE public.facturas
  ADD CONSTRAINT facturas_total_devuelto_check CHECK (total_devuelto >= 0);

-- 2. Devoluciones de clientes. items: [{"d": detalle, "p": producto, "c", "b", "u":
-- cantidades, "neto", "iva", "costo", "lotes": [{"l": lote, "u": unidades reintegradas}]}].
CREATE TABLE IF NOT EXISTS public.devoluciones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  drogueria_id uuid NOT NULL REFERENCES public.droguerias(id) ON DELETE CASCADE,
  factura_id uuid NOT NULL REFERENCES public.facturas(id) ON DELETE CASCADE,
  caja_sesion_id uuid REFERENCES public.caja_sesiones(id) ON DELETE SET NULL,
  total numeric NOT NULL CHECK (total >= 0),
  neto numeric NOT NULL CHECK (neto >= 0),
  iva numeric NOT NULL CHECK (iva >= 0),
  costo numeric NOT NULL DEFAULT 0 CHECK (costo >= 0),
  abono_credito numeric NOT NULL DEFAULT 0 CHECK (abono_credito >= 0),
  reembolso numeric NOT NULL DEFAULT 0 CHECK (reembolso >= 0),
  metodo_reembolso text CHECK (metodo_reembolso IN ('efectivo', 'tarjeta', 'transferencia')),
  reintegrado boolean NOT NULL DEFAULT true,
  estimado boolean NOT NULL DEFAULT false,
  motivo text NOT NULL CHECK (length(motivo) BETWEEN 3 AND 300),
  items jsonb NOT NULL CHECK (jsonb_typeof(items) = 'array'),
  registrado_por uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT devoluciones_reparto_check CHECK (abono_credito + reembolso = total)
);
CREATE INDEX IF NOT EXISTS idx_devoluciones_factura ON public.devoluciones (factura_id);
CREATE INDEX IF NOT EXISTS idx_devoluciones_tenant_fecha ON public.devoluciones (drogueria_id, created_at);
CREATE INDEX IF NOT EXISTS idx_devoluciones_caja
  ON public.devoluciones (caja_sesion_id) WHERE caja_sesion_id IS NOT NULL;

-- Solo lectura para la sede; se escribe únicamente con devolver_items_tx.
ALTER TABLE public.devoluciones ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS devoluciones_select_tenant ON public.devoluciones;
CREATE POLICY devoluciones_select_tenant ON public.devoluciones
  FOR SELECT TO authenticated
  USING (drogueria_id = (SELECT public.get_current_drogueria_id()));
REVOKE ALL ON public.devoluciones FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.devoluciones TO authenticated;
GRANT ALL ON public.devoluciones TO service_role;

-- Una venta con devoluciones no se anula: el stock y el dinero ya devueltos se
-- duplicarían. Lo que falta se revierte devolviendo los productos restantes.
CREATE OR REPLACE FUNCTION public.bloquear_anulacion_con_devoluciones()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.estado_pago = 'anulada' AND OLD.estado_pago IS DISTINCT FROM 'anulada'
     AND COALESCE(OLD.total_devuelto, 0) > 0 THEN
    RAISE EXCEPTION 'Esta venta tiene devoluciones y no se puede anular. Devuelve los productos restantes con "Devolver productos".';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.bloquear_anulacion_con_devoluciones() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_facturas_bloquear_anulacion ON public.facturas;
CREATE TRIGGER trg_facturas_bloquear_anulacion
  BEFORE UPDATE OF estado_pago ON public.facturas
  FOR EACH ROW EXECUTE FUNCTION public.bloquear_anulacion_con_devoluciones();

-- 3. Venta V2: idéntica a la de 20261127000002 y además guarda en cada línea el
-- precio por presentación (precios) y el costo de los lotes consumidos (costo).
CREATE OR REPLACE FUNCTION public.crear_factura_v2_tx(
  p_cliente_nombre text,
  p_cliente_documento text,
  p_metodo_pago text,
  p_tipo_venta text,
  p_condicion_pago_dias integer,
  p_orden_compra text,
  p_descuento_porcentaje numeric,
  p_vendedor_id uuid,
  p_caja_sesion_id uuid,
  p_items public.factura_item_input[],
  p_pago_efectivo numeric DEFAULT NULL,
  p_pago_tarjeta numeric DEFAULT NULL,
  p_pago_transferencia numeric DEFAULT NULL,
  -- Total que vio el cajero. Si difiere del real en más de $1 (catálogo local
  -- desactualizado), la venta no se registra.
  p_total_cliente numeric DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_profile record;
  v_tenant record;
  v_today date := (now() AT TIME ZONE 'America/Bogota')::date;
  v_discount numeric := COALESCE(p_descuento_porcentaje, 0);
  v_nombre text := COALESCE(NULLIF(trim(COALESCE(p_cliente_nombre, '')), ''), 'Consumidor Final');
  v_documento text := NULLIF(trim(COALESCE(p_cliente_documento, '')), '');
  v_orden text := NULLIF(trim(COALESCE(p_orden_compra, '')), '');
  v_plazo integer := CASE WHEN p_tipo_venta = 'credito' THEN COALESCE(p_condicion_pago_dias, 0) ELSE 0 END;
  v_item public.factura_item_input;
  v_product_ids uuid[];
  v_seller_id uuid;
  v_numero integer;
  v_factura_id uuid;
  v_inv record;
  v_ids uuid[];
  v_c integer[];
  v_b integer[];
  v_u integer[];
  v_k numeric[];
  v_c0 integer[];
  v_b0 integer[];
  v_u0 integer[];
  v_tc integer[];
  v_tb integer[];
  v_n integer;
  k integer;
  v_bpc integer;
  v_upb integer;
  v_rc integer;
  v_rb integer;
  v_ru integer;
  v_rem integer;
  v_take integer;
  v_open integer;
  v_need integer;
  v_avail_c bigint;
  v_avail_b bigint;
  v_avail_u bigint;
  v_expired bigint;
  v_unidades bigint;
  v_unidades_linea bigint;
  v_consumo jsonb;
  v_tasa numeric;
  v_base numeric;
  v_neto numeric;
  v_iva_linea numeric;
  v_pc numeric;
  v_pb numeric;
  v_pu numeric;
  v_costo_caja numeric;
  v_costo_linea numeric;
  d_producto uuid[] := '{}';
  d_cajas integer[] := '{}';
  d_blisters integer[] := '{}';
  d_unidades integer[] := '{}';
  d_precio numeric[] := '{}';
  d_tasa numeric[] := '{}';
  d_iva numeric[] := '{}';
  d_lotes jsonb[] := '{}';
  d_precios jsonb[] := '{}';
  d_costo numeric[] := '{}';
  v_tasas numeric[] := '{}';
  v_bruto numeric := 0;
  v_neto_total numeric := 0;
  v_iva numeric := 0;
  v_total numeric := 0;
  v_metodo text;
  v_pe numeric := 0;
  v_pt numeric := 0;
  v_ptr numeric := 0;
  v_active integer := 0;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Usuario no autenticado'; END IF;

  SELECT id, role, status, drogueria_id INTO v_profile FROM public.profiles WHERE id = v_user_id;
  IF NOT FOUND OR v_profile.status IS DISTINCT FROM 'activo' OR v_profile.drogueria_id IS NULL THEN
    RAISE EXCEPTION 'Cuenta inactiva o sin droguería';
  END IF;

  SELECT estado, fecha_vencimiento, descuento_max_vendedor INTO v_tenant
  FROM public.droguerias WHERE id = v_profile.drogueria_id;
  IF v_profile.role IS DISTINCT FROM 'superadmin'
     AND (v_tenant.estado = 'suspendido'
          OR (v_tenant.fecha_vencimiento IS NOT NULL AND v_tenant.fecha_vencimiento < v_today)) THEN
    RAISE EXCEPTION 'El servicio de la droguería está suspendido o vencido';
  END IF;

  IF p_tipo_venta IS NULL OR p_tipo_venta NOT IN ('contado', 'credito') THEN
    RAISE EXCEPTION 'Tipo de venta inválido';
  END IF;
  IF p_metodo_pago IS NULL OR p_metodo_pago NOT IN ('efectivo', 'tarjeta', 'transferencia', 'mixto') THEN
    RAISE EXCEPTION 'Método de pago inválido';
  END IF;
  IF v_plazo < 0 OR v_plazo > 365 THEN RAISE EXCEPTION 'Plazo de crédito inválido'; END IF;
  IF v_discount < 0 OR v_discount > 100 THEN
    RAISE EXCEPTION 'El descuento debe estar entre 0%% y 100%%';
  END IF;
  IF v_profile.role = 'vendedor' AND v_discount > v_tenant.descuento_max_vendedor THEN
    RAISE EXCEPTION 'Tu rol permite un descuento máximo de %', v_tenant.descuento_max_vendedor || '%';
  END IF;
  IF length(v_nombre) > 180 OR length(COALESCE(v_documento, '')) > 40 OR length(COALESCE(v_orden, '')) > 120 THEN
    RAISE EXCEPTION 'El nombre, el documento o la orden de compra son demasiado largos';
  END IF;
  IF v_documento IS NULL OR v_documento = '000000000' THEN
    v_documento := '222222222222';
  END IF;
  IF (p_total_cliente IS NOT NULL AND (p_total_cliente < 0 OR p_total_cliente > 999999999999))
     OR COALESCE(p_pago_efectivo, 0) > 999999999999
     OR COALESCE(p_pago_tarjeta, 0) > 999999999999
     OR COALESCE(p_pago_transferencia, 0) > 999999999999 THEN
    RAISE EXCEPTION 'Montos de pago inválidos';
  END IF;

  IF COALESCE(array_length(p_items, 1), 0) < 1 OR array_length(p_items, 1) > 200 THEN
    RAISE EXCEPTION 'La venta debe tener entre 1 y 200 productos';
  END IF;
  FOREACH v_item IN ARRAY p_items LOOP
    IF v_item.producto_id IS NULL
       OR COALESCE(v_item.cantidad_cajas, 0) < 0
       OR COALESCE(v_item.cantidad_blisters, 0) < 0
       OR COALESCE(v_item.cantidad_unidades, 0) < 0
       OR COALESCE(v_item.cantidad_cajas, 0) > 100000
       OR COALESCE(v_item.cantidad_blisters, 0) > 100000
       OR COALESCE(v_item.cantidad_unidades, 0) > 100000
       OR COALESCE(v_item.cantidad_cajas, 0) + COALESCE(v_item.cantidad_blisters, 0)
          + COALESCE(v_item.cantidad_unidades, 0) <= 0 THEN
      RAISE EXCEPTION 'Cantidades inválidas en la venta';
    END IF;
  END LOOP;

  v_product_ids := ARRAY(SELECT (x).producto_id FROM unnest(p_items) x);
  IF cardinality(v_product_ids) <> (SELECT count(DISTINCT u) FROM unnest(v_product_ids) u) THEN
    RAISE EXCEPTION 'Un producto no puede aparecer dos veces en la misma venta';
  END IF;

  -- Caja propia y abierta; FOR SHARE impide que se cierre mientras se registra la venta.
  PERFORM 1 FROM public.caja_sesiones
  WHERE id = p_caja_sesion_id
    AND drogueria_id = v_profile.drogueria_id
    AND estado IN ('abierta', 'abierto')
  FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'La caja no está abierta para esta droguería'; END IF;

  -- Vendedor: usuario activo de la misma droguería; si no, se registra quien vende.
  SELECT id INTO v_seller_id FROM public.profiles
  WHERE id = p_vendedor_id AND drogueria_id = v_profile.drogueria_id AND status = 'activo';
  v_seller_id := COALESCE(v_seller_id, v_user_id);

  -- Consecutivo primero: serializa las ventas de la sede y fija el orden de bloqueos
  -- (droguería -> inventario por id -> lotes), igual que en todas las RPC de stock.
  UPDATE public.droguerias
  SET ultimo_consecutivo_factura = GREATEST(
    ultimo_consecutivo_factura,
    COALESCE((SELECT max(numero) FROM public.facturas WHERE drogueria_id = v_profile.drogueria_id), 0)
  ) + 1
  WHERE id = v_profile.drogueria_id
  RETURNING ultimo_consecutivo_factura INTO v_numero;

  PERFORM 1 FROM public.inventario
  WHERE drogueria_id = v_profile.drogueria_id AND producto_id = ANY (v_product_ids)
  ORDER BY id
  FOR UPDATE;

  IF (SELECT count(*) FROM public.inventario
      WHERE drogueria_id = v_profile.drogueria_id AND producto_id = ANY (v_product_ids))
     <> cardinality(v_product_ids) THEN
    RAISE EXCEPTION 'Uno o más productos no existen en el inventario de esta droguería';
  END IF;

  -- Inventarios antiguos sin lotes: el stock de la fila pasa a un lote inicial.
  INSERT INTO public.inventario_lotes (
    drogueria_id, inventario_id, producto_id, lote, fecha_vencimiento,
    cajas, blisters, unidades, costo_caja
  )
  SELECT i.drogueria_id, i.id, i.producto_id,
         COALESCE(NULLIF(trim(COALESCE(i.lote, '')), ''), 'LOTE-INICIAL'),
         i.fecha_vencimiento,
         GREATEST(COALESCE(i.cajas, 0), 0),
         GREATEST(COALESCE(i.blisters, 0), 0),
         GREATEST(COALESCE(i.unidades, 0), 0),
         i.precio_caja
  FROM public.inventario i
  WHERE i.drogueria_id = v_profile.drogueria_id
    AND i.producto_id = ANY (v_product_ids)
    AND NOT EXISTS (SELECT 1 FROM public.inventario_lotes l WHERE l.inventario_id = i.id);

  PERFORM 1
  FROM public.inventario_lotes l
  WHERE l.drogueria_id = v_profile.drogueria_id
    AND l.inventario_id IN (
      SELECT i.id FROM public.inventario i
      WHERE i.drogueria_id = v_profile.drogueria_id AND i.producto_id = ANY (v_product_ids)
    )
  ORDER BY l.inventario_id, l.fecha_vencimiento NULLS LAST, l.created_at, l.id
  FOR UPDATE;

  FOREACH v_item IN ARRAY p_items LOOP
    v_rc := COALESCE(v_item.cantidad_cajas, 0);
    v_rb := COALESCE(v_item.cantidad_blisters, 0);
    v_ru := COALESCE(v_item.cantidad_unidades, 0);

    SELECT i.id, i.precio_caja, i.precio_blister, i.precio_unidad,
           i.porcentaje_ganancia, i.margen_blister, i.margen_unidad,
           GREATEST(COALESCE(i.blisters_por_caja, 1), 1) AS bpc,
           GREATEST(COALESCE(i.unidades_por_blister, 1), 1) AS upb,
           p.nombre, p.iva_porcentaje
    INTO v_inv
    FROM public.inventario i
    JOIN public.productos p ON p.id = i.producto_id
    WHERE i.drogueria_id = v_profile.drogueria_id AND i.producto_id = v_item.producto_id;

    v_bpc := v_inv.bpc;
    v_upb := v_inv.upb;

    -- Lotes vigentes en orden FEFO, con el costo de caja de cada uno.
    SELECT COALESCE(array_agg(l.id ORDER BY l.fecha_vencimiento ASC NULLS LAST, l.created_at ASC, l.id), '{}'),
           COALESCE(array_agg(l.cajas ORDER BY l.fecha_vencimiento ASC NULLS LAST, l.created_at ASC, l.id), '{}'),
           COALESCE(array_agg(l.blisters ORDER BY l.fecha_vencimiento ASC NULLS LAST, l.created_at ASC, l.id), '{}'),
           COALESCE(array_agg(l.unidades ORDER BY l.fecha_vencimiento ASC NULLS LAST, l.created_at ASC, l.id), '{}'),
           COALESCE(array_agg(l.costo_caja ORDER BY l.fecha_vencimiento ASC NULLS LAST, l.created_at ASC, l.id), '{}')
    INTO v_ids, v_c, v_b, v_u, v_k
    FROM public.inventario_lotes l
    WHERE l.inventario_id = v_inv.id
      AND (l.fecha_vencimiento IS NULL OR l.fecha_vencimiento >= v_today);

    v_n := COALESCE(array_length(v_ids, 1), 0);
    v_avail_c := 0;
    v_avail_b := 0;
    v_avail_u := 0;
    FOR k IN 1..v_n LOOP
      v_avail_c := v_avail_c + v_c[k];
      v_avail_b := v_avail_b + v_b[k];
      v_avail_u := v_avail_u + v_u[k];
    END LOOP;

    -- Stock vigente con fraccionamiento hacia abajo (caja -> blíster -> unidad).
    IF v_rc > v_avail_c
       OR (v_rc::bigint * v_bpc + v_rb) > (v_avail_c * v_bpc + v_avail_b)
       OR ((v_rc::bigint * v_bpc + v_rb) * v_upb + v_ru) > ((v_avail_c * v_bpc + v_avail_b) * v_upb + v_avail_u) THEN
      SELECT COALESCE(sum(l.cajas + l.blisters + l.unidades), 0) INTO v_expired
      FROM public.inventario_lotes l
      WHERE l.inventario_id = v_inv.id
        AND l.fecha_vencimiento IS NOT NULL
        AND l.fecha_vencimiento < v_today;
      IF v_expired > 0 THEN
        RAISE EXCEPTION 'No se puede vender %: lote vencido bloqueado o stock vigente insuficiente', v_inv.nombre;
      END IF;
      RAISE EXCEPTION 'Stock insuficiente para %', v_inv.nombre;
    END IF;

    v_c0 := v_c;
    v_b0 := v_b;
    v_u0 := v_u;
    -- Cajas y blísteres vendidos de cada lote (la traza los guarda para que una
    -- devolución parcial reintegre cada presentación al lote del que salió).
    v_tc := array_fill(0, ARRAY[v_n]);
    v_tb := array_fill(0, ARRAY[v_n]);

    -- Paso 1: cajas cerradas.
    v_rem := v_rc;
    FOR k IN 1..v_n LOOP
      EXIT WHEN v_rem <= 0;
      v_take := LEAST(v_c[k], v_rem);
      v_c[k] := v_c[k] - v_take;
      v_tc[k] := v_tc[k] + v_take;
      v_rem := v_rem - v_take;
    END LOOP;
    IF v_rem > 0 THEN RAISE EXCEPTION 'Stock vigente insuficiente para %', v_inv.nombre; END IF;

    -- Paso 2: blísteres, destapando cajas del mismo lote si hace falta.
    v_rem := v_rb;
    FOR k IN 1..v_n LOOP
      EXIT WHEN v_rem <= 0;
      IF v_b[k] < v_rem AND v_c[k] > 0 THEN
        v_need := v_rem - v_b[k];
        v_open := LEAST(v_c[k], CEIL(v_need::numeric / v_bpc)::integer);
        v_c[k] := v_c[k] - v_open;
        v_b[k] := v_b[k] + v_open * v_bpc;
      END IF;
      v_take := LEAST(v_b[k], v_rem);
      v_b[k] := v_b[k] - v_take;
      v_tb[k] := v_tb[k] + v_take;
      v_rem := v_rem - v_take;
    END LOOP;
    IF v_rem > 0 THEN RAISE EXCEPTION 'Stock vigente insuficiente para %', v_inv.nombre; END IF;

    -- Paso 3: unidades, destapando blísteres y luego cajas del mismo lote.
    v_rem := v_ru;
    FOR k IN 1..v_n LOOP
      EXIT WHEN v_rem <= 0;
      v_take := LEAST(v_u[k], v_rem);
      v_u[k] := v_u[k] - v_take;
      v_rem := v_rem - v_take;

      IF v_rem > 0 AND v_b[k] > 0 THEN
        v_need := CEIL(v_rem::numeric / v_upb)::integer;
        v_open := LEAST(v_b[k], v_need);
        v_b[k] := v_b[k] - v_open;
        v_u[k] := v_u[k] + v_open * v_upb;
        v_take := LEAST(v_u[k], v_rem);
        v_u[k] := v_u[k] - v_take;
        v_rem := v_rem - v_take;
      END IF;

      IF v_rem > 0 AND v_c[k] > 0 THEN
        v_need := CEIL(v_rem::numeric / (v_bpc * v_upb))::integer;
        v_open := LEAST(v_c[k], v_need);
        v_c[k] := v_c[k] - v_open;
        v_b[k] := v_b[k] + v_open * v_bpc;

        v_need := CEIL(v_rem::numeric / v_upb)::integer;
        v_open := LEAST(v_b[k], v_need);
        v_b[k] := v_b[k] - v_open;
        v_u[k] := v_u[k] + v_open * v_upb;

        v_take := LEAST(v_u[k], v_rem);
        v_u[k] := v_u[k] - v_take;
        v_rem := v_rem - v_take;
      END IF;
    END LOOP;
    IF v_rem > 0 THEN RAISE EXCEPTION 'Stock vigente insuficiente para %', v_inv.nombre; END IF;

    -- Una escritura por lote tocado, traza de unidades por lote y costo de la línea:
    -- cada lote aporta sus unidades al costo de su caja (sin costo, el del producto).
    v_consumo := '[]'::jsonb;
    v_unidades_linea := 0;
    v_costo_linea := 0;
    FOR k IN 1..v_n LOOP
      IF v_c[k] <> v_c0[k] OR v_b[k] <> v_b0[k] OR v_u[k] <> v_u0[k] THEN
        UPDATE public.inventario_lotes
        SET cajas = v_c[k], blisters = v_b[k], unidades = v_u[k], updated_at = now()
        WHERE id = v_ids[k];

        v_unidades := (v_c0[k] - v_c[k])::bigint * v_bpc * v_upb
                    + (v_b0[k] - v_b[k])::bigint * v_upb
                    + (v_u0[k] - v_u[k]);
        IF v_unidades > 0 THEN
          v_consumo := v_consumo || jsonb_build_array(jsonb_build_object(
            'l', v_ids[k], 'u', v_unidades, 'c', v_tc[k], 'b', v_tb[k]));
          v_unidades_linea := v_unidades_linea + v_unidades;
          v_costo_caja := CASE WHEN v_k[k] > 0 THEN v_k[k] ELSE GREATEST(COALESCE(v_inv.precio_caja, 0), 0) END;
          v_costo_linea := v_costo_linea + v_unidades * v_costo_caja / (v_bpc * v_upb);
        END IF;
      END IF;
    END LOOP;

    IF v_unidades_linea <> (v_rc::bigint * v_bpc + v_rb) * v_upb + v_ru THEN
      RAISE EXCEPTION 'Inconsistencia de inventario al descontar %; la venta no se registró', v_inv.nombre;
    END IF;

    PERFORM public.sync_inventario_from_lotes(v_inv.id);

    -- Precio con la misma fórmula del POS (calculatePV) e IVA por producto.
    v_tasa := CASE WHEN v_inv.iva_porcentaje IN (5, 19) THEN v_inv.iva_porcentaje ELSE 0 END;
    v_pc := public.pos_precio_venta(v_inv.precio_caja, v_inv.porcentaje_ganancia::numeric);
    v_pb := public.pos_precio_venta(v_inv.precio_blister, v_inv.margen_blister::numeric);
    v_pu := public.pos_precio_venta(v_inv.precio_unidad, v_inv.margen_unidad::numeric);
    v_base := v_pc * v_rc + v_pb * v_rb + v_pu * v_ru;
    v_neto := round(v_base * (100 - v_discount) / 100);
    v_iva_linea := round(v_neto * v_tasa / 100);

    v_bruto := v_bruto + v_base;
    v_neto_total := v_neto_total + v_neto;
    v_iva := v_iva + v_iva_linea;
    IF NOT (v_tasa = ANY (v_tasas)) THEN
      v_tasas := array_append(v_tasas, v_tasa);
    END IF;

    d_producto := array_append(d_producto, v_item.producto_id);
    d_cajas := array_append(d_cajas, v_rc);
    d_blisters := array_append(d_blisters, v_rb);
    d_unidades := array_append(d_unidades, v_ru);
    d_precio := array_append(d_precio, v_neto);
    d_tasa := array_append(d_tasa, v_tasa);
    d_iva := array_append(d_iva, v_iva_linea);
    d_lotes := array_append(d_lotes, v_consumo);
    d_precios := array_append(d_precios, jsonb_strip_nulls(jsonb_build_object(
      'c', CASE WHEN v_rc > 0 THEN v_pc END,
      'b', CASE WHEN v_rb > 0 THEN v_pb END,
      'u', CASE WHEN v_ru > 0 THEN v_pu END
    )));
    d_costo := array_append(d_costo, round(v_costo_linea, 2));
  END LOOP;

  v_total := v_neto_total + v_iva;

  IF p_total_cliente IS NOT NULL AND abs(p_total_cliente - v_total) > 1 THEN
    RAISE EXCEPTION 'Los precios cambiaron: el total real es $% y la pantalla mostraba $%. Revisa el carrito actualizado y vuelve a cobrar.',
      round(v_total), round(p_total_cliente);
  END IF;

  -- Pago validado contra el total calculado por la base.
  IF p_tipo_venta = 'credito' THEN
    v_metodo := CASE WHEN p_metodo_pago IN ('tarjeta', 'transferencia') THEN p_metodo_pago ELSE 'efectivo' END;
  ELSIF p_metodo_pago = 'mixto' THEN
    IF COALESCE(p_pago_efectivo, 0) < 0 OR COALESCE(p_pago_tarjeta, 0) < 0 OR COALESCE(p_pago_transferencia, 0) < 0 THEN
      RAISE EXCEPTION 'Los montos del pago mixto no pueden ser negativos';
    END IF;
    v_pe := COALESCE(p_pago_efectivo, 0);
    v_pt := COALESCE(p_pago_tarjeta, 0);
    v_ptr := COALESCE(p_pago_transferencia, 0);
    IF abs((v_pe + v_pt + v_ptr) - v_total) > 1 THEN
      RAISE EXCEPTION 'La suma del pago mixto ($%) no coincide con el total ($%)',
        round(v_pe + v_pt + v_ptr), round(v_total);
    END IF;
    v_active := (CASE WHEN v_pe > 0 THEN 1 ELSE 0 END)
              + (CASE WHEN v_pt > 0 THEN 1 ELSE 0 END)
              + (CASE WHEN v_ptr > 0 THEN 1 ELSE 0 END);
    v_metodo := CASE
      WHEN v_active > 1 THEN 'mixto'
      WHEN v_pt > 0 THEN 'tarjeta'
      WHEN v_ptr > 0 THEN 'transferencia'
      ELSE 'efectivo'
    END;
  ELSE
    v_metodo := p_metodo_pago;
    v_pe := CASE WHEN v_metodo = 'efectivo' THEN v_total ELSE 0 END;
    v_pt := CASE WHEN v_metodo = 'tarjeta' THEN v_total ELSE 0 END;
    v_ptr := CASE WHEN v_metodo = 'transferencia' THEN v_total ELSE 0 END;
  END IF;

  INSERT INTO public.facturas (
    drogueria_id, numero, cliente_nombre, cliente_documento, metodo_pago, tipo_venta,
    condicion_pago_dias, fecha_vencimiento, orden_compra, subtotal_bruto, descuento_porcentaje,
    descuento_monto, iva_porcentaje, iva_total, total, estado_pago, vendedor_id, caja_sesion_id,
    pago_efectivo, pago_tarjeta, pago_transferencia
  ) VALUES (
    v_profile.drogueria_id, v_numero, v_nombre, v_documento, v_metodo, p_tipo_venta,
    v_plazo,
    CASE WHEN p_tipo_venta = 'credito' AND v_plazo > 0 THEN v_today + v_plazo ELSE NULL END,
    v_orden, v_bruto, v_discount, v_bruto - v_neto_total,
    CASE WHEN cardinality(v_tasas) = 1 THEN v_tasas[1] ELSE NULL END,
    v_iva, v_total,
    CASE WHEN p_tipo_venta = 'contado' THEN 'pagado' ELSE 'pendiente' END,
    v_seller_id, p_caja_sesion_id, v_pe, v_pt, v_ptr
  )
  RETURNING id INTO v_factura_id;

  INSERT INTO public.factura_detalles (
    drogueria_id, factura_id, producto_id, cantidad_cajas, cantidad_blisters, cantidad_unidades,
    precio_unitario, iva_porcentaje, iva_monto, lotes_consumidos, precios, costo
  )
  SELECT v_profile.drogueria_id, v_factura_id, x.producto_id, x.cajas, x.blisters, x.unidades,
         x.precio, x.tasa, x.iva, x.lotes, x.precios, x.costo
  FROM unnest(d_producto, d_cajas, d_blisters, d_unidades, d_precio, d_tasa, d_iva, d_lotes, d_precios, d_costo)
       AS x(producto_id, cajas, blisters, unidades, precio, tasa, iva, lotes, precios, costo);

  RETURN jsonb_build_object(
    'id', v_factura_id,
    'numero', v_numero,
    'total', v_total,
    'iva_total', v_iva,
    'metodo_pago', v_metodo,
    'pago_efectivo', v_pe,
    'pago_tarjeta', v_pt,
    'pago_transferencia', v_ptr
  );
END;
$$;

-- 4. Devolución parcial o total de una venta. Reintegra el valor exacto cobrado por
-- cada presentación (precios de la venta con su descuento e IVA) y devuelve el
-- stock a los lotes de los que salió. En un crédito pendiente baja primero la deuda
-- y solo el excedente se entrega. Un vendedor solo devuelve ventas de la caja abierta.
-- p_items: [{"d": factura_detalles.id, "c": cajas, "b": blísteres, "u": unidades}].
CREATE OR REPLACE FUNCTION public.devolver_items_tx(
  p_factura_id uuid,
  p_items jsonb,
  p_motivo text,
  p_caja_sesion_id uuid DEFAULT NULL,
  p_metodo_reembolso text DEFAULT 'efectivo',
  p_reintegrar boolean DEFAULT true,
  -- Valor que vio el cajero; si difiere del real en más de $1 no se registra.
  p_total_cliente numeric DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_profile record;
  v_factura record;
  v_det record;
  v_prev record;
  v_inv record;
  v_hoy date := (now() AT TIME ZONE 'America/Bogota')::date;
  v_motivo text := trim(COALESCE(p_motivo, ''));
  v_metodo text := COALESCE(NULLIF(trim(COALESCE(p_metodo_reembolso, '')), ''), 'efectivo');
  v_reintegrar boolean := COALESCE(p_reintegrar, true);
  v_caja_ok boolean := false;
  v_n_items integer;
  v_bpc integer;
  v_upb integer;
  v_box integer;
  v_u_linea bigint;
  v_u_dev bigint;
  v_completa boolean;
  v_base numeric;
  v_neto numeric;
  v_iva numeric;
  v_costo numeric;
  v_costo_linea numeric;
  v_estimado boolean := false;
  v_neto_total numeric := 0;
  v_iva_total numeric := 0;
  v_costo_total numeric := 0;
  v_total numeric;
  v_restante numeric;
  v_todo boolean;
  v_saldo numeric;
  v_abono numeric;
  v_reembolso numeric;
  v_nuevo_devuelto numeric;
  v_estado text;
  v_l_ids uuid[];
  v_l_cap bigint[];
  v_l_capc bigint[];
  v_l_capb bigint[];
  v_l_c integer[];
  v_l_b integer[];
  v_l_u integer[];
  v_nl integer;
  k integer;
  v_t integer;
  v_cap bigint;
  v_reservado bigint;
  v_resto bigint;
  v_rc integer;
  v_rb integer;
  v_ru integer;
  v_lote_dev uuid;
  v_lote_nombre text;
  v_lotes jsonb;
  v_items jsonb := '[]'::jsonb;
  v_devolucion_id uuid;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Usuario no autenticado'; END IF;

  SELECT role, status, drogueria_id, full_name INTO v_profile FROM public.profiles WHERE id = v_user_id;
  IF NOT FOUND OR v_profile.status IS DISTINCT FROM 'activo' OR v_profile.drogueria_id IS NULL THEN
    RAISE EXCEPTION 'Cuenta inactiva o sin droguería';
  END IF;
  IF v_profile.role <> 'superadmin' AND EXISTS (
    SELECT 1 FROM public.droguerias d
    WHERE d.id = v_profile.drogueria_id
      AND (d.estado = 'suspendido' OR (d.fecha_vencimiento IS NOT NULL AND d.fecha_vencimiento < v_hoy))
  ) THEN
    RAISE EXCEPTION 'El servicio de la droguería está suspendido o vencido';
  END IF;
  IF length(v_motivo) < 3 OR length(v_motivo) > 300 THEN
    RAISE EXCEPTION 'El motivo debe tener entre 3 y 300 caracteres';
  END IF;
  IF v_metodo NOT IN ('efectivo', 'tarjeta', 'transferencia') THEN
    RAISE EXCEPTION 'Método de reembolso inválido';
  END IF;
  IF p_total_cliente IS NOT NULL AND (p_total_cliente < 0 OR p_total_cliente > 999999999999) THEN
    RAISE EXCEPTION 'Valor de devolución inválido';
  END IF;
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' THEN
    RAISE EXCEPTION 'Indica los productos a devolver';
  END IF;
  v_n_items := jsonb_array_length(p_items);
  IF v_n_items < 1 OR v_n_items > 200 THEN
    RAISE EXCEPTION 'La devolución debe tener entre 1 y 200 líneas';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_items) e
    WHERE jsonb_typeof(e) <> 'object'
       OR COALESCE(e->>'d', '') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
       OR COALESCE(e->>'c', '0') !~ '^[0-9]{1,5}$'
       OR COALESCE(e->>'b', '0') !~ '^[0-9]{1,5}$'
       OR COALESCE(e->>'u', '0') !~ '^[0-9]{1,5}$'
  ) THEN
    RAISE EXCEPTION 'Cantidades inválidas en la devolución';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_items) e
    WHERE COALESCE((e->>'c')::integer, 0) + COALESCE((e->>'b')::integer, 0) + COALESCE((e->>'u')::integer, 0) = 0
  ) OR (SELECT count(DISTINCT (e->>'d')::uuid) FROM jsonb_array_elements(p_items) e) <> v_n_items THEN
    RAISE EXCEPTION 'Cada línea debe devolver al menos una unidad y aparecer una sola vez';
  END IF;

  -- La venta se bloquea: serializa devoluciones, abonos y anulación de la misma venta.
  SELECT id, numero, tipo_venta, estado_pago, total, total_devuelto, monto_abonado,
         descuento_porcentaje, caja_sesion_id
  INTO v_factura
  FROM public.facturas
  WHERE id = p_factura_id AND drogueria_id = v_profile.drogueria_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Venta no encontrada en esta droguería'; END IF;
  IF v_factura.estado_pago = 'anulada' THEN
    RAISE EXCEPTION 'La venta está anulada; no admite devoluciones';
  END IF;
  v_restante := GREATEST(COALESCE(v_factura.total, 0) - COALESCE(v_factura.total_devuelto, 0), 0);

  IF p_caja_sesion_id IS NOT NULL THEN
    PERFORM 1 FROM public.caja_sesiones
    WHERE id = p_caja_sesion_id
      AND drogueria_id = v_profile.drogueria_id
      AND estado IN ('abierta', 'abierto')
    FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'La caja no está abierta para esta droguería'; END IF;
    v_caja_ok := true;
  END IF;
  IF v_profile.role = 'vendedor'
     AND (NOT v_caja_ok OR v_factura.caja_sesion_id IS DISTINCT FROM p_caja_sesion_id) THEN
    RAISE EXCEPTION 'Solo puedes devolver ventas de la caja abierta. Las ventas anteriores las devuelve un administrador.';
  END IF;

  IF (SELECT count(*) FROM public.factura_detalles d
      WHERE d.factura_id = p_factura_id
        AND d.id IN (SELECT (e->>'d')::uuid FROM jsonb_array_elements(p_items) e)) <> v_n_items THEN
    RAISE EXCEPTION 'Una o más líneas no pertenecen a esta venta';
  END IF;

  -- Mismo orden de bloqueo que las ventas: inventario por id y luego lotes.
  IF v_reintegrar THEN
    PERFORM 1 FROM public.inventario i
    WHERE i.drogueria_id = v_profile.drogueria_id
      AND i.producto_id IN (
        SELECT d.producto_id FROM public.factura_detalles d
        WHERE d.factura_id = p_factura_id
          AND d.id IN (SELECT (e->>'d')::uuid FROM jsonb_array_elements(p_items) e))
    ORDER BY i.id
    FOR UPDATE;

    PERFORM 1 FROM public.inventario_lotes l
    WHERE l.drogueria_id = v_profile.drogueria_id
      AND l.inventario_id IN (
        SELECT i.id FROM public.inventario i
        WHERE i.drogueria_id = v_profile.drogueria_id
          AND i.producto_id IN (
            SELECT d.producto_id FROM public.factura_detalles d
            WHERE d.factura_id = p_factura_id
              AND d.id IN (SELECT (e->>'d')::uuid FROM jsonb_array_elements(p_items) e)))
    ORDER BY l.inventario_id, l.fecha_vencimiento NULLS LAST, l.created_at, l.id
    FOR UPDATE;
  END IF;

  FOR v_det IN
    SELECT d.id, d.producto_id, d.precio_unitario, d.iva_porcentaje, d.iva_monto, d.precios, d.costo,
           d.lotes_consumidos,
           COALESCE(d.cantidad_cajas, 0) AS qc,
           COALESCE(d.cantidad_blisters, 0) AS qb,
           COALESCE(d.cantidad_unidades, 0) AS qu,
           COALESCE((e->>'c')::integer, 0) AS xc,
           COALESCE((e->>'b')::integer, 0) AS xb,
           COALESCE((e->>'u')::integer, 0) AS xu,
           COALESCE(p.nombre, 'Producto') AS nombre
    FROM jsonb_array_elements(p_items) e
    JOIN public.factura_detalles d ON d.id = (e->>'d')::uuid AND d.factura_id = p_factura_id
    LEFT JOIN public.productos p ON p.id = d.producto_id
    ORDER BY d.id
  LOOP
    -- Lo ya devuelto de esta línea en devoluciones anteriores.
    SELECT COALESCE(sum((x->>'c')::integer), 0) AS c,
           COALESCE(sum((x->>'b')::integer), 0) AS b,
           COALESCE(sum((x->>'u')::integer), 0) AS u,
           COALESCE(sum((x->>'neto')::numeric), 0) AS neto,
           COALESCE(sum((x->>'iva')::numeric), 0) AS iva,
           COALESCE(sum((x->>'costo')::numeric), 0) AS costo
    INTO v_prev
    FROM public.devoluciones dv
    CROSS JOIN LATERAL jsonb_array_elements(dv.items) x
    WHERE dv.factura_id = p_factura_id AND x->>'d' = v_det.id::text;

    IF v_det.xc > v_det.qc - v_prev.c OR v_det.xb > v_det.qb - v_prev.b OR v_det.xu > v_det.qu - v_prev.u THEN
      RAISE EXCEPTION 'No puedes devolver más de lo vendido (descontando lo ya devuelto) de %', v_det.nombre;
    END IF;

    SELECT i.id, i.precio_caja,
           GREATEST(COALESCE(i.blisters_por_caja, 1), 1) AS bpc,
           GREATEST(COALESCE(i.unidades_por_blister, 1), 1) AS upb
    INTO v_inv
    FROM public.inventario i
    WHERE i.producto_id = v_det.producto_id AND i.drogueria_id = v_profile.drogueria_id;
    IF NOT FOUND AND v_reintegrar THEN
      RAISE EXCEPTION '% ya no está en el inventario: registra la devolución sin reintegrar el stock', v_det.nombre;
    END IF;
    v_bpc := COALESCE(v_inv.bpc, 1);
    v_upb := COALESCE(v_inv.upb, 1);
    v_box := v_bpc * v_upb;
    v_u_linea := GREATEST((v_det.qc::bigint * v_bpc + v_det.qb) * v_upb + v_det.qu, 1);
    v_u_dev := (v_det.xc::bigint * v_bpc + v_det.xb) * v_upb + v_det.xu;
    v_completa := v_det.xc = v_det.qc - v_prev.c
              AND v_det.xb = v_det.qb - v_prev.b
              AND v_det.xu = v_det.qu - v_prev.u;

    -- Valor: precio de la venta por presentación con su descuento e IVA. Ventas
    -- anteriores sin precios guardados: proporcional a las unidades (estimado).
    IF v_det.precios IS NOT NULL THEN
      v_base := COALESCE((v_det.precios->>'c')::numeric, 0) * v_det.xc
              + COALESCE((v_det.precios->>'b')::numeric, 0) * v_det.xb
              + COALESCE((v_det.precios->>'u')::numeric, 0) * v_det.xu;
      v_neto := round(v_base * (100 - COALESCE(v_factura.descuento_porcentaje, 0)) / 100);
      v_iva := round(v_neto * COALESCE(v_det.iva_porcentaje, 0) / 100);
    ELSE
      v_estimado := true;
      v_neto := round(COALESCE(v_det.precio_unitario, 0) * v_u_dev / v_u_linea);
      v_iva := round(COALESCE(v_det.iva_monto, 0) * v_u_dev / v_u_linea);
    END IF;
    -- Lo devuelto de una línea nunca supera lo cobrado; al completarla cuadra exacto.
    IF v_completa THEN
      v_neto := COALESCE(v_det.precio_unitario, 0) - v_prev.neto;
      v_iva := COALESCE(v_det.iva_monto, 0) - v_prev.iva;
    END IF;
    v_neto := GREATEST(0, LEAST(v_neto, COALESCE(v_det.precio_unitario, 0) - v_prev.neto));
    v_iva := GREATEST(0, LEAST(v_iva, COALESCE(v_det.iva_monto, 0) - v_prev.iva));

    -- Costo devuelto: proporcional al costo de la línea (estimado si no se guardó).
    IF v_det.costo IS NULL THEN v_estimado := true; END IF;
    v_costo_linea := COALESCE(v_det.costo, round(v_u_linea * GREATEST(COALESCE(v_inv.precio_caja, 0), 0) / v_box, 2));
    v_costo := CASE WHEN v_completa THEN v_costo_linea - v_prev.costo
                    ELSE round(v_costo_linea * v_u_dev / v_u_linea, 2) END;
    v_costo := GREATEST(0, LEAST(v_costo, v_costo_linea - v_prev.costo));

    v_lotes := '[]'::jsonb;
    IF v_reintegrar THEN
      v_rc := v_det.xc;
      v_rb := v_det.xb;
      v_ru := v_det.xu;
      IF v_det.lotes_consumidos IS NOT NULL THEN
        -- Capacidad de cada lote: lo que la línea sacó de él (unidades, y cajas y
        -- blísteres enteros si la traza los trae) menos lo ya reintegrado. Sin dato de
        -- cajas o blísteres (ventas V2 anteriores) la capacidad es solo en unidades.
        SELECT COALESCE(array_agg(t.l ORDER BY t.ord), '{}'),
               COALESCE(array_agg(t.cap_u ORDER BY t.ord), '{}'),
               COALESCE(array_agg(t.cap_c ORDER BY t.ord), '{}'),
               COALESCE(array_agg(t.cap_b ORDER BY t.ord), '{}')
        INTO v_l_ids, v_l_cap, v_l_capc, v_l_capb
        FROM (
          SELECT (e.value->>'l')::uuid AS l, e.ordinality AS ord,
                 (COALESCE((e.value->>'u')::bigint, 0) - COALESCE(r.u, 0))::bigint AS cap_u,
                 CASE WHEN e.value ? 'c'
                      THEN GREATEST(COALESCE((e.value->>'c')::bigint, 0) - COALESCE(r.c, 0), 0)::bigint END AS cap_c,
                 CASE WHEN e.value ? 'b'
                      THEN GREATEST(COALESCE((e.value->>'b')::bigint, 0) - COALESCE(r.b, 0), 0)::bigint END AS cap_b
          FROM jsonb_array_elements(v_det.lotes_consumidos) WITH ORDINALITY AS e(value, ordinality)
          LEFT JOIN LATERAL (
            SELECT sum(COALESCE((y->>'u')::bigint, 0)) AS u,
                   sum(COALESCE((y->>'c')::bigint, 0)) AS c,
                   sum(COALESCE((y->>'b')::bigint, 0)) AS b
            FROM public.devoluciones dv
            CROSS JOIN LATERAL jsonb_array_elements(dv.items) x
            CROSS JOIN LATERAL jsonb_array_elements(COALESCE(x->'lotes', '[]'::jsonb)) y
            WHERE dv.factura_id = p_factura_id
              AND x->>'d' = v_det.id::text
              AND y->>'l' = e.value->>'l'
          ) r ON true
        ) t
        WHERE t.cap_u > 0;
      ELSE
        -- Venta anterior sin traza: al lote vigente que se vende primero (FEFO).
        SELECT COALESCE(array_agg(f.id), '{}'), COALESCE(array_agg(v_u_dev), '{}'),
               COALESCE(array_agg(NULL::bigint), '{}'), COALESCE(array_agg(NULL::bigint), '{}')
        INTO v_l_ids, v_l_cap, v_l_capc, v_l_capb
        FROM (
          SELECT l.id FROM public.inventario_lotes l
          WHERE l.inventario_id = v_inv.id
            AND (l.fecha_vencimiento IS NULL OR l.fecha_vencimiento >= v_hoy)
          ORDER BY l.fecha_vencimiento NULLS LAST, l.created_at, l.id
          LIMIT 1
        ) f;
      END IF;

      -- Primero presentaciones completas en los lotes de los que salieron.
      v_nl := COALESCE(array_length(v_l_ids, 1), 0);
      v_l_c := '{}';
      v_l_b := '{}';
      v_l_u := '{}';
      FOR k IN 1..v_nl LOOP
        v_cap := v_l_cap[k];
        v_t := LEAST(v_rc::bigint, v_cap / v_box, COALESCE(v_l_capc[k], v_rc::bigint))::integer;
        v_rc := v_rc - v_t;
        v_cap := v_cap - v_t::bigint * v_box;
        v_l_c := array_append(v_l_c, v_t);
        v_reservado := COALESCE((v_l_capc[k] - v_t) * v_box, 0);
        v_t := LEAST(v_rb::bigint, v_cap / v_upb, COALESCE(v_l_capb[k], v_rb::bigint))::integer;
        v_rb := v_rb - v_t;
        v_cap := v_cap - v_t::bigint * v_upb;
        v_l_b := array_append(v_l_b, v_t);
        v_reservado := v_reservado + COALESCE((v_l_capb[k] - v_t) * v_upb, 0);
        -- Unidades sueltas solo en lo que salió suelto de este lote.
        v_t := LEAST(v_ru::bigint, GREATEST(v_cap - v_reservado, 0))::integer;
        v_ru := v_ru - v_t;
        v_cap := v_cap - v_t;
        v_l_u := array_append(v_l_u, v_t);
        v_l_cap[k] := v_cap;
      END LOOP;

      -- Lo que no cupo entero en un lote vuelve como unidades sueltas donde haya espacio.
      IF v_nl > 0 AND v_rc + v_rb + v_ru > 0 THEN
        v_resto := (v_rc::bigint * v_bpc + v_rb) * v_upb + v_ru;
        v_rc := 0;
        v_rb := 0;
        FOR k IN 1..v_nl LOOP
          EXIT WHEN v_resto <= 0;
          v_t := LEAST(v_resto, v_l_cap[k])::integer;
          v_l_u[k] := v_l_u[k] + v_t;
          v_l_cap[k] := v_l_cap[k] - v_t;
          v_resto := v_resto - v_t;
        END LOOP;
        v_ru := v_resto::integer;
      END IF;

      FOR k IN 1..v_nl LOOP
        CONTINUE WHEN v_l_c[k] + v_l_b[k] + v_l_u[k] = 0;
        UPDATE public.inventario_lotes
        SET cajas = cajas + v_l_c[k],
            blisters = blisters + v_l_b[k],
            unidades = unidades + v_l_u[k],
            updated_at = now()
        WHERE id = v_l_ids[k] AND inventario_id = v_inv.id;
        IF FOUND THEN
          v_lotes := v_lotes || jsonb_build_array(jsonb_build_object(
            'l', v_l_ids[k], 'u', (v_l_c[k]::bigint * v_bpc + v_l_b[k]) * v_upb + v_l_u[k],
            'c', v_l_c[k], 'b', v_l_b[k]));
        ELSE
          v_rc := v_rc + v_l_c[k];
          v_rb := v_rb + v_l_b[k];
          v_ru := v_ru + v_l_u[k];
        END IF;
      END LOOP;

      -- Lote original eliminado o venta sin lotes: el stock va a un lote de devolución.
      IF v_rc + v_rb + v_ru > 0 THEN
        v_lote_nombre := 'DEVOLUCION-' || v_factura.numero;
        UPDATE public.inventario_lotes
        SET cajas = cajas + v_rc, blisters = blisters + v_rb, unidades = unidades + v_ru, updated_at = now()
        WHERE id = (
          SELECT l.id FROM public.inventario_lotes l
          WHERE l.inventario_id = v_inv.id AND l.lote = v_lote_nombre
          ORDER BY l.created_at, l.id
          LIMIT 1
        )
        RETURNING id INTO v_lote_dev;
        IF NOT FOUND THEN
          INSERT INTO public.inventario_lotes (
            drogueria_id, inventario_id, producto_id, lote, fecha_vencimiento,
            cajas, blisters, unidades, costo_caja
          ) VALUES (
            v_profile.drogueria_id, v_inv.id, v_det.producto_id, v_lote_nombre, NULL,
            v_rc, v_rb, v_ru, v_inv.precio_caja
          )
          RETURNING id INTO v_lote_dev;
        END IF;
        v_lotes := v_lotes || jsonb_build_array(jsonb_build_object(
          'l', v_lote_dev, 'u', (v_rc::bigint * v_bpc + v_rb) * v_upb + v_ru, 'c', v_rc, 'b', v_rb));
      END IF;

      PERFORM public.sync_inventario_from_lotes(v_inv.id);

      INSERT INTO public.auditoria_inventario (
        drogueria_id, inventario_id, operador, accion, campo_modificado, detalles
      ) VALUES (
        v_profile.drogueria_id, v_inv.id, COALESCE(v_profile.full_name, 'Usuario'),
        'DEVOLUCION_VENTA', 'stock',
        'Devolución de la venta #' || v_factura.numero || ': '
          || v_det.xc || 'C ' || v_det.xb || 'B ' || v_det.xu || 'U — ' || v_motivo
      );
    END IF;

    v_items := v_items || jsonb_build_array(jsonb_build_object(
      'd', v_det.id, 'p', v_det.producto_id, 'c', v_det.xc, 'b', v_det.xb, 'u', v_det.xu,
      'neto', v_neto, 'iva', v_iva, 'costo', v_costo, 'lotes', v_lotes
    ));
    v_neto_total := v_neto_total + v_neto;
    v_iva_total := v_iva_total + v_iva;
    v_costo_total := v_costo_total + v_costo;
  END LOOP;

  -- Si con esta devolución no queda nada por devolver, el valor es exactamente lo que
  -- faltaba de la venta (evita diferencias de redondeo entre devoluciones parciales).
  SELECT NOT EXISTS (
    SELECT 1 FROM public.factura_detalles d
    WHERE d.factura_id = p_factura_id
      AND COALESCE(d.cantidad_cajas, 0) + COALESCE(d.cantidad_blisters, 0) + COALESCE(d.cantidad_unidades, 0)
          > COALESCE((
              SELECT sum(COALESCE((x->>'c')::integer, 0) + COALESCE((x->>'b')::integer, 0)
                         + COALESCE((x->>'u')::integer, 0))
              FROM public.devoluciones dv
              CROSS JOIN LATERAL jsonb_array_elements(dv.items) x
              WHERE dv.factura_id = p_factura_id AND x->>'d' = d.id::text), 0)
          + COALESCE((
              SELECT COALESCE((e->>'c')::integer, 0) + COALESCE((e->>'b')::integer, 0)
                     + COALESCE((e->>'u')::integer, 0)
              FROM jsonb_array_elements(p_items) e
              WHERE (e->>'d')::uuid = d.id), 0)
  ) INTO v_todo;

  v_total := v_neto_total + v_iva_total;
  v_total := CASE WHEN v_todo THEN v_restante ELSE LEAST(v_total, v_restante) END;

  IF p_total_cliente IS NOT NULL AND abs(p_total_cliente - v_total) > 1 THEN
    RAISE EXCEPTION 'El valor a devolver es $% y la pantalla mostraba $%. Actualiza la venta e inténtalo de nuevo.',
      round(v_total), round(p_total_cliente);
  END IF;

  -- Crédito pendiente: la devolución baja primero la deuda; el excedente se entrega.
  v_saldo := CASE
    WHEN v_factura.estado_pago = 'pendiente' THEN
      GREATEST(COALESCE(v_factura.total, 0) - COALESCE(v_factura.total_devuelto, 0)
               - COALESCE(v_factura.monto_abonado, 0), 0)
    ELSE 0
  END;
  v_abono := LEAST(v_total, v_saldo);
  v_reembolso := v_total - v_abono;
  IF v_reembolso > 0 AND v_metodo = 'efectivo' AND NOT v_caja_ok THEN
    RAISE EXCEPTION 'Para devolver dinero en efectivo debe haber una caja abierta';
  END IF;

  v_nuevo_devuelto := COALESCE(v_factura.total_devuelto, 0) + v_total;
  v_estado := CASE
    WHEN v_factura.estado_pago = 'pendiente'
         AND COALESCE(v_factura.total, 0) - v_nuevo_devuelto - COALESCE(v_factura.monto_abonado, 0) <= 0.01
      THEN 'pagado'
    ELSE v_factura.estado_pago
  END;

  UPDATE public.facturas
  SET total_devuelto = v_nuevo_devuelto,
      estado_pago = v_estado
  WHERE id = p_factura_id;

  INSERT INTO public.devoluciones (
    drogueria_id, factura_id, caja_sesion_id, total, neto, iva, costo, abono_credito, reembolso,
    metodo_reembolso, reintegrado, estimado, motivo, items, registrado_por
  ) VALUES (
    v_profile.drogueria_id, p_factura_id, CASE WHEN v_caja_ok THEN p_caja_sesion_id END,
    v_total, v_neto_total, v_iva_total, v_costo_total, v_abono, v_reembolso,
    CASE WHEN v_reembolso > 0 THEN v_metodo END, v_reintegrar, v_estimado, v_motivo, v_items, v_user_id
  )
  RETURNING id INTO v_devolucion_id;

  INSERT INTO public.logs_actividad (
    drogueria_id, usuario_id, accion, detalles, tipo_entidad, entidad_id
  ) VALUES (
    v_profile.drogueria_id, v_user_id, 'DEVOLUCION_VENTA',
    'Devolución de $' || round(v_total) || ' de la venta #' || v_factura.numero
      || CASE
           WHEN v_reembolso > 0 THEN ' (reembolso en ' || v_metodo || ' $' || round(v_reembolso) || ')'
           ELSE ' (descontada del crédito)'
         END
      || CASE WHEN v_reintegrar THEN '' ELSE ', sin reintegrar al inventario' END
      || ' — Motivo: ' || v_motivo,
    'FACTURA', p_factura_id::text
  );

  RETURN jsonb_build_object(
    'id', v_devolucion_id,
    'factura_id', p_factura_id,
    'numero', v_factura.numero,
    'total', v_total,
    'abono_credito', v_abono,
    'reembolso', v_reembolso,
    'metodo_reembolso', CASE WHEN v_reembolso > 0 THEN v_metodo END,
    'total_devuelto', v_nuevo_devuelto,
    'estado_pago', v_estado
  );
END;
$$;

REVOKE ALL ON FUNCTION public.devolver_items_tx(uuid, jsonb, text, uuid, text, boolean, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.devolver_items_tx(uuid, jsonb, text, uuid, text, boolean, numeric)
  TO authenticated, service_role;

-- 5. Abono: el saldo descuenta lo devuelto (total - devuelto - abonado). Resto igual
-- a 20261127000001.
CREATE OR REPLACE FUNCTION public.registrar_abono_factura_tx(
  p_factura_id uuid,
  p_caja_sesion_id uuid,
  p_monto numeric,
  p_metodo_pago text DEFAULT 'efectivo',
  p_notas text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_profile record;
  v_factura record;
  v_neto_factura numeric;
  v_saldo numeric;
  v_nuevo_abonado numeric;
  v_nuevo_estado text;
  v_metodo text := COALESCE(NULLIF(trim(COALESCE(p_metodo_pago, '')), ''), 'efectivo');
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Usuario no autenticado'; END IF;
  SELECT role, status, drogueria_id INTO v_profile FROM public.profiles WHERE id = v_user_id;
  IF NOT FOUND OR v_profile.status <> 'activo' OR v_profile.drogueria_id IS NULL THEN
    RAISE EXCEPTION 'Cuenta inactiva o sin droguería';
  END IF;
  -- El POS llama esta RPC directo desde el navegador: la suspensión se valida aquí.
  IF v_profile.role <> 'superadmin' AND EXISTS (
    SELECT 1 FROM public.droguerias d
    WHERE d.id = v_profile.drogueria_id
      AND (d.estado = 'suspendido'
           OR (d.fecha_vencimiento IS NOT NULL
               AND d.fecha_vencimiento < (now() AT TIME ZONE 'America/Bogota')::date))
  ) THEN
    RAISE EXCEPTION 'El servicio de la droguería está suspendido o vencido';
  END IF;
  IF p_monto IS NULL OR p_monto <= 0 THEN RAISE EXCEPTION 'El monto del abono debe ser mayor a cero'; END IF;
  IF p_monto > 999999999999 THEN RAISE EXCEPTION 'El monto del abono no es válido'; END IF;
  IF length(COALESCE(p_notas, '')) > 300 THEN RAISE EXCEPTION 'Las notas admiten máximo 300 caracteres'; END IF;
  IF v_metodo NOT IN ('efectivo', 'tarjeta', 'transferencia') THEN RAISE EXCEPTION 'Método de pago inválido'; END IF;

  SELECT * INTO v_factura FROM public.facturas
  WHERE id = p_factura_id AND drogueria_id = v_profile.drogueria_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Factura no encontrada en esta droguería'; END IF;
  IF v_factura.estado_pago <> 'pendiente' THEN
    RAISE EXCEPTION 'Solo se pueden registrar abonos a facturas pendientes';
  END IF;

  PERFORM 1 FROM public.caja_sesiones
  WHERE id = p_caja_sesion_id
    AND drogueria_id = v_profile.drogueria_id
    AND estado IN ('abierta', 'abierto')
  FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'La caja no está abierta para esta droguería'; END IF;

  v_neto_factura := GREATEST(COALESCE(v_factura.total, 0) - COALESCE(v_factura.total_devuelto, 0), 0);
  v_saldo := GREATEST(v_neto_factura - COALESCE(v_factura.monto_abonado, 0), 0);
  IF p_monto > v_saldo + 0.01 THEN RAISE EXCEPTION 'El abono supera el saldo pendiente'; END IF;

  v_nuevo_abonado := LEAST(v_neto_factura, COALESCE(v_factura.monto_abonado, 0) + p_monto);
  v_nuevo_estado := CASE WHEN v_nuevo_abonado >= v_neto_factura - 0.01 THEN 'pagado' ELSE 'pendiente' END;

  INSERT INTO public.factura_abonos (
    drogueria_id, factura_id, caja_sesion_id, monto, metodo_pago, notas, registrado_por
  ) VALUES (
    v_profile.drogueria_id, p_factura_id, p_caja_sesion_id, p_monto, v_metodo,
    NULLIF(trim(COALESCE(p_notas, '')), ''), v_user_id
  );

  UPDATE public.facturas
  SET monto_abonado = v_nuevo_abonado,
      estado_pago = v_nuevo_estado,
      metodo_pago = CASE WHEN v_nuevo_estado = 'pagado' THEN v_metodo ELSE metodo_pago END,
      caja_sesion_id = CASE WHEN v_nuevo_estado = 'pagado' THEN p_caja_sesion_id ELSE caja_sesion_id END
  WHERE id = p_factura_id;

  INSERT INTO public.logs_actividad (
    drogueria_id, usuario_id, accion, detalles, tipo_entidad, entidad_id
  ) VALUES (
    v_profile.drogueria_id, v_user_id, 'ABONO_FACTURA',
    'Abono de $' || round(p_monto) || ' a la venta #' || v_factura.numero || ' (' || v_metodo || ')',
    'FACTURA', p_factura_id::text
  );

  RETURN jsonb_build_object(
    'factura_id', p_factura_id,
    'monto_abonado', v_nuevo_abonado,
    'saldo_pendiente', GREATEST(v_neto_factura - v_nuevo_abonado, 0),
    'estado_pago', v_nuevo_estado
  );
END;
$$;

-- 6. Cierre de caja: resta el efectivo entregado en devoluciones de esta caja. Un
-- crédito saldado por devolución no cuenta como venta en efectivo. Resto igual a
-- 20261127000001.
CREATE OR REPLACE FUNCTION public.cerrar_caja_tx(
  p_caja_id uuid,
  p_monto_cierre numeric
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_profile record;
  v_caja record;
  v_ventas numeric := 0;
  v_abonos numeric := 0;
  v_gastos numeric := 0;
  v_compras numeric := 0;
  v_devoluciones numeric := 0;
  v_esperado numeric := 0;
  v_diferencia numeric := 0;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Usuario no autenticado'; END IF;
  IF p_monto_cierre IS NULL OR p_monto_cierre < 0 THEN RAISE EXCEPTION 'Monto de cierre inválido'; END IF;

  SELECT role, status, drogueria_id INTO v_profile FROM public.profiles WHERE id = v_user_id;
  IF NOT FOUND OR v_profile.status <> 'activo' OR v_profile.drogueria_id IS NULL THEN
    RAISE EXCEPTION 'Cuenta inactiva o sin droguería';
  END IF;

  SELECT * INTO v_caja FROM public.caja_sesiones
  WHERE id = p_caja_id AND drogueria_id = v_profile.drogueria_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Caja no encontrada en esta droguería'; END IF;
  IF v_caja.estado NOT IN ('abierta', 'abierto') THEN RAISE EXCEPTION 'Esta caja ya se encuentra cerrada'; END IF;

  SELECT COALESCE(sum(CASE
           WHEN metodo_pago = 'mixto' THEN COALESCE(pago_efectivo, 0)
           WHEN metodo_pago = 'efectivo' THEN COALESCE(NULLIF(pago_efectivo, 0), total, 0)
           ELSE 0
         END), 0)
  INTO v_ventas
  FROM public.facturas
  WHERE caja_sesion_id = p_caja_id
    AND drogueria_id = v_caja.drogueria_id
    AND estado_pago = 'pagado'
    AND (tipo_venta = 'contado'
         OR (COALESCE(monto_abonado, 0) = 0 AND COALESCE(total_devuelto, 0) = 0));

  SELECT COALESCE(sum(a.monto), 0) INTO v_abonos
  FROM public.factura_abonos a
  JOIN public.facturas f ON f.id = a.factura_id
  WHERE a.caja_sesion_id = p_caja_id
    AND a.drogueria_id = v_caja.drogueria_id
    AND a.metodo_pago = 'efectivo'
    AND f.estado_pago <> 'anulada';

  SELECT COALESCE(sum(monto), 0) INTO v_gastos
  FROM public.gastos
  WHERE caja_sesion_id = p_caja_id AND drogueria_id = v_caja.drogueria_id;

  SELECT COALESCE(sum(total), 0) INTO v_compras
  FROM public.compras
  WHERE caja_sesion_id = p_caja_id
    AND drogueria_id = v_caja.drogueria_id
    AND estado_pago = 'pagado'
    AND metodo_pago = 'efectivo';

  SELECT COALESCE(sum(reembolso), 0) INTO v_devoluciones
  FROM public.devoluciones
  WHERE caja_sesion_id = p_caja_id
    AND drogueria_id = v_caja.drogueria_id
    AND metodo_reembolso = 'efectivo';

  v_esperado := COALESCE(v_caja.monto_apertura, 0) + v_ventas + v_abonos - v_gastos - v_compras - v_devoluciones;
  v_diferencia := p_monto_cierre - v_esperado;

  UPDATE public.caja_sesiones
  SET estado = 'cerrado',
      monto_cierre = p_monto_cierre,
      monto_esperado = v_esperado,
      diferencia = v_diferencia,
      fecha_cierre = now(),
      cerrado_por = v_user_id
  WHERE id = p_caja_id;

  INSERT INTO public.logs_actividad (
    drogueria_id, usuario_id, accion, detalles, tipo_entidad, entidad_id
  ) VALUES (
    v_caja.drogueria_id, v_user_id, 'CIERRE_CAJA',
    'Cierre de caja: contado $' || round(p_monto_cierre) || ' | esperado $' || round(v_esperado)
      || ' | diferencia $' || round(v_diferencia)
      || CASE WHEN v_devoluciones > 0 THEN ' | devoluciones $' || round(v_devoluciones) ELSE '' END,
    'CAJA', p_caja_id::text
  );

  RETURN jsonb_build_object(
    'id', p_caja_id,
    'monto_esperado', v_esperado,
    'monto_cierre', p_monto_cierre,
    'diferencia', v_diferencia,
    'devoluciones_efectivo', v_devoluciones
  );
END;
$$;

-- 7. Cartera: el saldo descuenta lo devuelto; total_devuelto se agrega al final.
CREATE OR REPLACE VIEW public.vista_cartera WITH (security_invoker = true) AS
SELECT f.id,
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
       f.total AS total_con_descuento,
       round(
         COALESCE(f.subtotal_bruto, 0)
         + COALESCE(
             COALESCE(f.iva_total, 0) * f.subtotal_bruto
               / NULLIF(f.subtotal_bruto - COALESCE(f.descuento_monto, 0), 0),
             COALESCE(f.iva_total, 0)
           )
       ) AS total_sin_descuento,
       f.estado_pago,
       f.metodo_pago,
       f.cliente_nombre,
       f.cliente_documento,
       p.full_name AS vendedor,
       CASE
         WHEN f.fecha_vencimiento IS NULL THEN 'contado'
         WHEN f.fecha_vencimiento >= (now() AT TIME ZONE 'America/Bogota')::date THEN 'vigente'
         ELSE 'vencido'
       END AS estado_plazo,
       f.fecha_vencimiento - (now() AT TIME ZONE 'America/Bogota')::date AS dias_restantes,
       COALESCE(f.monto_abonado, 0) AS monto_abonado,
       GREATEST(COALESCE(f.total, 0) - COALESCE(f.total_devuelto, 0) - COALESCE(f.monto_abonado, 0), 0)
         AS saldo_pendiente,
       COALESCE(f.total_devuelto, 0) AS total_devuelto
FROM public.facturas f
LEFT JOIN public.profiles p ON f.vendedor_id = p.id
WHERE f.tipo_venta = 'credito';

-- 8. Ventas por producto netas de devoluciones (las devoluciones cuentan el día en
-- que ocurren). Alimenta el top del dashboard, reportes y el pedido sugerido.
CREATE OR REPLACE FUNCTION public.ventas_por_producto(
  p_desde timestamptz,
  p_limite integer DEFAULT NULL,
  p_orden text DEFAULT 'ingresos'
)
RETURNS TABLE (
  producto_id uuid,
  nombre text,
  unidades_equivalentes numeric,
  cajas_equivalentes numeric,
  ingresos numeric
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH mov AS (
    SELECT d.producto_id, d.drogueria_id,
           COALESCE(d.cantidad_cajas, 0) AS c,
           COALESCE(d.cantidad_blisters, 0) AS b,
           COALESCE(d.cantidad_unidades, 0) AS u,
           COALESCE(d.precio_unitario, 0) AS neto
    FROM public.factura_detalles d
    JOIN public.facturas f ON f.id = d.factura_id
    WHERE f.estado_pago <> 'anulada'
      AND f.created_at >= p_desde
    UNION ALL
    SELECT (x->>'p')::uuid, dv.drogueria_id,
           -COALESCE((x->>'c')::integer, 0),
           -COALESCE((x->>'b')::integer, 0),
           -COALESCE((x->>'u')::integer, 0),
           -COALESCE((x->>'neto')::numeric, 0)
    FROM public.devoluciones dv
    CROSS JOIN LATERAL jsonb_array_elements(dv.items) x
    WHERE dv.created_at >= p_desde
  )
  SELECT agg.producto_id, agg.nombre, agg.unidades_equivalentes, agg.cajas_equivalentes, agg.ingresos
  FROM (
    SELECT m.producto_id,
           max(p.nombre) AS nombre,
           sum(m.c * COALESCE(i.blisters_por_caja, 1) * COALESCE(i.unidades_por_blister, 1)
               + m.b * COALESCE(i.unidades_por_blister, 1)
               + m.u)::numeric AS unidades_equivalentes,
           round(sum(m.c
               + m.b::numeric / COALESCE(i.blisters_por_caja, 1)
               + m.u::numeric / (COALESCE(i.blisters_por_caja, 1) * COALESCE(i.unidades_por_blister, 1))), 2)
             AS cajas_equivalentes,
           sum(m.neto) AS ingresos
    FROM mov m
    JOIN public.productos p ON p.id = m.producto_id
    LEFT JOIN public.inventario i ON i.producto_id = m.producto_id AND i.drogueria_id = m.drogueria_id
    GROUP BY m.producto_id
  ) agg
  WHERE agg.unidades_equivalentes > 0 OR agg.ingresos > 0
  ORDER BY
    CASE WHEN p_orden = 'cantidad' THEN agg.cajas_equivalentes ELSE agg.ingresos END DESC,
    agg.unidades_equivalentes DESC,
    agg.producto_id
  LIMIT CASE WHEN p_limite IS NULL THEN NULL ELSE GREATEST(1, LEAST(p_limite, 1000)) END
$$;

-- 9. Ingresos por día netos de devoluciones (el día en que se devuelve).
CREATE OR REPLACE FUNCTION public.serie_ingresos_gastos(p_dias integer DEFAULT 7)
RETURNS TABLE (fecha date, ingresos numeric, gastos numeric)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  WITH rango AS (
    SELECT public.get_current_drogueria_id() AS tenant,
           (now() AT TIME ZONE 'America/Bogota')::date AS hoy,
           GREATEST(1, LEAST(COALESCE(p_dias, 7), 366)) AS n
  ), r AS (
    SELECT tenant, hoy, hoy - (n - 1) AS desde,
           ((hoy - (n - 1))::timestamp AT TIME ZONE 'America/Bogota') AS desde_ts
    FROM rango
  ), dias AS (
    SELECT generate_series(r.desde::timestamp, r.hoy::timestamp, interval '1 day')::date AS fecha FROM r
  ), ing AS (
    SELECT (f.created_at AT TIME ZONE 'America/Bogota')::date AS fecha, sum(COALESCE(f.total, 0)) AS v
    FROM public.facturas f, r
    WHERE f.drogueria_id = r.tenant AND f.estado_pago <> 'anulada' AND f.created_at >= r.desde_ts
    GROUP BY 1
  ), dev AS (
    SELECT (d.created_at AT TIME ZONE 'America/Bogota')::date AS fecha, sum(d.total) AS v
    FROM public.devoluciones d, r
    WHERE d.drogueria_id = r.tenant AND d.created_at >= r.desde_ts
    GROUP BY 1
  ), egr AS (
    SELECT y.fecha, sum(y.v) AS v
    FROM (
      SELECT (g.created_at AT TIME ZONE 'America/Bogota')::date AS fecha, COALESCE(g.monto, 0) AS v
      FROM public.gastos g, r
      WHERE g.drogueria_id = r.tenant AND g.created_at >= r.desde_ts
      UNION ALL
      SELECT (c.created_at AT TIME ZONE 'America/Bogota')::date, COALESCE(c.total, 0)
      FROM public.compras c, r
      WHERE c.drogueria_id = r.tenant AND c.created_at >= r.desde_ts
    ) y
    GROUP BY y.fecha
  )
  SELECT d.fecha, COALESCE(i.v, 0) - COALESCE(dv.v, 0), COALESCE(e.v, 0)
  FROM dias d
  LEFT JOIN ing i ON i.fecha = d.fecha
  LEFT JOIN dev dv ON dv.fecha = d.fecha
  LEFT JOIN egr e ON e.fecha = d.fecha
  ORDER BY d.fecha
$$;

-- 10. Ganancia real. Cada línea vendida aporta su venta sin IVA y su costo; cada
-- devolución la resta el día en que ocurre (si el producto no vuelve al inventario,
-- su costo no se recupera). Ventas anteriores sin costo guardado: costo actual
-- del producto (estimado = true).
CREATE OR REPLACE FUNCTION public.utilidad_movimientos(p_desde timestamptz, p_hasta timestamptz)
RETURNS TABLE (fecha date, producto_id uuid, cajas numeric, ventas numeric, costo numeric, estimado boolean)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  WITH t AS (SELECT public.get_current_drogueria_id() AS tenant)
  SELECT (f.created_at AT TIME ZONE 'America/Bogota')::date,
         d.producto_id,
         q.cajas,
         COALESCE(d.precio_unitario, 0),
         COALESCE(d.costo, round(q.cajas * GREATEST(COALESCE(i.precio_caja, 0), 0), 2)),
         d.costo IS NULL
  FROM t
  JOIN public.facturas f ON f.drogueria_id = t.tenant
  JOIN public.factura_detalles d ON d.factura_id = f.id
  LEFT JOIN public.inventario i ON i.producto_id = d.producto_id AND i.drogueria_id = d.drogueria_id
  CROSS JOIN LATERAL (
    SELECT COALESCE(d.cantidad_cajas, 0)
           + COALESCE(d.cantidad_blisters, 0)::numeric / GREATEST(COALESCE(i.blisters_por_caja, 1), 1)
           + COALESCE(d.cantidad_unidades, 0)::numeric
             / (GREATEST(COALESCE(i.blisters_por_caja, 1), 1) * GREATEST(COALESCE(i.unidades_por_blister, 1), 1))
             AS cajas
  ) q
  WHERE f.estado_pago <> 'anulada'
    AND f.created_at >= p_desde AND f.created_at < p_hasta
  UNION ALL
  SELECT (dv.created_at AT TIME ZONE 'America/Bogota')::date,
         (x->>'p')::uuid,
         -(COALESCE((x->>'c')::integer, 0)
           + COALESCE((x->>'b')::integer, 0)::numeric / GREATEST(COALESCE(i.blisters_por_caja, 1), 1)
           + COALESCE((x->>'u')::integer, 0)::numeric
             / (GREATEST(COALESCE(i.blisters_por_caja, 1), 1) * GREATEST(COALESCE(i.unidades_por_blister, 1), 1))),
         -COALESCE((x->>'neto')::numeric, 0),
         CASE WHEN dv.reintegrado THEN -COALESCE((x->>'costo')::numeric, 0) ELSE 0 END,
         dv.estimado
  FROM t
  JOIN public.devoluciones dv ON dv.drogueria_id = t.tenant
  CROSS JOIN LATERAL jsonb_array_elements(dv.items) x
  LEFT JOIN public.inventario i ON i.producto_id = (x->>'p')::uuid AND i.drogueria_id = dv.drogueria_id
  WHERE dv.created_at >= p_desde AND dv.created_at < p_hasta
$$;

-- Resumen para Reportes > Ganancias (solo administradores). Claves cortas para que
-- un año completo pese pocos KB: porDia {f: fecha, v: ventas, c: costo, g: gastos};
-- porProducto {id, n: nombre, q: cajas equivalentes, v: ventas, c: costo, e: estimado}.
CREATE OR REPLACE FUNCTION public.utilidad_resumen(p_desde date, p_hasta date)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_tenant uuid := public.get_current_drogueria_id();
  v_hoy date := (now() AT TIME ZONE 'America/Bogota')::date;
  v_desde date := COALESCE(p_desde, (now() AT TIME ZONE 'America/Bogota')::date);
  v_hasta date := COALESCE(p_hasta, (now() AT TIME ZONE 'America/Bogota')::date);
  v_desde_ts timestamptz;
  v_hasta_ts timestamptz;
  v_resultado jsonb;
BEGIN
  IF v_tenant IS NULL THEN RAISE EXCEPTION 'Cuenta inactiva o sin droguería'; END IF;
  IF COALESCE(public.get_current_user_role(), '') NOT IN ('admin', 'superadmin') THEN
    RAISE EXCEPTION 'Solo un administrador puede ver la ganancia';
  END IF;
  IF v_hasta < v_desde THEN
    RAISE EXCEPTION 'La fecha final debe ser igual o posterior a la inicial';
  END IF;
  IF v_hasta - v_desde > 366 THEN RAISE EXCEPTION 'El periodo máximo es de un año'; END IF;
  IF v_hasta > v_hoy THEN v_hasta := v_hoy; END IF;
  IF v_desde > v_hasta THEN v_desde := v_hasta; END IF;
  v_desde_ts := v_desde::timestamp AT TIME ZONE 'America/Bogota';
  v_hasta_ts := (v_hasta + 1)::timestamp AT TIME ZONE 'America/Bogota';

  WITH m AS (
    SELECT * FROM public.utilidad_movimientos(v_desde_ts, v_hasta_ts)
  ), g AS (
    SELECT (x.created_at AT TIME ZONE 'America/Bogota')::date AS fecha, sum(COALESCE(x.monto, 0)) AS v
    FROM public.gastos x
    WHERE x.drogueria_id = v_tenant AND x.created_at >= v_desde_ts AND x.created_at < v_hasta_ts
    GROUP BY 1
  ), dias AS (
    SELECT generate_series(v_desde::timestamp, v_hasta::timestamp, interval '1 day')::date AS fecha
  ), pd AS (
    SELECT d.fecha, COALESCE(sum(m.ventas), 0) AS ventas, COALESCE(sum(m.costo), 0) AS costo
    FROM dias d
    LEFT JOIN m ON m.fecha = d.fecha
    GROUP BY d.fecha
  ), pp AS (
    SELECT m.producto_id, sum(m.cajas) AS cajas, sum(m.ventas) AS ventas, sum(m.costo) AS costo,
           bool_or(m.estimado) AS estimado
    FROM m
    GROUP BY m.producto_id
  )
  SELECT jsonb_build_object(
    'desde', v_desde,
    'hasta', v_hasta,
    'totales', jsonb_build_object(
      'ventas', round(COALESCE((SELECT sum(ventas) FROM m), 0)),
      'costo', round(COALESCE((SELECT sum(costo) FROM m), 0)),
      'gastos', round(COALESCE((SELECT sum(v) FROM g), 0)),
      'devoluciones', round(COALESCE((SELECT -sum(ventas) FROM m WHERE ventas < 0), 0)),
      'lineasEstimadas', (SELECT count(*) FROM m WHERE estimado)
    ),
    'porDia', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
               'f', pd.fecha, 'v', round(pd.ventas), 'c', round(pd.costo), 'g', round(COALESCE(g.v, 0))
             ) ORDER BY pd.fecha), '[]'::jsonb)
      FROM pd
      LEFT JOIN g ON g.fecha = pd.fecha
    ),
    'porProducto', (
      SELECT COALESCE(jsonb_agg(jsonb_build_object(
               'id', x.producto_id, 'n', COALESCE(pr.nombre, 'Producto'), 'q', round(x.cajas, 2),
               'v', round(x.ventas), 'c', round(x.costo), 'e', x.estimado
             ) ORDER BY x.ventas - x.costo DESC, x.producto_id), '[]'::jsonb)
      FROM (SELECT * FROM pp ORDER BY ventas - costo DESC, producto_id LIMIT 1000) x
      LEFT JOIN public.productos pr ON pr.id = x.producto_id
    )
  )
  INTO v_resultado;

  RETURN v_resultado;
END;
$$;

-- 11. Planilla de temperatura y humedad relativa (Resolución 1403 de 2007): lectura
-- de la mañana y de la tarde del área de almacenamiento y, si la sede la usa, de la
-- nevera (cadena de frío). Rangos por sede; los valores por defecto son de referencia
-- y la app pide confirmarlos con el director técnico o regente.
ALTER TABLE public.droguerias
  ADD COLUMN IF NOT EXISTS config_ambiental jsonb NOT NULL
  DEFAULT '{"temp_min": 15, "temp_max": 30, "hum_max": 70, "nevera": false, "nevera_min": 2, "nevera_max": 8}'::jsonb;
ALTER TABLE public.droguerias DROP CONSTRAINT IF EXISTS droguerias_config_ambiental_check;
ALTER TABLE public.droguerias
  ADD CONSTRAINT droguerias_config_ambiental_check CHECK (jsonb_typeof(config_ambiental) = 'object');

CREATE TABLE IF NOT EXISTS public.registros_ambientales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  drogueria_id uuid NOT NULL REFERENCES public.droguerias(id) ON DELETE CASCADE,
  fecha date NOT NULL,
  jornada text NOT NULL CHECK (jornada IN ('manana', 'tarde')),
  area text NOT NULL DEFAULT 'ambiente' CHECK (area IN ('ambiente', 'nevera')),
  temperatura numeric(4,1) NOT NULL CHECK (temperatura BETWEEN -30 AND 60),
  humedad numeric(4,1) CHECK (humedad BETWEEN 0 AND 100),
  observaciones text CHECK (length(observaciones) <= 300),
  registrado_por uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  registrado_nombre text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT registros_ambientales_unico UNIQUE (drogueria_id, fecha, jornada, area)
);

-- Lectura para la sede; escribe registrar_lectura_ambiental; un administrador puede
-- borrar una lectura equivocada.
ALTER TABLE public.registros_ambientales ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS registros_ambientales_select_tenant ON public.registros_ambientales;
CREATE POLICY registros_ambientales_select_tenant ON public.registros_ambientales
  FOR SELECT TO authenticated
  USING (drogueria_id = (SELECT public.get_current_drogueria_id()));
DROP POLICY IF EXISTS registros_ambientales_admin_delete ON public.registros_ambientales;
CREATE POLICY registros_ambientales_admin_delete ON public.registros_ambientales
  FOR DELETE TO authenticated
  USING (
    drogueria_id = (SELECT public.get_current_drogueria_id())
    AND (SELECT public.get_current_user_role()) = ANY (ARRAY['admin', 'superadmin'])
  );
REVOKE ALL ON public.registros_ambientales FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON public.registros_ambientales TO authenticated;
GRANT ALL ON public.registros_ambientales TO service_role;

-- Registra (o corrige) una lectura. Vendedores: solo hoy y solo sus propias lecturas;
-- administradores: también los últimos 7 días y lecturas de otros (queda en el log).
CREATE OR REPLACE FUNCTION public.registrar_lectura_ambiental(
  p_jornada text,
  p_area text,
  p_temperatura numeric,
  p_humedad numeric DEFAULT NULL,
  p_observaciones text DEFAULT NULL,
  p_fecha date DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_profile record;
  v_hoy date := (now() AT TIME ZONE 'America/Bogota')::date;
  v_fecha date := COALESCE(p_fecha, (now() AT TIME ZONE 'America/Bogota')::date);
  v_jornada text := lower(trim(COALESCE(p_jornada, '')));
  v_area text := lower(trim(COALESCE(p_area, 'ambiente')));
  v_obs text := NULLIF(trim(COALESCE(p_observaciones, '')), '');
  v_es_admin boolean;
  v_previo record;
  v_row public.registros_ambientales;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Usuario no autenticado'; END IF;
  SELECT role, status, drogueria_id, full_name, username INTO v_profile
  FROM public.profiles WHERE id = v_user_id;
  IF NOT FOUND OR v_profile.status IS DISTINCT FROM 'activo' OR v_profile.drogueria_id IS NULL THEN
    RAISE EXCEPTION 'Cuenta inactiva o sin droguería';
  END IF;
  v_es_admin := v_profile.role IN ('admin', 'superadmin');
  IF v_profile.role <> 'superadmin' AND EXISTS (
    SELECT 1 FROM public.droguerias d
    WHERE d.id = v_profile.drogueria_id
      AND (d.estado = 'suspendido' OR (d.fecha_vencimiento IS NOT NULL AND d.fecha_vencimiento < v_hoy))
  ) THEN
    RAISE EXCEPTION 'El servicio de la droguería está suspendido o vencido';
  END IF;

  IF v_jornada NOT IN ('manana', 'tarde') THEN RAISE EXCEPTION 'Jornada inválida: usa mañana o tarde'; END IF;
  IF v_area NOT IN ('ambiente', 'nevera') THEN RAISE EXCEPTION 'Área inválida'; END IF;
  IF p_temperatura IS NULL OR p_temperatura < -30 OR p_temperatura > 60 THEN
    RAISE EXCEPTION 'La temperatura debe estar entre -30 °C y 60 °C';
  END IF;
  IF v_area = 'ambiente' AND p_humedad IS NULL THEN
    RAISE EXCEPTION 'Registra también la humedad relativa del área';
  END IF;
  IF p_humedad IS NOT NULL AND (p_humedad < 0 OR p_humedad > 100) THEN
    RAISE EXCEPTION 'La humedad relativa debe estar entre 0%% y 100%%';
  END IF;
  IF length(COALESCE(v_obs, '')) > 300 THEN
    RAISE EXCEPTION 'Las observaciones admiten máximo 300 caracteres';
  END IF;
  IF v_fecha > v_hoy THEN RAISE EXCEPTION 'No se pueden registrar lecturas de días futuros'; END IF;
  IF v_fecha < v_hoy AND (NOT v_es_admin OR v_fecha < v_hoy - 7) THEN
    RAISE EXCEPTION 'Solo un administrador puede completar lecturas de los últimos 7 días';
  END IF;

  SELECT id, registrado_por, temperatura, humedad INTO v_previo
  FROM public.registros_ambientales
  WHERE drogueria_id = v_profile.drogueria_id AND fecha = v_fecha AND jornada = v_jornada AND area = v_area
  FOR UPDATE;
  IF FOUND AND v_previo.registrado_por IS DISTINCT FROM v_user_id AND NOT v_es_admin THEN
    RAISE EXCEPTION 'Esta lectura ya la registró otra persona; un administrador puede corregirla';
  END IF;

  INSERT INTO public.registros_ambientales (
    drogueria_id, fecha, jornada, area, temperatura, humedad, observaciones,
    registrado_por, registrado_nombre
  ) VALUES (
    v_profile.drogueria_id, v_fecha, v_jornada, v_area, round(p_temperatura, 1),
    CASE WHEN p_humedad IS NULL THEN NULL ELSE round(p_humedad, 1) END, v_obs,
    v_user_id, COALESCE(NULLIF(trim(COALESCE(v_profile.full_name, '')), ''), v_profile.username, 'Usuario')
  )
  ON CONFLICT (drogueria_id, fecha, jornada, area) DO UPDATE
  SET temperatura = EXCLUDED.temperatura,
      humedad = EXCLUDED.humedad,
      observaciones = EXCLUDED.observaciones,
      registrado_por = EXCLUDED.registrado_por,
      registrado_nombre = EXCLUDED.registrado_nombre,
      updated_at = now()
  RETURNING * INTO v_row;

  -- Las correcciones quedan en el log con el valor anterior.
  IF v_previo.id IS NOT NULL THEN
    INSERT INTO public.logs_actividad (
      drogueria_id, usuario_id, accion, detalles, tipo_entidad, entidad_id
    ) VALUES (
      v_profile.drogueria_id, v_user_id, 'CORRECCION_PLANILLA',
      'Lectura ' || v_area || ' ' || v_jornada || ' del ' || v_fecha || ': antes '
        || v_previo.temperatura || ' °C' || COALESCE(' / ' || v_previo.humedad || '%', '')
        || ', ahora ' || v_row.temperatura || ' °C' || COALESCE(' / ' || v_row.humedad || '%', ''),
      'PLANILLA', v_row.id::text
    );
  END IF;

  RETURN to_jsonb(v_row);
END;
$$;

-- Rangos de la planilla por sede (solo administradores).
CREATE OR REPLACE FUNCTION public.actualizar_config_ambiental(p_config jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_profile record;
  v_tmin numeric;
  v_tmax numeric;
  v_hmax numeric;
  v_nmin numeric;
  v_nmax numeric;
  v_nevera boolean;
  v_config jsonb;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Usuario no autenticado'; END IF;
  SELECT role, status, drogueria_id INTO v_profile FROM public.profiles WHERE id = v_user_id;
  IF NOT FOUND OR v_profile.status IS DISTINCT FROM 'activo'
     OR v_profile.role NOT IN ('admin', 'superadmin') OR v_profile.drogueria_id IS NULL THEN
    RAISE EXCEPTION 'Solo un administrador puede cambiar los rangos de la planilla';
  END IF;
  IF p_config IS NULL OR jsonb_typeof(p_config) <> 'object' THEN
    RAISE EXCEPTION 'Configuración inválida';
  END IF;

  BEGIN
    v_tmin := (p_config->>'temp_min')::numeric;
    v_tmax := (p_config->>'temp_max')::numeric;
    v_hmax := (p_config->>'hum_max')::numeric;
    v_nmin := (p_config->>'nevera_min')::numeric;
    v_nmax := (p_config->>'nevera_max')::numeric;
    v_nevera := COALESCE((p_config->>'nevera')::boolean, false);
  EXCEPTION WHEN others THEN
    RAISE EXCEPTION 'Los rangos de la planilla deben ser números';
  END;

  IF v_tmin IS NULL OR v_tmax IS NULL OR v_tmin < -10 OR v_tmax > 50 OR v_tmin >= v_tmax THEN
    RAISE EXCEPTION 'Rango de temperatura inválido: el mínimo debe ser menor que el máximo (entre -10 °C y 50 °C)';
  END IF;
  IF v_hmax IS NULL OR v_hmax < 10 OR v_hmax > 100 THEN
    RAISE EXCEPTION 'La humedad máxima debe estar entre 10%% y 100%%';
  END IF;
  IF v_nmin IS NULL OR v_nmax IS NULL OR v_nmin < -30 OR v_nmax > 25 OR v_nmin >= v_nmax THEN
    RAISE EXCEPTION 'Rango de la nevera inválido: el mínimo debe ser menor que el máximo (entre -30 °C y 25 °C)';
  END IF;

  v_config := jsonb_build_object(
    'temp_min', round(v_tmin, 1), 'temp_max', round(v_tmax, 1), 'hum_max', round(v_hmax, 1),
    'nevera', v_nevera, 'nevera_min', round(v_nmin, 1), 'nevera_max', round(v_nmax, 1)
  );
  UPDATE public.droguerias SET config_ambiental = v_config WHERE id = v_profile.drogueria_id;

  INSERT INTO public.logs_actividad (
    drogueria_id, usuario_id, accion, detalles, tipo_entidad, entidad_id
  ) VALUES (
    v_profile.drogueria_id, v_user_id, 'CONFIG_PLANILLA',
    'Rangos de la planilla: ' || v_config::text, 'DROGUERIA', v_profile.drogueria_id::text
  );

  RETURN v_config;
END;
$$;

-- 12. Devoluciones al proveedor (vencidos, averiados): sacan el stock del lote y
-- quedan pendientes hasta registrar la nota crédito del proveedor (o su rechazo).
CREATE TABLE IF NOT EXISTS public.devoluciones_proveedor (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  drogueria_id uuid NOT NULL REFERENCES public.droguerias(id) ON DELETE CASCADE,
  proveedor_id uuid REFERENCES public.proveedores(id) ON DELETE SET NULL,
  proveedor_nombre text NOT NULL,
  inventario_id uuid REFERENCES public.inventario(id) ON DELETE SET NULL,
  producto_id uuid REFERENCES public.productos(id) ON DELETE SET NULL,
  producto_nombre text NOT NULL,
  lote_id uuid REFERENCES public.inventario_lotes(id) ON DELETE SET NULL,
  lote text NOT NULL,
  fecha_vencimiento date,
  cajas integer NOT NULL DEFAULT 0 CHECK (cajas >= 0),
  blisters integer NOT NULL DEFAULT 0 CHECK (blisters >= 0),
  unidades integer NOT NULL DEFAULT 0 CHECK (unidades >= 0),
  costo_total numeric NOT NULL DEFAULT 0 CHECK (costo_total >= 0),
  motivo text NOT NULL CHECK (motivo IN ('vencido', 'averiado', 'otro')),
  detalle text CHECK (length(detalle) <= 300),
  estado text NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'acreditada', 'rechazada')),
  nota_credito_numero text CHECK (length(nota_credito_numero) <= 60),
  nota_credito_valor numeric CHECK (nota_credito_valor >= 0),
  resolucion_detalle text CHECK (length(resolucion_detalle) <= 300),
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  resuelta_por uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  resuelta_at timestamptz,
  CONSTRAINT devoluciones_proveedor_cantidad_check CHECK (cajas + blisters + unidades > 0)
);
CREATE INDEX IF NOT EXISTS idx_devoluciones_proveedor_tenant_fecha
  ON public.devoluciones_proveedor (drogueria_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_devoluciones_proveedor_proveedor
  ON public.devoluciones_proveedor (proveedor_id);

ALTER TABLE public.devoluciones_proveedor ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS devoluciones_proveedor_select_tenant ON public.devoluciones_proveedor;
CREATE POLICY devoluciones_proveedor_select_tenant ON public.devoluciones_proveedor
  FOR SELECT TO authenticated
  USING (drogueria_id = (SELECT public.get_current_drogueria_id()));
REVOKE ALL ON public.devoluciones_proveedor FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.devoluciones_proveedor TO authenticated;
GRANT ALL ON public.devoluciones_proveedor TO service_role;

-- Saca del lote (también vencido) lo que se devuelve, destapando dentro del mismo lote.
CREATE OR REPLACE FUNCTION public.devolver_a_proveedor_tx(
  p_lote_id uuid,
  p_proveedor_id uuid,
  p_cajas integer,
  p_blisters integer,
  p_unidades integer,
  p_motivo text,
  p_detalle text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_profile record;
  v_inventario_id uuid;
  v_inv record;
  v_lote record;
  v_prov record;
  v_rc integer := COALESCE(p_cajas, 0);
  v_rb integer := COALESCE(p_blisters, 0);
  v_ru integer := COALESCE(p_unidades, 0);
  v_c integer;
  v_b integer;
  v_u integer;
  v_need integer;
  v_open integer;
  v_unidades bigint;
  v_costo_caja numeric;
  v_costo numeric;
  v_motivo text := lower(trim(COALESCE(p_motivo, '')));
  v_detalle text := NULLIF(trim(COALESCE(p_detalle, '')), '');
  v_id uuid;
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Usuario no autenticado'; END IF;
  SELECT role, status, drogueria_id, full_name INTO v_profile FROM public.profiles WHERE id = v_user_id;
  IF NOT FOUND OR v_profile.status IS DISTINCT FROM 'activo'
     OR v_profile.role NOT IN ('admin', 'superadmin') OR v_profile.drogueria_id IS NULL THEN
    RAISE EXCEPTION 'Solo un administrador puede registrar devoluciones al proveedor';
  END IF;
  IF v_profile.role <> 'superadmin' AND EXISTS (
    SELECT 1 FROM public.droguerias d
    WHERE d.id = v_profile.drogueria_id
      AND (d.estado = 'suspendido'
           OR (d.fecha_vencimiento IS NOT NULL
               AND d.fecha_vencimiento < (now() AT TIME ZONE 'America/Bogota')::date))
  ) THEN
    RAISE EXCEPTION 'El servicio de la droguería está suspendido o vencido';
  END IF;
  IF v_motivo NOT IN ('vencido', 'averiado', 'otro') THEN
    RAISE EXCEPTION 'Motivo inválido: usa vencido, averiado u otro';
  END IF;
  IF v_motivo = 'otro' AND v_detalle IS NULL THEN
    RAISE EXCEPTION 'Describe el motivo de la devolución';
  END IF;
  IF length(COALESCE(v_detalle, '')) > 300 THEN
    RAISE EXCEPTION 'El detalle admite máximo 300 caracteres';
  END IF;
  IF v_rc < 0 OR v_rb < 0 OR v_ru < 0 OR v_rc > 100000 OR v_rb > 100000 OR v_ru > 100000
     OR v_rc + v_rb + v_ru = 0 THEN
    RAISE EXCEPTION 'Cantidades inválidas';
  END IF;

  SELECT id, nombre INTO v_prov FROM public.proveedores
  WHERE id = p_proveedor_id AND drogueria_id = v_profile.drogueria_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Proveedor no encontrado en esta droguería'; END IF;

  SELECT inventario_id INTO v_inventario_id FROM public.inventario_lotes
  WHERE id = p_lote_id AND drogueria_id = v_profile.drogueria_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Lote no encontrado en esta droguería'; END IF;

  -- Mismo orden de bloqueo que las ventas: inventario y luego el lote.
  SELECT i.id, i.producto_id, i.precio_caja,
         GREATEST(COALESCE(i.blisters_por_caja, 1), 1) AS bpc,
         GREATEST(COALESCE(i.unidades_por_blister, 1), 1) AS upb,
         COALESCE(p.nombre, 'Producto') AS nombre
  INTO v_inv
  FROM public.inventario i
  LEFT JOIN public.productos p ON p.id = i.producto_id
  WHERE i.id = v_inventario_id
  FOR UPDATE OF i;
  SELECT * INTO v_lote FROM public.inventario_lotes WHERE id = p_lote_id FOR UPDATE;

  v_c := v_lote.cajas;
  v_b := v_lote.blisters;
  v_u := v_lote.unidades;
  IF v_rc > v_c
     OR v_rc::bigint * v_inv.bpc + v_rb > v_c::bigint * v_inv.bpc + v_b
     OR (v_rc::bigint * v_inv.bpc + v_rb) * v_inv.upb + v_ru
        > (v_c::bigint * v_inv.bpc + v_b) * v_inv.upb + v_u THEN
    RAISE EXCEPTION 'El lote % no tiene esa cantidad', v_lote.lote;
  END IF;

  -- Cajas; blísteres destapando cajas; unidades destapando blísteres y luego cajas.
  v_c := v_c - v_rc;
  IF v_b < v_rb THEN
    v_open := CEIL((v_rb - v_b)::numeric / v_inv.bpc)::integer;
    v_c := v_c - v_open;
    v_b := v_b + v_open * v_inv.bpc;
  END IF;
  v_b := v_b - v_rb;
  IF v_u < v_ru THEN
    v_open := LEAST(v_b, CEIL((v_ru - v_u)::numeric / v_inv.upb)::integer);
    v_b := v_b - v_open;
    v_u := v_u + v_open * v_inv.upb;
    IF v_u < v_ru THEN
      v_need := v_ru - v_u;
      v_open := CEIL(v_need::numeric / (v_inv.bpc * v_inv.upb))::integer;
      v_c := v_c - v_open;
      v_b := v_b + v_open * v_inv.bpc;
      v_open := CEIL(v_need::numeric / v_inv.upb)::integer;
      v_b := v_b - v_open;
      v_u := v_u + v_open * v_inv.upb;
    END IF;
  END IF;
  v_u := v_u - v_ru;
  IF v_c < 0 OR v_b < 0 OR v_u < 0 THEN
    RAISE EXCEPTION 'El lote % no tiene esa cantidad', v_lote.lote;
  END IF;

  v_unidades := (v_rc::bigint * v_inv.bpc + v_rb) * v_inv.upb + v_ru;
  v_costo_caja := CASE WHEN v_lote.costo_caja > 0 THEN v_lote.costo_caja
                       ELSE GREATEST(COALESCE(v_inv.precio_caja, 0), 0) END;
  v_costo := round(v_unidades * v_costo_caja / (v_inv.bpc * v_inv.upb), 2);

  UPDATE public.inventario_lotes
  SET cajas = v_c, blisters = v_b, unidades = v_u, updated_at = now()
  WHERE id = p_lote_id;
  PERFORM public.sync_inventario_from_lotes(v_inventario_id);

  INSERT INTO public.devoluciones_proveedor (
    drogueria_id, proveedor_id, proveedor_nombre, inventario_id, producto_id, producto_nombre,
    lote_id, lote, fecha_vencimiento, cajas, blisters, unidades, costo_total, motivo, detalle, created_by
  ) VALUES (
    v_profile.drogueria_id, v_prov.id, v_prov.nombre, v_inventario_id, v_inv.producto_id, v_inv.nombre,
    p_lote_id, v_lote.lote, v_lote.fecha_vencimiento, v_rc, v_rb, v_ru, v_costo, v_motivo, v_detalle, v_user_id
  )
  RETURNING id INTO v_id;

  INSERT INTO public.auditoria_inventario (
    drogueria_id, inventario_id, operador, accion, campo_modificado, valor_anterior, valor_nuevo, detalles
  ) VALUES (
    v_profile.drogueria_id, v_inventario_id, COALESCE(v_profile.full_name, 'Administrador'),
    'DEVOLUCION_PROVEEDOR', 'lote',
    jsonb_build_object('lote', v_lote.lote, 'cajas', v_lote.cajas, 'blisters', v_lote.blisters,
                       'unidades', v_lote.unidades)::text,
    jsonb_build_object('cajas', v_c, 'blisters', v_b, 'unidades', v_u)::text,
    'Devolución a ' || v_prov.nombre || ' del lote ' || v_lote.lote || ': '
      || v_rc || 'C ' || v_rb || 'B ' || v_ru || 'U (' || v_motivo || ')'
  );

  INSERT INTO public.logs_actividad (
    drogueria_id, usuario_id, accion, detalles, tipo_entidad, entidad_id
  ) VALUES (
    v_profile.drogueria_id, v_user_id, 'DEVOLUCION_PROVEEDOR',
    'Devolución a ' || v_prov.nombre || ': ' || v_inv.nombre || ' lote ' || v_lote.lote || ' — '
      || v_rc || 'C ' || v_rb || 'B ' || v_ru || 'U, costo $' || round(v_costo) || ' (' || v_motivo || ')',
    'INVENTARIO', v_inventario_id::text
  );

  RETURN jsonb_build_object('id', v_id, 'costo_total', v_costo, 'estado', 'pendiente');
END;
$$;

-- Cierra una devolución pendiente: 'acreditada' con número y valor de la nota crédito,
-- o 'rechazada' si el proveedor no la aceptó (el producto ya salió del inventario).
CREATE OR REPLACE FUNCTION public.resolver_devolucion_proveedor_tx(
  p_id uuid,
  p_estado text,
  p_nota_numero text DEFAULT NULL,
  p_nota_valor numeric DEFAULT NULL,
  p_detalle text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_profile record;
  v_dev record;
  v_estado text := lower(trim(COALESCE(p_estado, '')));
  v_numero text := NULLIF(trim(COALESCE(p_nota_numero, '')), '');
  v_detalle text := NULLIF(trim(COALESCE(p_detalle, '')), '');
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Usuario no autenticado'; END IF;
  SELECT role, status, drogueria_id INTO v_profile FROM public.profiles WHERE id = v_user_id;
  IF NOT FOUND OR v_profile.status IS DISTINCT FROM 'activo'
     OR v_profile.role NOT IN ('admin', 'superadmin') OR v_profile.drogueria_id IS NULL THEN
    RAISE EXCEPTION 'Solo un administrador puede registrar la nota crédito';
  END IF;
  IF v_estado NOT IN ('acreditada', 'rechazada') THEN RAISE EXCEPTION 'Estado inválido'; END IF;
  IF v_estado = 'acreditada' AND (v_numero IS NULL OR length(v_numero) > 60) THEN
    RAISE EXCEPTION 'Escribe el número de la nota crédito (máximo 60 caracteres)';
  END IF;
  IF v_estado = 'acreditada' AND (p_nota_valor IS NULL OR p_nota_valor < 0 OR p_nota_valor > 999999999999) THEN
    RAISE EXCEPTION 'Escribe el valor de la nota crédito';
  END IF;
  IF length(COALESCE(v_detalle, '')) > 300 THEN
    RAISE EXCEPTION 'El detalle admite máximo 300 caracteres';
  END IF;

  SELECT id, estado, proveedor_nombre, producto_nombre, lote INTO v_dev
  FROM public.devoluciones_proveedor
  WHERE id = p_id AND drogueria_id = v_profile.drogueria_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Devolución no encontrada en esta droguería'; END IF;
  IF v_dev.estado <> 'pendiente' THEN RAISE EXCEPTION 'Esta devolución ya fue resuelta'; END IF;

  UPDATE public.devoluciones_proveedor
  SET estado = v_estado,
      nota_credito_numero = CASE WHEN v_estado = 'acreditada' THEN v_numero END,
      nota_credito_valor = CASE WHEN v_estado = 'acreditada' THEN round(p_nota_valor, 2) END,
      resolucion_detalle = v_detalle,
      resuelta_por = v_user_id,
      resuelta_at = now()
  WHERE id = p_id;

  INSERT INTO public.logs_actividad (
    drogueria_id, usuario_id, accion, detalles, tipo_entidad, entidad_id
  ) VALUES (
    v_profile.drogueria_id, v_user_id,
    CASE WHEN v_estado = 'acreditada' THEN 'NOTA_CREDITO_PROVEEDOR' ELSE 'DEVOLUCION_PROVEEDOR_RECHAZADA' END,
    CASE
      WHEN v_estado = 'acreditada' THEN
        'Nota crédito ' || v_numero || ' de ' || v_dev.proveedor_nombre || ' por $' || round(p_nota_valor)
          || ' (' || v_dev.producto_nombre || ', lote ' || v_dev.lote || ')'
      ELSE
        v_dev.proveedor_nombre || ' rechazó la devolución de ' || v_dev.producto_nombre || ', lote ' || v_dev.lote
          || COALESCE(' — ' || v_detalle, '')
    END,
    'DEVOLUCION_PROVEEDOR', p_id::text
  );

  RETURN jsonb_build_object('id', p_id, 'estado', v_estado);
END;
$$;

-- 13. Dashboard: igual a 20261127000002 con ventas y cartera netas de devoluciones,
-- más la ganancia de hoy y los primeros pasos (solo administradores) y el estado de
-- la planilla de hoy.
CREATE OR REPLACE FUNCTION public.dashboard_resumen()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_tenant uuid := public.get_current_drogueria_id();
  v_es_admin boolean := COALESCE(public.get_current_user_role(), '') IN ('admin', 'superadmin');
  v_hoy date := (now() AT TIME ZONE 'America/Bogota')::date;
  v_limite90 date := ((now() + interval '90 days') AT TIME ZONE 'America/Bogota')::date;
  v_desde14 timestamptz;
  v_desde30 timestamptz;
  v_inventario jsonb;
  v_ventas jsonb;
  v_serie jsonb;
  v_cartera jsonb;
  v_top jsonb;
  v_usuarios bigint;
  v_utilidad jsonb;
  v_planilla jsonb;
  v_pasos jsonb;
BEGIN
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'Cuenta inactiva o sin droguería';
  END IF;
  v_desde14 := (v_hoy - 13)::timestamp AT TIME ZONE 'America/Bogota';
  v_desde30 := (v_hoy - 30)::timestamp AT TIME ZONE 'America/Bogota';

  -- Inventario evaluado por lote: solo el stock vigente cuenta como disponible.
  WITH inv AS (
    SELECT i.id, COALESCE(p.codigo, '') AS codigo, COALESCE(NULLIF(p.nombre, ''), 'Producto') AS nombre,
           i.lote, i.fecha_vencimiento, i.cajas, i.blisters, i.unidades,
           GREATEST(COALESCE(i.blisters_por_caja, 1), 1) AS bpc,
           GREATEST(COALESCE(i.unidades_por_blister, 1), 1) AS upb,
           COALESCE(i.stock_minimo, 2) AS minimo,
           COALESCE(i.precio_caja, 0) AS costo,
           public.pos_precio_venta(i.precio_caja, i.porcentaje_ganancia::numeric) AS pv
    FROM public.inventario i
    JOIN public.productos p ON p.id = i.producto_id
    WHERE i.drogueria_id = v_tenant
  ), lotes AS (
    SELECT l.inventario_id, l.id::text AS lote_key, l.lote, l.fecha_vencimiento AS fv,
           GREATEST(l.cajas, 0) AS c, GREATEST(l.blisters, 0) AS b, GREATEST(l.unidades, 0) AS u
    FROM public.inventario_lotes l
    WHERE l.drogueria_id = v_tenant
    UNION ALL
    -- Inventarios antiguos sin lotes: la fila de inventario cuenta como lote único.
    SELECT inv.id, inv.id::text, inv.lote, inv.fecha_vencimiento,
           GREATEST(COALESCE(inv.cajas, 0), 0), GREATEST(COALESCE(inv.blisters, 0), 0),
           GREATEST(COALESCE(inv.unidades, 0), 0)
    FROM inv
    WHERE NOT EXISTS (SELECT 1 FROM public.inventario_lotes x WHERE x.inventario_id = inv.id)
  ), lu AS (
    SELECT inv.id AS inv_id, inv.codigo, inv.nombre, inv.minimo, inv.costo, inv.pv,
           inv.bpc, inv.upb, lt.lote_key, lt.lote, lt.fv, lt.c,
           (lt.c::bigint * inv.bpc * inv.upb + lt.b::bigint * inv.upb + lt.u)::numeric AS unidades,
           (lt.fv IS NOT NULL AND lt.fv < v_hoy) AS vencido
    FROM lotes lt
    JOIN inv ON inv.id = lt.inventario_id
    WHERE lt.c::bigint * inv.bpc * inv.upb + lt.b::bigint * inv.upb + lt.u > 0
  ), por_item AS (
    SELECT inv.id, inv.codigo, inv.nombre, inv.lote, inv.fecha_vencimiento, inv.minimo,
           COALESCE(sum(lu.c) FILTER (WHERE NOT lu.vencido), 0) AS cajas_vigentes,
           COALESCE(sum(lu.unidades / (lu.bpc * lu.upb)) FILTER (WHERE NOT lu.vencido), 0) AS cajas_equiv
    FROM inv
    LEFT JOIN lu ON lu.inv_id = inv.id
    GROUP BY inv.id, inv.codigo, inv.nombre, inv.lote, inv.fecha_vencimiento, inv.minimo
  )
  SELECT jsonb_build_object(
    'totalProductos', (SELECT count(*) FROM inv),
    'totalUnidadesDisponibles', COALESCE((SELECT sum(unidades) FROM lu WHERE NOT vencido), 0),
    'valorInventarioCosto', round(COALESCE((SELECT sum(unidades / (bpc * upb) * costo) FROM lu WHERE NOT vencido), 0)),
    'valorInventarioVenta', round(COALESCE((SELECT sum(unidades / (bpc * upb) * pv) FROM lu WHERE NOT vencido), 0)),
    'vencidos', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'id', a.inv_id || ':' || a.lote_key, 'nombre', a.nombre, 'codigo', a.codigo,
               'lote', a.lote, 'fechaVencimiento', a.fv, 'cajas', a.c, 'stockMinimo', a.minimo,
               'tipo', 'vencido') ORDER BY a.fv, a.inv_id, a.lote_key)
      FROM (SELECT * FROM lu WHERE vencido ORDER BY fv, inv_id, lote_key LIMIT 10) a
    ), '[]'::jsonb),
    'porVencer', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'id', a.inv_id || ':' || a.lote_key, 'nombre', a.nombre, 'codigo', a.codigo,
               'lote', a.lote, 'fechaVencimiento', a.fv, 'cajas', a.c, 'stockMinimo', a.minimo,
               'tipo', 'por_vencer') ORDER BY a.fv, a.inv_id, a.lote_key)
      FROM (SELECT * FROM lu WHERE NOT vencido AND fv IS NOT NULL AND fv <= v_limite90
            ORDER BY fv, inv_id, lote_key LIMIT 10) a
    ), '[]'::jsonb),
    'stockBajo', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'id', a.id::text, 'nombre', a.nombre, 'codigo', a.codigo, 'lote', a.lote,
               'fechaVencimiento', a.fecha_vencimiento, 'cajas', a.cajas_vigentes,
               'stockMinimo', a.minimo, 'tipo', 'stock_bajo') ORDER BY a.cajas_vigentes, a.id)
      FROM (SELECT * FROM por_item WHERE cajas_equiv <= minimo ORDER BY cajas_vigentes, id LIMIT 10) a
    ), '[]'::jsonb),
    'conteoVencidos', (SELECT count(*) FROM lu WHERE vencido),
    'conteoPorVencer', (SELECT count(*) FROM lu WHERE NOT vencido AND fv IS NOT NULL AND fv <= v_limite90),
    'conteoStockBajo', (SELECT count(*) FROM por_item WHERE cajas_equiv <= minimo),
    'productosConVencidos', (SELECT count(DISTINCT inv_id) FROM lu WHERE vencido)
  )
  INTO v_inventario;

  -- Ventas de 14 días netas de devoluciones (cada devolución cuenta el día en que
  -- ocurre y resta del medio de pago con que se reembolsó).
  WITH f AS (
    SELECT fa.id, fa.numero, fa.cliente_nombre, COALESCE(fa.total, 0) AS total, fa.metodo_pago,
           fa.tipo_venta, fa.estado_pago, fa.created_at, COALESCE(fa.total_devuelto, 0) AS devuelto,
           (fa.created_at AT TIME ZONE 'America/Bogota')::date AS dia,
           CASE
             WHEN fa.estado_pago IS DISTINCT FROM 'pagado' THEN 0
             WHEN fa.tipo_venta IS DISTINCT FROM 'contado'
                  AND (COALESCE(fa.monto_abonado, 0) > 0 OR COALESCE(fa.total_devuelto, 0) > 0) THEN 0
             WHEN fa.metodo_pago = 'mixto' THEN COALESCE(fa.pago_efectivo, 0)
             WHEN fa.metodo_pago = 'efectivo' THEN
               CASE WHEN COALESCE(fa.pago_efectivo, 0) > 0 THEN fa.pago_efectivo ELSE COALESCE(fa.total, 0) END
             ELSE 0
           END AS ef,
           CASE
             WHEN fa.metodo_pago = 'mixto' THEN COALESCE(fa.pago_transferencia, 0)
             WHEN fa.metodo_pago = 'transferencia' AND fa.tipo_venta IS DISTINCT FROM 'credito' THEN COALESCE(fa.total, 0)
             ELSE 0
           END AS trf,
           CASE
             WHEN fa.metodo_pago = 'mixto' THEN COALESCE(fa.pago_tarjeta, 0)
             WHEN fa.metodo_pago = 'tarjeta' AND fa.tipo_venta IS DISTINCT FROM 'credito' THEN COALESCE(fa.total, 0)
             ELSE 0
           END AS tar,
           CASE
             WHEN fa.tipo_venta = 'credito' THEN
               GREATEST(0, COALESCE(fa.total, 0) - COALESCE(fa.total_devuelto, 0) - COALESCE(fa.monto_abonado, 0))
             ELSE 0
           END AS cred
    FROM public.facturas fa
    WHERE fa.drogueria_id = v_tenant
      AND fa.estado_pago <> 'anulada'
      AND fa.created_at >= v_desde14
  ), dv AS (
    SELECT (d.created_at AT TIME ZONE 'America/Bogota')::date AS dia,
           d.total,
           CASE WHEN d.metodo_reembolso = 'efectivo' THEN d.reembolso ELSE 0 END AS ef,
           CASE WHEN d.metodo_reembolso = 'transferencia' THEN d.reembolso ELSE 0 END AS trf,
           CASE WHEN d.metodo_reembolso = 'tarjeta' THEN d.reembolso ELSE 0 END AS tar
    FROM public.devoluciones d
    WHERE d.drogueria_id = v_tenant
      AND d.created_at >= v_desde14
  )
  SELECT jsonb_build_object(
    'ventasHoy', COALESCE((SELECT sum(total) FROM f WHERE dia = v_hoy), 0)
                 - COALESCE((SELECT sum(total) FROM dv WHERE dia = v_hoy), 0),
    'ventasAyer', COALESCE((SELECT sum(total) FROM f WHERE dia = v_hoy - 1), 0)
                  - COALESCE((SELECT sum(total) FROM dv WHERE dia = v_hoy - 1), 0),
    'facturasHoyCount', (SELECT count(*) FROM f WHERE dia = v_hoy),
    'devolucionesHoy', COALESCE((SELECT sum(total) FROM dv WHERE dia = v_hoy), 0),
    'efectivoHoy', GREATEST(0, COALESCE((SELECT sum(ef) FROM f WHERE dia = v_hoy), 0)
                               - COALESCE((SELECT sum(ef) FROM dv WHERE dia = v_hoy), 0)),
    'digitalHoy', GREATEST(0, COALESCE((SELECT sum(trf + tar) FROM f WHERE dia = v_hoy), 0)
                              - COALESCE((SELECT sum(trf + tar) FROM dv WHERE dia = v_hoy), 0)),
    'pagoEfectivoPeriodo', GREATEST(0, COALESCE((SELECT sum(ef) FROM f), 0) - COALESCE((SELECT sum(ef) FROM dv), 0)),
    'pagoTransferenciaPeriodo', GREATEST(0, COALESCE((SELECT sum(trf) FROM f), 0) - COALESCE((SELECT sum(trf) FROM dv), 0)),
    'pagoTarjetaPeriodo', GREATEST(0, COALESCE((SELECT sum(tar) FROM f), 0) - COALESCE((SELECT sum(tar) FROM dv), 0)),
    'pagoCreditoPeriodo', COALESCE((SELECT sum(cred) FROM f), 0),
    'recientes', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'id', r.id, 'numero', r.numero, 'clienteNombre', r.cliente_nombre,
               'metodoPago', r.metodo_pago, 'tipoVenta', r.tipo_venta, 'estadoPago', r.estado_pago,
               'total', r.total, 'totalDevuelto', r.devuelto, 'createdAt', r.created_at)
             ORDER BY r.created_at DESC, r.id DESC)
      FROM (SELECT * FROM f ORDER BY created_at DESC, id DESC LIMIT 5) r
    ), '[]'::jsonb)
  )
  INTO v_ventas;

  SELECT COALESCE(jsonb_agg(jsonb_build_object('fecha', s.fecha, 'ingresos', s.ingresos, 'gastos', s.gastos)
                            ORDER BY s.fecha), '[]'::jsonb)
  INTO v_serie
  FROM public.serie_ingresos_gastos(14) s;

  SELECT jsonb_build_object(
    'total', COALESCE(sum(GREATEST(0, COALESCE(fa.total, 0) - COALESCE(fa.total_devuelto, 0)
                                     - COALESCE(fa.monto_abonado, 0))), 0),
    'count', count(*)
  )
  INTO v_cartera
  FROM public.facturas fa
  WHERE fa.drogueria_id = v_tenant AND fa.estado_pago = 'pendiente';

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'id', t.producto_id, 'nombre', t.nombre, 'unidadesEquiv', t.unidades_equivalentes,
           'cajasEquiv', t.cajas_equivalentes, 'ingresos', t.ingresos)), '[]'::jsonb)
  INTO v_top
  FROM public.ventas_por_producto(v_desde30, 5, 'ingresos') t;

  SELECT count(*) INTO v_usuarios
  FROM public.profiles pr
  WHERE pr.drogueria_id = v_tenant AND pr.status = 'activo' AND pr.role <> 'superadmin';

  -- Planilla de hoy: qué lecturas ya se tomaron y con qué rangos se comparan.
  SELECT jsonb_build_object(
    'config', d.config_ambiental,
    'hoy', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'jornada', r.jornada, 'area', r.area, 'temperatura', r.temperatura, 'humedad', r.humedad)
             ORDER BY r.jornada, r.area)
      FROM public.registros_ambientales r
      WHERE r.drogueria_id = v_tenant AND r.fecha = v_hoy
    ), '[]'::jsonb)
  )
  INTO v_planilla
  FROM public.droguerias d
  WHERE d.id = v_tenant;

  IF v_es_admin THEN
    -- Ganancia de hoy: ventas sin IVA menos costo de lo vendido, netas de devoluciones.
    SELECT jsonb_build_object(
      'ventas', round(COALESCE(sum(m.ventas), 0)),
      'costo', round(COALESCE(sum(m.costo), 0)),
      'estimado', COALESCE(bool_or(m.estimado), false)
    )
    INTO v_utilidad
    FROM public.utilidad_movimientos(
      v_hoy::timestamp AT TIME ZONE 'America/Bogota',
      (v_hoy + 1)::timestamp AT TIME ZONE 'America/Bogota'
    ) m;

    SELECT jsonb_build_object(
      'datosSede', NULLIF(trim(COALESCE(d.nit, '')), '') IS NOT NULL
                   AND NULLIF(trim(COALESCE(d.direccion, '')), '') IS NOT NULL,
      'productos', (v_inventario->>'totalProductos')::integer > 0,
      'equipo', v_usuarios > 1,
      'caja', EXISTS (SELECT 1 FROM public.caja_sesiones c WHERE c.drogueria_id = v_tenant),
      'venta', EXISTS (SELECT 1 FROM public.facturas x WHERE x.drogueria_id = v_tenant),
      'planilla', EXISTS (SELECT 1 FROM public.registros_ambientales x WHERE x.drogueria_id = v_tenant)
    )
    INTO v_pasos
    FROM public.droguerias d
    WHERE d.id = v_tenant;
  END IF;

  RETURN jsonb_build_object(
    'hoy', v_hoy,
    'inventario', v_inventario,
    'ventas', v_ventas,
    'serie14Dias', v_serie,
    'cartera', v_cartera,
    'topProductos', v_top,
    'usuariosActivos', v_usuarios,
    'planilla', v_planilla,
    'utilidadHoy', v_utilidad,
    'primerosPasos', v_pasos
  );
END;
$$;

-- 14. Permisos. Las funciones nuevas reciben EXECUTE para PUBLIC por defecto: se
-- retira explícitamente. Las redefinidas conservan sus permisos.
REVOKE ALL ON FUNCTION public.utilidad_movimientos(timestamptz, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.utilidad_movimientos(timestamptz, timestamptz) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.utilidad_resumen(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.utilidad_resumen(date, date) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.registrar_lectura_ambiental(text, text, numeric, numeric, text, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.registrar_lectura_ambiental(text, text, numeric, numeric, text, date)
  TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.actualizar_config_ambiental(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.actualizar_config_ambiental(jsonb) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.devolver_a_proveedor_tx(uuid, uuid, integer, integer, integer, text, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.devolver_a_proveedor_tx(uuid, uuid, integer, integer, integer, text, text)
  TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.resolver_devolucion_proveedor_tx(uuid, text, text, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolver_devolucion_proveedor_tx(uuid, text, text, numeric, text)
  TO authenticated, service_role;

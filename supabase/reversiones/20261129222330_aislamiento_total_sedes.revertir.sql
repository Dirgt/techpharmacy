-- ============================================================================
-- REVERSIÓN de la migración aislamiento_total_sedes. Solo para emergencias: si esa
-- migración rompe algo en producción, este script deja la base como estaba antes,
-- con las definiciones exactas exportadas de producción el 29-nov-2026.
--
-- No restaura TRUNCATE, REFERENCES ni TRIGGER para authenticated: la app no los usa
-- y devolverlos solo reabre el riesgo. El nombre de usuario vuelve a ser único en toda
-- la plataforma solo si hoy no hay nombres repetidos entre droguerías.
-- No modifica datos de negocio.
-- ============================================================================

-- 1. Guardias de sede
DROP TRIGGER IF EXISTS trg_guardia_sede ON public.auditoria_inventario;
DROP TRIGGER IF EXISTS trg_guardia_sede ON public.caja_sesiones;
DROP TRIGGER IF EXISTS trg_guardia_sede ON public.clientes;
DROP TRIGGER IF EXISTS trg_guardia_sede ON public.compra_detalles;
DROP TRIGGER IF EXISTS trg_guardia_sede ON public.compras;
DROP TRIGGER IF EXISTS trg_guardia_sede ON public.cronogramas;
DROP TRIGGER IF EXISTS trg_guardia_sede ON public.devoluciones;
DROP TRIGGER IF EXISTS trg_guardia_sede ON public.devoluciones_proveedor;
DROP TRIGGER IF EXISTS trg_guardia_sede ON public.factura_abonos;
DROP TRIGGER IF EXISTS trg_guardia_sede ON public.factura_detalles;
DROP TRIGGER IF EXISTS trg_guardia_sede ON public.facturas;
DROP TRIGGER IF EXISTS trg_guardia_sede ON public.gastos;
DROP TRIGGER IF EXISTS trg_guardia_sede ON public.inventario;
DROP TRIGGER IF EXISTS trg_guardia_sede ON public.inventario_lotes;
DROP TRIGGER IF EXISTS trg_guardia_sede ON public.laboratorios;
DROP TRIGGER IF EXISTS trg_guardia_sede ON public.logs_actividad;
DROP TRIGGER IF EXISTS trg_guardia_sede ON public.productos;
DROP TRIGGER IF EXISTS trg_guardia_sede ON public.proveedores;
DROP TRIGGER IF EXISTS trg_guardia_sede ON public.registros_ambientales;
DROP TRIGGER IF EXISTS trg_droguerias_guardia ON public.droguerias;
DROP FUNCTION IF EXISTS public.tg_guardia_sede();
DROP FUNCTION IF EXISTS public.tg_droguerias_guardia();
DROP FUNCTION IF EXISTS public.sede_operativa(uuid);

-- 2. Políticas y permisos de escritura directa anteriores
DROP POLICY IF EXISTS productos_admin_mutate ON public.productos;
CREATE POLICY productos_admin_mutate ON public.productos AS PERMISSIVE FOR ALL TO authenticated USING (((drogueria_id = ( SELECT get_current_drogueria_id() AS get_current_drogueria_id)) AND (( SELECT get_current_user_role() AS get_current_user_role) = ANY (ARRAY['admin'::text, 'superadmin'::text])))) WITH CHECK (((drogueria_id = ( SELECT get_current_drogueria_id() AS get_current_drogueria_id)) AND (( SELECT get_current_user_role() AS get_current_user_role) = ANY (ARRAY['admin'::text, 'superadmin'::text]))));

DROP POLICY IF EXISTS inventario_admin_mutate ON public.inventario;
CREATE POLICY inventario_admin_mutate ON public.inventario AS PERMISSIVE FOR ALL TO authenticated USING (((drogueria_id = ( SELECT get_current_drogueria_id() AS get_current_drogueria_id)) AND (( SELECT get_current_user_role() AS get_current_user_role) = ANY (ARRAY['admin'::text, 'superadmin'::text])))) WITH CHECK (((drogueria_id = ( SELECT get_current_drogueria_id() AS get_current_drogueria_id)) AND (( SELECT get_current_user_role() AS get_current_user_role) = ANY (ARRAY['admin'::text, 'superadmin'::text]))));

DROP POLICY IF EXISTS inventario_lotes_admin_mutate ON public.inventario_lotes;
CREATE POLICY inventario_lotes_admin_mutate ON public.inventario_lotes AS PERMISSIVE FOR ALL TO authenticated USING (((drogueria_id = ( SELECT get_current_drogueria_id() AS get_current_drogueria_id)) AND (( SELECT get_current_user_role() AS get_current_user_role) = ANY (ARRAY['admin'::text, 'superadmin'::text])))) WITH CHECK (((drogueria_id = ( SELECT get_current_drogueria_id() AS get_current_drogueria_id)) AND (( SELECT get_current_user_role() AS get_current_user_role) = ANY (ARRAY['admin'::text, 'superadmin'::text]))));

DROP POLICY IF EXISTS compras_admin_mutate ON public.compras;
CREATE POLICY compras_admin_mutate ON public.compras AS PERMISSIVE FOR ALL TO authenticated USING (((drogueria_id = ( SELECT get_current_drogueria_id() AS get_current_drogueria_id)) AND (( SELECT get_current_user_role() AS get_current_user_role) = ANY (ARRAY['admin'::text, 'superadmin'::text])))) WITH CHECK (((drogueria_id = ( SELECT get_current_drogueria_id() AS get_current_drogueria_id)) AND (( SELECT get_current_user_role() AS get_current_user_role) = ANY (ARRAY['admin'::text, 'superadmin'::text]))));

DROP POLICY IF EXISTS compra_detalles_admin_mutate ON public.compra_detalles;
CREATE POLICY compra_detalles_admin_mutate ON public.compra_detalles AS PERMISSIVE FOR ALL TO authenticated USING (((drogueria_id = ( SELECT get_current_drogueria_id() AS get_current_drogueria_id)) AND (( SELECT get_current_user_role() AS get_current_user_role) = ANY (ARRAY['admin'::text, 'superadmin'::text])))) WITH CHECK (((drogueria_id = ( SELECT get_current_drogueria_id() AS get_current_drogueria_id)) AND (( SELECT get_current_user_role() AS get_current_user_role) = ANY (ARRAY['admin'::text, 'superadmin'::text]))));

DROP POLICY IF EXISTS gastos_admin_mutate ON public.gastos;
CREATE POLICY gastos_admin_mutate ON public.gastos AS PERMISSIVE FOR ALL TO authenticated USING (((drogueria_id = ( SELECT get_current_drogueria_id() AS get_current_drogueria_id)) AND (( SELECT get_current_user_role() AS get_current_user_role) = ANY (ARRAY['admin'::text, 'superadmin'::text])))) WITH CHECK (((drogueria_id = ( SELECT get_current_drogueria_id() AS get_current_drogueria_id)) AND (( SELECT get_current_user_role() AS get_current_user_role) = ANY (ARRAY['admin'::text, 'superadmin'::text]))));

DROP POLICY IF EXISTS auditoria_insert_tenant ON public.auditoria_inventario;
CREATE POLICY auditoria_insert_tenant ON public.auditoria_inventario AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((drogueria_id = ( SELECT get_current_drogueria_id() AS get_current_drogueria_id)));

DROP POLICY IF EXISTS caja_insert_tenant ON public.caja_sesiones;
CREATE POLICY caja_insert_tenant ON public.caja_sesiones AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK (((drogueria_id = ( SELECT get_current_drogueria_id() AS get_current_drogueria_id)) AND (abierto_por = ( SELECT auth.uid() AS uid))));

GRANT INSERT ON public.auditoria_inventario TO authenticated;
GRANT DELETE ON public.compra_detalles TO authenticated;
GRANT INSERT ON public.compra_detalles TO authenticated;
GRANT UPDATE ON public.compra_detalles TO authenticated;
GRANT DELETE ON public.compras TO authenticated;
GRANT INSERT ON public.compras TO authenticated;
GRANT UPDATE ON public.compras TO authenticated;
GRANT DELETE ON public.gastos TO authenticated;
GRANT INSERT ON public.gastos TO authenticated;
GRANT UPDATE ON public.gastos TO authenticated;
GRANT DELETE ON public.inventario TO authenticated;
GRANT INSERT ON public.inventario TO authenticated;
GRANT UPDATE ON public.inventario TO authenticated;
GRANT DELETE ON public.inventario_lotes TO authenticated;
GRANT INSERT ON public.inventario_lotes TO authenticated;
GRANT UPDATE ON public.inventario_lotes TO authenticated;
GRANT DELETE ON public.productos TO authenticated;
GRANT INSERT ON public.productos TO authenticated;
GRANT UPDATE ON public.productos TO authenticated;

-- 3. Funciones anteriores
CREATE OR REPLACE FUNCTION public.get_public_tenant_by_host(p_subdominio text DEFAULT NULL::text, p_host text DEFAULT NULL::text)
 RETURNS TABLE(id uuid, nombre text, subdominio text, estado text, fecha_vencimiento date, motivo_suspension text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT d.id, d.nombre, d.subdominio, d.estado, d.fecha_vencimiento,
         CASE WHEN d.estado = 'suspendido' THEN d.motivo_suspension ELSE NULL END
  FROM public.droguerias d
  WHERE (p_subdominio IS NOT NULL AND lower(d.subdominio) = lower(trim(p_subdominio)))
     OR (
       p_host IS NOT NULL
       AND d.url_personalizada IS NOT NULL
       AND lower(split_part(split_part(regexp_replace(trim(d.url_personalizada), '^https?://', '', 'i'), '/', 1), ':', 1))
           = lower(trim(p_host))
     )
  ORDER BY (p_subdominio IS NOT NULL AND lower(d.subdominio) = lower(trim(p_subdominio))) DESC
  LIMIT 1;
$function$
;

CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_raw_tenant text := NEW.raw_user_meta_data->>'drogueria_id';
  v_tenant uuid;
  v_username text;
BEGIN
  IF v_raw_tenant ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    SELECT d.id INTO v_tenant FROM public.droguerias d WHERE d.id = v_raw_tenant::uuid;
  END IF;

  -- Sin droguería válida no se crea perfil: la cuenta no puede entrar a la app.
  IF v_tenant IS NULL THEN
    RETURN NEW;
  END IF;

  v_username := COALESCE(
    NULLIF(trim(NEW.raw_user_meta_data->>'username'), ''),
    NULLIF(split_part(COALESCE(NEW.email, ''), '@', 1), ''),
    'usuario_' || left(NEW.id::text, 8)
  );

  INSERT INTO public.profiles (id, username, full_name, role, status, drogueria_id)
  VALUES (
    NEW.id,
    v_username,
    COALESCE(NULLIF(trim(NEW.raw_user_meta_data->>'full_name'), ''), 'Usuario Nuevo'),
    'vendedor',
    'inactivo',
    v_tenant
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$function$
;

CREATE OR REPLACE FUNCTION public.sync_inventario_from_lotes(p_inventario_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_sum_c INTEGER := 0;
  v_sum_b INTEGER := 0;
  v_sum_u INTEGER := 0;
  v_rep_lote TEXT;
  v_rep_fv DATE;
  v_today DATE := (now() AT TIME ZONE 'America/Bogota')::date;
BEGIN
  IF auth.uid() IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.inventario i
      JOIN public.profiles p ON p.id = auth.uid()
      WHERE i.id = p_inventario_id
        AND p.status = 'activo'
        AND (i.drogueria_id = p.drogueria_id OR p.role = 'superadmin')
    ) THEN
      RAISE EXCEPTION 'No tienes permiso para sincronizar lotes de otra droguería';
    END IF;
  END IF;

  SELECT
    COALESCE(SUM(cajas), 0),
    COALESCE(SUM(blisters), 0),
    COALESCE(SUM(unidades), 0)
  INTO v_sum_c, v_sum_b, v_sum_u
  FROM public.inventario_lotes
  WHERE inventario_id = p_inventario_id;

  SELECT l.lote, l.fecha_vencimiento
  INTO v_rep_lote, v_rep_fv
  FROM public.inventario_lotes l
  WHERE l.inventario_id = p_inventario_id
  ORDER BY
    CASE
      WHEN (l.cajas + l.blisters + l.unidades) > 0 AND (l.fecha_vencimiento IS NULL OR l.fecha_vencimiento >= v_today) THEN 0
      WHEN (l.cajas + l.blisters + l.unidades) > 0 THEN 1
      ELSE 2
    END ASC,
    l.fecha_vencimiento ASC NULLS LAST,
    l.created_at ASC
  LIMIT 1;

  IF FOUND THEN
    UPDATE public.inventario
    SET cajas = v_sum_c,
        blisters = v_sum_b,
        unidades = v_sum_u,
        lote = v_rep_lote,
        fecha_vencimiento = v_rep_fv,
        updated_at = now()
    WHERE id = p_inventario_id;
  END IF;
END;
$function$
;

-- 4. Nombre de usuario único global, si los datos lo permiten
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.profiles GROUP BY username HAVING count(*) > 1) THEN
    RAISE NOTICE 'Hay nombres de usuario repetidos entre droguerías: se mantienen los índices por droguería';
  ELSE
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'profiles_username_key') THEN
      ALTER TABLE public.profiles ADD CONSTRAINT profiles_username_key UNIQUE (username);
    END IF;
    DROP INDEX IF EXISTS public.ux_profiles_tenant_username;
    DROP INDEX IF EXISTS public.ux_profiles_superadmin_username;
  END IF;
END $$;

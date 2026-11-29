-- ============================================================================
-- Aislamiento total entre droguerías en la base de datos (auditoría 29-nov-2026).
-- Escrita contra el esquema en vivo del 29-nov-2026 (PostgreSQL 17.6).
--
--  1. Guardia de sede (trg_guardia_sede) en cada tabla con drogueria_id:
--     a. una fila solo referencia registros de su misma droguería;
--     b. la droguería de una fila no cambia;
--     c. los usuarios de una droguería suspendida o vencida no escriben nada,
--        ni por RPC ni directo (el superadmin y la plataforma sí).
--  2. Las tablas que la app escribe solo por RPC dejan de aceptar escrituras directas.
--  3. authenticated pierde TRUNCATE, REFERENCES y TRIGGER.
--  4. El nombre de usuario es único por droguería (sin distinguir mayúsculas).
--  5. El dominio propio tiene prioridad sobre el subdominio al resolver la sede.
--  6. handle_new_user solo confía en app_metadata, que únicamente fija el servidor.
--  7. La apertura directa de caja solo admite valores de apertura.
--  8. sync_inventario_from_lotes solo suma lotes de la sede del inventario.
--
-- No modifica datos de negocio. Si encuentra datos que violan las reglas nuevas,
-- aborta sin aplicar nada. Se usan triggers en lugar de llaves foráneas compuestas
-- para no cambiar las relaciones que PostgREST usa en los embeds (select con joins).
-- ============================================================================

-- Si una transacción larga tiene bloqueada alguna tabla, la migración falla en 5 s en
-- lugar de dejar en espera las ventas del POS (se puede reintentar sin riesgo).
SET LOCAL lock_timeout = '5s';

-- 0. Verificaciones previas -----------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.profiles
    WHERE role IS DISTINCT FROM 'superadmin'
    GROUP BY drogueria_id, lower(username)
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Hay nombres de usuario repetidos (sin distinguir mayúsculas) dentro de una misma droguería';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.profiles
    WHERE role = 'superadmin'
    GROUP BY lower(username)
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Hay nombres de usuario repetidos (sin distinguir mayúsculas) entre superadministradores';
  END IF;
END $$;

-- 1. Guardia de sede ------------------------------------------------------------

-- Una droguería opera si no está suspendida y su plan no venció (fecha de Bogotá).
-- Misma regla que isTenantSuspended() en src/lib/tenant/domain.ts.
CREATE OR REPLACE FUNCTION public.sede_operativa(p_drogueria_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.droguerias d
    WHERE d.id = p_drogueria_id
      AND d.estado IS DISTINCT FROM 'suspendido'
      AND (d.fecha_vencimiento IS NULL
           OR d.fecha_vencimiento >= (now() AT TIME ZONE 'America/Bogota')::date)
  )
$$;

REVOKE ALL ON FUNCTION public.sede_operativa(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sede_operativa(uuid) TO service_role;

-- Argumentos del trigger: pares (columna, tabla_relacionada). Corre como dueño para
-- ver la sede real del registro relacionado aunque RLS lo oculte al usuario.
CREATE OR REPLACE FUNCTION public.tg_guardia_sede()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_sede uuid;
  v_fila jsonb;
  v_previa jsonb;
  v_columna text;
  v_tabla text;
  v_valor uuid;
  v_sede_relacionada uuid;
  v_rol_relacionado text;
  v_existe boolean;
  i integer;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_sede := OLD.drogueria_id;
  ELSE
    v_sede := NEW.drogueria_id;
  END IF;

  -- c. Sede suspendida o vencida: sus usuarios no escriben. Sin sesión (service_role
  --    o mantenimiento) y el superadmin en modo soporte sí pueden.
  IF v_uid IS NOT NULL
     AND v_sede IS NOT NULL
     AND NOT public.sede_operativa(v_sede)
     AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = v_uid AND p.role = 'superadmin') THEN
    RAISE EXCEPTION 'El servicio de la droguería está suspendido o vencido';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;

  -- b. Un registro no pasa a otra droguería.
  IF TG_OP = 'UPDATE' AND v_uid IS NOT NULL AND NEW.drogueria_id IS DISTINCT FROM OLD.drogueria_id THEN
    RAISE EXCEPTION 'Un registro no puede pasar a otra droguería' USING ERRCODE = '42501';
  END IF;

  IF TG_NARGS = 0 THEN
    RETURN NEW;
  END IF;

  -- a. Cada referencia apunta a un registro de la misma droguería.
  v_fila := to_jsonb(NEW);
  IF TG_OP = 'UPDATE' THEN
    v_previa := to_jsonb(OLD);
  END IF;

  FOR i IN 0 .. (TG_NARGS / 2) - 1 LOOP
    v_columna := TG_ARGV[i * 2];
    v_tabla := TG_ARGV[i * 2 + 1];
    v_valor := (v_fila ->> v_columna)::uuid;

    CONTINUE WHEN v_valor IS NULL;
    CONTINUE WHEN TG_OP = 'UPDATE'
      AND NEW.drogueria_id IS NOT DISTINCT FROM OLD.drogueria_id
      AND (v_previa ->> v_columna) IS NOT DISTINCT FROM (v_fila ->> v_columna);

    v_rol_relacionado := NULL;
    CASE v_tabla
      WHEN 'productos' THEN
        SELECT t.drogueria_id INTO v_sede_relacionada FROM public.productos t WHERE t.id = v_valor;
      WHEN 'inventario' THEN
        SELECT t.drogueria_id INTO v_sede_relacionada FROM public.inventario t WHERE t.id = v_valor;
      WHEN 'inventario_lotes' THEN
        SELECT t.drogueria_id INTO v_sede_relacionada FROM public.inventario_lotes t WHERE t.id = v_valor;
      WHEN 'laboratorios' THEN
        SELECT t.drogueria_id INTO v_sede_relacionada FROM public.laboratorios t WHERE t.id = v_valor;
      WHEN 'proveedores' THEN
        SELECT t.drogueria_id INTO v_sede_relacionada FROM public.proveedores t WHERE t.id = v_valor;
      WHEN 'compras' THEN
        SELECT t.drogueria_id INTO v_sede_relacionada FROM public.compras t WHERE t.id = v_valor;
      WHEN 'facturas' THEN
        SELECT t.drogueria_id INTO v_sede_relacionada FROM public.facturas t WHERE t.id = v_valor;
      WHEN 'caja_sesiones' THEN
        SELECT t.drogueria_id INTO v_sede_relacionada FROM public.caja_sesiones t WHERE t.id = v_valor;
      WHEN 'profiles' THEN
        SELECT t.drogueria_id, t.role INTO v_sede_relacionada, v_rol_relacionado
        FROM public.profiles t WHERE t.id = v_valor;
      ELSE
        RAISE EXCEPTION 'tg_guardia_sede: tabla relacionada no soportada (%)', v_tabla;
    END CASE;
    v_existe := FOUND;

    -- Si el registro no existe, responde la llave foránea con su propio error.
    CONTINUE WHEN NOT v_existe;
    -- El superadmin (modo soporte) puede figurar como autor en cualquier sede.
    CONTINUE WHEN v_tabla = 'profiles' AND v_rol_relacionado = 'superadmin';

    IF v_sede_relacionada IS DISTINCT FROM NEW.drogueria_id THEN
      RAISE EXCEPTION 'El registro relacionado (%.%) pertenece a otra droguería', TG_TABLE_NAME, v_columna
        USING ERRCODE = '23503';
    END IF;
  END LOOP;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.tg_guardia_sede() FROM PUBLIC, anon, authenticated;

-- Crea la guardia en cada tabla de sede, comprueba que hoy no haya referencias
-- cruzadas y que ninguna llave foránea entre tablas de sede quede sin cubrir.
DO $$
DECLARE
  v_t record;
  v_fk record;
  v_i integer;
  v_columna text;
  v_tabla text;
  v_n bigint;
  v_cubiertas text[] := '{}';
  v_errores text[] := '{}';
  v_faltantes text;
BEGIN
  FOR v_t IN
    SELECT * FROM (VALUES
      ('auditoria_inventario',   ARRAY['inventario_id', 'inventario']),
      ('caja_sesiones',          ARRAY['abierto_por', 'profiles']),
      ('clientes',               ARRAY[]::text[]),
      ('compra_detalles',        ARRAY['compra_id', 'compras', 'producto_id', 'productos']),
      ('compras',                ARRAY['caja_sesion_id', 'caja_sesiones', 'proveedor_id', 'proveedores']),
      ('cronogramas',            ARRAY['usuario_id', 'profiles']),
      ('devoluciones',           ARRAY['caja_sesion_id', 'caja_sesiones', 'factura_id', 'facturas']),
      ('devoluciones_proveedor', ARRAY['inventario_id', 'inventario', 'lote_id', 'inventario_lotes',
                                       'producto_id', 'productos', 'proveedor_id', 'proveedores',
                                       'created_by', 'profiles', 'resuelta_por', 'profiles']),
      ('factura_abonos',         ARRAY['caja_sesion_id', 'caja_sesiones', 'factura_id', 'facturas']),
      ('factura_detalles',       ARRAY['factura_id', 'facturas', 'producto_id', 'productos']),
      ('facturas',               ARRAY['caja_sesion_id', 'caja_sesiones', 'vendedor_id', 'profiles']),
      ('gastos',                 ARRAY['caja_sesion_id', 'caja_sesiones']),
      ('inventario',             ARRAY['producto_id', 'productos', 'usuario_id', 'profiles']),
      ('inventario_lotes',       ARRAY['inventario_id', 'inventario', 'producto_id', 'productos']),
      ('laboratorios',           ARRAY[]::text[]),
      ('logs_actividad',         ARRAY[]::text[]),
      ('productos',              ARRAY['laboratorio_id', 'laboratorios']),
      ('proveedores',            ARRAY[]::text[]),
      ('registros_ambientales',  ARRAY['registrado_por', 'profiles'])
    ) AS t(tabla, refs)
  LOOP
    FOR v_i IN 0 .. COALESCE(array_length(v_t.refs, 1), 0) / 2 - 1 LOOP
      v_columna := v_t.refs[v_i * 2 + 1];
      v_tabla := v_t.refs[v_i * 2 + 2];

      IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = v_t.tabla AND column_name = v_columna
      ) THEN
        RAISE EXCEPTION 'La columna %.% no existe', v_t.tabla, v_columna;
      END IF;

      EXECUTE format(
        'SELECT count(*) FROM public.%I h JOIN public.%I r ON r.id = h.%I
          WHERE h.drogueria_id IS DISTINCT FROM r.drogueria_id%s',
        v_t.tabla, v_tabla, v_columna,
        CASE WHEN v_tabla = 'profiles' THEN ' AND r.role IS DISTINCT FROM ''superadmin''' ELSE '' END
      ) INTO v_n;
      IF v_n > 0 THEN
        v_errores := v_errores || format('%s.%s -> %s: %s filas', v_t.tabla, v_columna, v_tabla, v_n);
      END IF;

      v_cubiertas := v_cubiertas || format('%s.%s>%s', v_t.tabla, v_columna, v_tabla);
    END LOOP;

    EXECUTE format('DROP TRIGGER IF EXISTS trg_guardia_sede ON public.%I', v_t.tabla);
    EXECUTE format(
      'CREATE TRIGGER trg_guardia_sede BEFORE INSERT OR UPDATE OR DELETE ON public.%I
         FOR EACH ROW EXECUTE FUNCTION public.tg_guardia_sede(%s)',
      v_t.tabla,
      (SELECT string_agg(quote_literal(x), ', ' ORDER BY n) FROM unnest(v_t.refs) WITH ORDINALITY AS u(x, n))
    );
  END LOOP;

  IF cardinality(v_errores) > 0 THEN
    RAISE EXCEPTION 'Hay referencias entre droguerías distintas; corrígelas antes de aplicar: %',
      array_to_string(v_errores, '; ');
  END IF;

  -- Toda llave foránea entre dos tablas de sede debe estar cubierta por la guardia.
  FOR v_fk IN
    SELECT hija.relname AS hija, a.attname AS columna, padre.relname AS padre
    FROM pg_constraint c
    JOIN pg_class hija ON hija.oid = c.conrelid
    JOIN pg_class padre ON padre.oid = c.confrelid
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
    WHERE c.contype = 'f'
      AND hija.relnamespace = 'public'::regnamespace
      AND padre.relnamespace = 'public'::regnamespace
      AND hija.relname NOT IN ('profiles', 'api_keys')
      AND padre.relname <> 'droguerias'
      AND EXISTS (SELECT 1 FROM pg_attribute x WHERE x.attrelid = hija.oid AND x.attname = 'drogueria_id' AND NOT x.attisdropped)
      AND EXISTS (SELECT 1 FROM pg_attribute x WHERE x.attrelid = padre.oid AND x.attname = 'drogueria_id' AND NOT x.attisdropped)
  LOOP
    IF NOT format('%s.%s>%s', v_fk.hija, v_fk.columna, v_fk.padre) = ANY (v_cubiertas) THEN
      RAISE EXCEPTION 'La llave foránea %.% -> % no está cubierta por la guardia de sede',
        v_fk.hija, v_fk.columna, v_fk.padre;
    END IF;
  END LOOP;

  -- Toda tabla con drogueria_id (salvo perfiles y llaves de API, que solo escribe la
  -- plataforma) debe tener la guardia.
  SELECT string_agg(c.relname, ', ' ORDER BY c.relname) INTO v_faltantes
  FROM pg_class c
  WHERE c.relnamespace = 'public'::regnamespace
    AND c.relkind = 'r'
    AND c.relname NOT IN ('profiles', 'api_keys')
    AND EXISTS (SELECT 1 FROM pg_attribute x WHERE x.attrelid = c.oid AND x.attname = 'drogueria_id' AND NOT x.attisdropped)
    AND NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = c.oid AND t.tgname = 'trg_guardia_sede');
  IF v_faltantes IS NOT NULL THEN
    RAISE EXCEPTION 'Tablas de sede sin guardia: %', v_faltantes;
  END IF;
END $$;

-- La fila de la droguería: sus usuarios no cambian plan, estado ni dominio, y no
-- escriben si la sede está suspendida o vencida.
CREATE OR REPLACE FUNCTION public.tg_droguerias_guardia()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL
     OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = v_uid AND p.role = 'superadmin') THEN
    RETURN NEW;
  END IF;

  IF NOT public.sede_operativa(OLD.id) THEN
    RAISE EXCEPTION 'El servicio de la droguería está suspendido o vencido';
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.estado IS DISTINCT FROM OLD.estado
     OR NEW.plan IS DISTINCT FROM OLD.plan
     OR NEW.max_usuarios IS DISTINCT FROM OLD.max_usuarios
     OR NEW.fecha_vencimiento IS DISTINCT FROM OLD.fecha_vencimiento
     OR NEW.motivo_suspension IS DISTINCT FROM OLD.motivo_suspension
     OR NEW.subdominio IS DISTINCT FROM OLD.subdominio
     OR NEW.url_personalizada IS DISTINCT FROM OLD.url_personalizada THEN
    RAISE EXCEPTION 'Solo la plataforma puede cambiar el plan, el estado o el dominio de la droguería'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.tg_droguerias_guardia() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_droguerias_guardia ON public.droguerias;
CREATE TRIGGER trg_droguerias_guardia
BEFORE UPDATE ON public.droguerias
FOR EACH ROW EXECUTE FUNCTION public.tg_droguerias_guardia();

-- 2. Tablas que solo se escriben por RPC ------------------------------------------
-- La app escribe productos, inventario, lotes, compras, gastos y auditoría solo con
-- RPC SECURITY DEFINER (upsert_inventario_v2_tx, crear_factura_v2_tx, etc.).
DROP POLICY IF EXISTS productos_admin_mutate ON public.productos;
DROP POLICY IF EXISTS inventario_admin_mutate ON public.inventario;
DROP POLICY IF EXISTS inventario_lotes_admin_mutate ON public.inventario_lotes;
DROP POLICY IF EXISTS compras_admin_mutate ON public.compras;
DROP POLICY IF EXISTS compra_detalles_admin_mutate ON public.compra_detalles;
DROP POLICY IF EXISTS gastos_admin_mutate ON public.gastos;
DROP POLICY IF EXISTS auditoria_insert_tenant ON public.auditoria_inventario;

REVOKE INSERT, UPDATE, DELETE ON
  public.productos,
  public.inventario,
  public.inventario_lotes,
  public.compras,
  public.compra_detalles,
  public.gastos,
  public.auditoria_inventario
FROM authenticated;

-- 3. Privilegios de tabla completos fuera de authenticated / anon ------------------
-- TRUNCATE no pasa por RLS; REFERENCES y TRIGGER no los usa la app.
REVOKE TRUNCATE, REFERENCES, TRIGGER ON ALL TABLES IN SCHEMA public FROM authenticated, anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLES FROM authenticated, anon;

-- 4. Nombre de usuario único por droguería ---------------------------------------
-- El superadmin cambia de sede (modo soporte), por eso su nombre vive en un índice
-- aparte, único entre superadministradores.
CREATE UNIQUE INDEX IF NOT EXISTS ux_profiles_tenant_username
  ON public.profiles (drogueria_id, lower(username))
  WHERE role IS DISTINCT FROM 'superadmin';

CREATE UNIQUE INDEX IF NOT EXISTS ux_profiles_superadmin_username
  ON public.profiles (lower(username))
  WHERE role = 'superadmin';

ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_username_key;

-- 5. Resolución pública de sede: el dominio propio exacto gana sobre el subdominio --
CREATE OR REPLACE FUNCTION public.get_public_tenant_by_host(
  p_subdominio text DEFAULT NULL,
  p_host text DEFAULT NULL
)
RETURNS TABLE (
  id uuid,
  nombre text,
  subdominio text,
  estado text,
  fecha_vencimiento date,
  motivo_suspension text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  WITH candidatas AS (
    SELECT d.id, d.nombre, d.subdominio, d.estado, d.fecha_vencimiento, d.motivo_suspension,
           (p_host IS NOT NULL
            AND d.url_personalizada IS NOT NULL
            AND lower(split_part(split_part(regexp_replace(trim(d.url_personalizada), '^https?://', '', 'i'), '/', 1), ':', 1))
                = lower(trim(p_host))) AS por_dominio,
           (p_subdominio IS NOT NULL
            AND lower(d.subdominio) = lower(trim(p_subdominio))) AS por_subdominio
    FROM public.droguerias d
  )
  SELECT c.id, c.nombre, c.subdominio, c.estado, c.fecha_vencimiento,
         CASE WHEN c.estado = 'suspendido' THEN c.motivo_suspension ELSE NULL END
  FROM candidatas c
  WHERE c.por_dominio OR c.por_subdominio
  ORDER BY c.por_dominio DESC, c.por_subdominio DESC
  LIMIT 1;
$$;

-- 6. Trigger de Auth: la droguería solo se toma de app_metadata --------------------
-- user_metadata lo escribe quien se registra (signUp público); app_metadata solo el
-- servidor con service_role. Las Server Actions completan el perfil definitivo.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_raw_tenant text := NEW.raw_app_meta_data->>'drogueria_id';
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

  BEGIN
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
  EXCEPTION WHEN unique_violation THEN
    -- Nombre ya usado en la sede: la Server Action que crea la cuenta lo informa
    -- y elimina la cuenta de Auth.
    NULL;
  END;

  RETURN NEW;
END;
$$;

-- 7. Apertura directa de caja: solo valores de apertura ---------------------------
-- El cierre y sus montos solo los escribe cerrar_caja_tx.
DROP POLICY IF EXISTS caja_insert_tenant ON public.caja_sesiones;
CREATE POLICY caja_insert_tenant ON public.caja_sesiones
FOR INSERT TO authenticated
WITH CHECK (
  drogueria_id = (SELECT public.get_current_drogueria_id())
  AND abierto_por = (SELECT auth.uid())
  AND estado = 'abierto'
  AND monto_apertura >= 0
  AND monto_cierre IS NULL
  AND monto_esperado IS NULL
  AND diferencia IS NULL
  AND fecha_cierre IS NULL
  AND cerrado_por IS NULL
  AND fecha_apertura BETWEEN now() - interval '5 minutes' AND now() + interval '5 minutes'
);

-- 8. Sincronización de inventario solo con lotes de la misma sede -----------------
CREATE OR REPLACE FUNCTION public.sync_inventario_from_lotes(p_inventario_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_sede uuid;
  v_sum_c integer := 0;
  v_sum_b integer := 0;
  v_sum_u integer := 0;
  v_rep_lote text;
  v_rep_fv date;
  v_today date := (now() AT TIME ZONE 'America/Bogota')::date;
BEGIN
  SELECT i.drogueria_id INTO v_sede FROM public.inventario i WHERE i.id = p_inventario_id;

  IF auth.uid() IS NOT NULL THEN
    IF v_sede IS NULL OR NOT EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.status = 'activo'
        AND (p.drogueria_id = v_sede OR p.role = 'superadmin')
    ) THEN
      RAISE EXCEPTION 'No tienes permiso para sincronizar lotes de otra droguería';
    END IF;
  END IF;

  IF v_sede IS NULL THEN
    RETURN;
  END IF;

  SELECT
    COALESCE(SUM(l.cajas), 0),
    COALESCE(SUM(l.blisters), 0),
    COALESCE(SUM(l.unidades), 0)
  INTO v_sum_c, v_sum_b, v_sum_u
  FROM public.inventario_lotes l
  WHERE l.inventario_id = p_inventario_id
    AND l.drogueria_id = v_sede;

  SELECT l.lote, l.fecha_vencimiento
  INTO v_rep_lote, v_rep_fv
  FROM public.inventario_lotes l
  WHERE l.inventario_id = p_inventario_id
    AND l.drogueria_id = v_sede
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
    WHERE id = p_inventario_id
      AND drogueria_id = v_sede;
  END IF;
END;
$$;

COMMENT ON FUNCTION public.tg_guardia_sede() IS
  'Guardia de sede: referencias de la misma droguería, drogueria_id inmutable y sin escrituras de sedes suspendidas o vencidas. Toda tabla nueva con drogueria_id debe llevar trg_guardia_sede.';
COMMENT ON FUNCTION public.sede_operativa(uuid) IS
  'true si la droguería no está suspendida y su plan no venció (fecha de Bogotá).';

-- 9. Verificación final -------------------------------------------------------------
DO $$
DECLARE
  v_detalle text;
BEGIN
  SELECT string_agg(DISTINCT table_name || ':' || privilege_type, ', ') INTO v_detalle
  FROM information_schema.role_table_grants
  WHERE table_schema = 'public'
    AND grantee IN ('authenticated', 'anon')
    AND privilege_type IN ('TRUNCATE', 'REFERENCES', 'TRIGGER');
  IF v_detalle IS NOT NULL THEN
    RAISE EXCEPTION 'Quedaron privilegios de tabla completa: %', v_detalle;
  END IF;

  SELECT string_agg(DISTINCT table_name || ':' || privilege_type, ', ') INTO v_detalle
  FROM information_schema.role_table_grants
  WHERE table_schema = 'public'
    AND grantee = 'authenticated'
    AND privilege_type IN ('INSERT', 'UPDATE', 'DELETE')
    AND table_name IN ('productos', 'inventario', 'inventario_lotes', 'compras', 'compra_detalles',
                       'gastos', 'auditoria_inventario', 'facturas', 'factura_detalles',
                       'factura_abonos', 'devoluciones', 'devoluciones_proveedor', 'droguerias',
                       'profiles', 'api_keys');
  IF v_detalle IS NOT NULL THEN
    RAISE EXCEPTION 'Quedaron escrituras directas en tablas gobernadas por RPC: %', v_detalle;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'profiles_username_key') THEN
    RAISE EXCEPTION 'profiles_username_key sigue existiendo';
  END IF;
END $$;

-- 1. Crear tabla de Perfiles (extendiendo auth.users)
CREATE TABLE profiles (
  id UUID REFERENCES auth.users ON DELETE CASCADE PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  full_name TEXT,
  role TEXT DEFAULT 'vendedor' CHECK (role IN ('admin', 'vendedor')),
  status TEXT DEFAULT 'activo' CHECK (status IN ('activo', 'inactivo')),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2. Tabla de Laboratorios
CREATE TABLE laboratorios (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre TEXT UNIQUE NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 3. Tabla de Productos (Catálogo maestro)
CREATE TABLE productos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo TEXT UNIQUE NOT NULL,
  nombre TEXT NOT NULL,
  descripcion TEXT,
  laboratorio_id UUID REFERENCES laboratorios(id),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 4. Tabla de Inventario (Stock real)
CREATE TABLE inventario (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  producto_id UUID REFERENCES productos(id) NOT NULL,
  cajas INTEGER DEFAULT 0,
  blisters INTEGER DEFAULT 0,
  unidades INTEGER DEFAULT 0,
  precio_costo NUMERIC(12,2) DEFAULT 0,
  porcentaje_ganancia NUMERIC(5,2) DEFAULT 0,
  fecha_vencimiento DATE,
  usuario_id UUID REFERENCES profiles(id),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 5. Tabla de Sesiones de Caja
CREATE TABLE caja_sesiones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  abierto_por UUID REFERENCES profiles(id) NOT NULL,
  monto_apertura NUMERIC(12,2) NOT NULL,
  monto_cierre NUMERIC(12,2),
  estado TEXT DEFAULT 'abierto' CHECK (estado IN ('abierto', 'cerrado')),
  fecha_apertura TIMESTAMPTZ DEFAULT NOW(),
  fecha_cierre TIMESTAMPTZ
);

-- 6. Tabla de Facturas
CREATE TABLE facturas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  numero SERIAL UNIQUE,
  cliente_nombre TEXT,
  cliente_documento TEXT,
  total NUMERIC(12,2) DEFAULT 0,
  metodo_pago TEXT CHECK (metodo_pago IN ('efectivo', 'tarjeta', 'transferencia')),
  vendedor_id UUID REFERENCES profiles(id) NOT NULL,
  caja_sesion_id UUID REFERENCES caja_sesiones(id),
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 7. Detalles de Factura
CREATE TABLE factura_detalles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  factura_id UUID REFERENCES facturas(id) ON DELETE CASCADE,
  producto_id UUID REFERENCES productos(id),
  cantidad_cajas INTEGER DEFAULT 0,
  cantidad_blisters INTEGER DEFAULT 0,
  cantidad_unidades INTEGER DEFAULT 0,
  precio_unitario NUMERIC(12,2) NOT NULL
);

-- 8. Cronograma de Turnos
CREATE TABLE cronogramas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id UUID REFERENCES profiles(id) NOT NULL,
  turno TEXT NOT NULL CHECK (turno IN ('Apertura', 'Cierre', 'Turno Largo')),
  fecha DATE NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Habilitar RLS en todas las tablas
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE laboratorios ENABLE ROW LEVEL SECURITY;
ALTER TABLE productos ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventario ENABLE ROW LEVEL SECURITY;
ALTER TABLE caja_sesiones ENABLE ROW LEVEL SECURITY;
ALTER TABLE facturas ENABLE ROW LEVEL SECURITY;
ALTER TABLE factura_detalles ENABLE ROW LEVEL SECURITY;
ALTER TABLE cronogramas ENABLE ROW LEVEL SECURITY;

-- Políticas básicas (Lectura para autenticados)
CREATE POLICY "Authenticated users can read all" ON laboratorios FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can read all" ON productos FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can read all" ON inventario FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can read all" ON facturas FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can read all" ON factura_detalles FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can read all" ON cronogramas FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can read all" ON profiles FOR SELECT TO authenticated USING (true);

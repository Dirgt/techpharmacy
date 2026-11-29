
-- Tabla de clientes/compradores del sistema
CREATE TABLE IF NOT EXISTS clientes (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre      TEXT NOT NULL,
  documento   TEXT,                          -- Cédula, NIT, RUT, Pasaporte
  tipo_doc    TEXT DEFAULT 'CC',             -- CC, NIT, CE, PAS, RUT
  tipo_cliente TEXT DEFAULT 'persona',       -- persona, empresa, distribuidor, drogueria
  telefono    TEXT,
  email       TEXT,
  direccion   TEXT,
  ciudad      TEXT,
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  updated_at  TIMESTAMPTZ DEFAULT NOW()
);

-- RLS
ALTER TABLE clientes ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated users can read clientes"
  ON clientes FOR SELECT USING (auth.role() = 'authenticated');

CREATE POLICY "Authenticated users can insert clientes"
  ON clientes FOR INSERT WITH CHECK (auth.role() = 'authenticated');

CREATE POLICY "Authenticated users can update clientes"
  ON clientes FOR UPDATE USING (auth.role() = 'authenticated');

-- Índice para búsqueda rápida
CREATE INDEX IF NOT EXISTS idx_clientes_nombre ON clientes (nombre);
CREATE INDEX IF NOT EXISTS idx_clientes_documento ON clientes (documento);

-- Trigger para updated_at
CREATE OR REPLACE FUNCTION update_clientes_timestamp()
RETURNS TRIGGER AS $$
BEGIN NEW.updated_at = NOW(); RETURN NEW; END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_clientes_updated_at
  BEFORE UPDATE ON clientes
  FOR EACH ROW EXECUTE FUNCTION update_clientes_timestamp();

-- Insertar cliente genérico por defecto
INSERT INTO clientes (nombre, documento, tipo_doc, tipo_cliente)
VALUES ('Consumidor Final', '000000000', 'CC', 'persona')
ON CONFLICT DO NOTHING;

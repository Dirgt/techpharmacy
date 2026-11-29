-- Tabla para rastrear cada movimiento de inventario con precisión forense
CREATE TABLE IF NOT EXISTS auditoria_inventario (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    inventario_id UUID REFERENCES inventario(id) ON DELETE CASCADE,
    operador TEXT DEFAULT 'Administrador de Turno',
    accion TEXT NOT NULL, -- 'ENTRADA', 'AJUSTE', 'VENTA', 'CORRECCION'
    campo_modificado TEXT, -- 'stock_cajas', 'precio', 'vencimiento'
    valor_anterior TEXT,
    valor_nuevo TEXT,
    detalles TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Habilitar RLS
ALTER TABLE auditoria_inventario ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow read audit" ON auditoria_inventario FOR SELECT USING (true);
CREATE POLICY "Allow insert audit" ON auditoria_inventario FOR INSERT WITH CHECK (true);

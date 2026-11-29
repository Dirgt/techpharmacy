# SQL retirado (no aplicar)

Estos archivos estaban en `supabase/migrations` pero nunca quedaron registrados en el
historial de migraciones de Supabase (`supabase_migrations.schema_migrations`). Se
movieron aquí para que `supabase db push` no intente aplicarlos. Se conservan solo como
referencia histórica.

- `20240422_caja_facturas_policies.sql`: políticas RLS abiertas (`USING (true)`) sobre
  `caja_sesiones`, `facturas` y `factura_detalles`. Permitirían a cualquier usuario
  autenticado leer o escribir datos de otras farmacias. Producción no las tiene; el
  aislamiento por sede lo dan `20261128010030_tenant_security_hardening.sql` y las
  migraciones posteriores. **No aplicar.**
- `20260720000000_inventario_rpc.sql`: versión inicial de `upsert_inventario_tx`, sin
  aislamiento por sede. La reemplazaron `20261124201551_fix_rpc_and_policies.sql`,
  `20261125153737_consecutivo_multilote_pagomixto_fefo.sql` y
  `20261128010124_free_tier_architecture.sql`; `20261128010030_tenant_security_hardening.sql`
  elimina esa sobrecarga antigua si existiera.

Los cambios nuevos a la base van en `supabase/migrations` con el formato
`<AAAAMMDDHHMMSS>_<nombre>.sql`, usando la misma versión con la que quedan registrados en
Supabase.

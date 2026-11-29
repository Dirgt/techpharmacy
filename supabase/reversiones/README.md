# Reversiones de emergencia (no aplicar en el flujo normal)

`supabase db push` no lee esta carpeta. Cada archivo deshace la migración con la misma
versión en `supabase/migrations` y usa las definiciones exactas que tenía producción antes
de aplicarla.

- `20261129222330_aislamiento_total_sedes.revertir.sql`: quita la guardia de sede y
  devuelve las políticas, permisos de escritura directa y funciones anteriores. No
  devuelve `TRUNCATE`, `REFERENCES` ni `TRIGGER` a `authenticated`, porque la app no los
  usa. Úsalo solo si esa migración rompe algo en producción; después registra el cambio
  con una migración nueva para que el historial quede al día.

/**
 * Preparación de filas de inventario para upsert_inventario_v2_tx. Lo usan el
 * formulario del servidor y la importación que corre en el navegador.
 */
import { UpsertInventarioSchema } from '../validations/inventario.schema.ts'
import type { CsvInventarioRow } from './csv-import.ts'

type InventarioValidado = ReturnType<typeof UpsertInventarioSchema.parse>

/** Argumentos de upsert_inventario_v2_tx a partir de datos ya validados. */
export function argsRpcInventario(
  d: InventarioValidado,
  ids: { inventarioId?: string; productoId?: string }
) {
  return {
    p_blisters: d.blisters,
    p_blisters_por_caja: d.blisters_por_caja,
    p_cajas: d.cajas,
    p_codigo: d.codigo,
    p_fecha_vencimiento: d.fecha_vencimiento || undefined,
    p_inventario_id: ids.inventarioId || undefined,
    p_laboratorio_id: d.laboratorio_id || undefined,
    p_lote: d.lote || '',
    p_margen_blister: d.margen_blister,
    p_margen_unidad: d.margen_unidad,
    p_nombre: d.nombre,
    p_porcentaje_ganancia: d.porcentaje_ganancia,
    p_precio_blister: d.precio_blister,
    p_precio_caja: d.precio_caja,
    p_precio_unidad: d.precio_unidad,
    p_principio_activo: d.principio_activo || '',
    p_producto_id: ids.productoId || undefined,
    p_registro_invima: d.registro_invima || '',
    p_seccion: d.seccion || '',
    p_stock_minimo: d.stock_minimo,
    p_ubicacion: d.ubicacion || '',
    p_unidades: d.unidades,
    p_unidades_por_blister: d.unidades_por_blister,
    // En la misma transacción: antes se guardaban con un UPDATE aparte que podía fallar.
    p_iva_porcentaje: d.iva_porcentaje,
    p_requiere_formula: Boolean(d.requiere_formula),
  }
}

export type ArgsRpcInventario = ReturnType<typeof argsRpcInventario>

/** Valida una fila importada; el costo de blíster y unidad sale de la caja si viene vacío. */
export function prepararFilaImportacion(
  row: CsvInventarioRow,
  laboratorioId?: string
): { ok: true; args: ArgsRpcInventario } | { ok: false; error: string } {
  const bpc = Math.max(1, Number(row.blisters_por_caja) || 1)
  const upb = Math.max(1, Number(row.unidades_por_blister) || 1)
  const precioCaja = Number(row.precio_caja) || 0
  const precioBlister =
    Number(row.precio_blister) > 0 ? Number(row.precio_blister) : Number((precioCaja / bpc).toFixed(2))
  const precioUnidad =
    Number(row.precio_unidad) > 0 ? Number(row.precio_unidad) : Number((precioBlister / upb).toFixed(2))

  const validation = UpsertInventarioSchema.safeParse({
    codigo: row.codigo,
    nombre: row.nombre,
    principio_activo: row.principio_activo || '',
    laboratorio_id: laboratorioId || '',
    cajas: row.cajas,
    blisters: row.blisters,
    unidades: row.unidades,
    blisters_por_caja: bpc,
    unidades_por_blister: upb,
    precio_caja: precioCaja,
    precio_blister: precioBlister,
    precio_unidad: precioUnidad,
    porcentaje_ganancia: row.porcentaje_ganancia,
    margen_blister: row.margen_blister,
    margen_unidad: row.margen_unidad,
    lote: row.lote || '',
    fecha_vencimiento: row.fecha_vencimiento || null,
    registro_invima: row.registro_invima || '',
    seccion: row.seccion || '',
    ubicacion: row.ubicacion || '',
    stock_minimo: row.stock_minimo,
    iva_porcentaje: row.iva_porcentaje ?? 0,
    requiere_formula: Boolean(row.requiere_formula),
  })
  if (!validation.success) {
    return { ok: false, error: validation.error.issues.map((e) => e.message).join(', ') }
  }
  return { ok: true, args: argsRpcInventario(validation.data, {}) }
}

/**
 * Ejecuta tareas con un máximo de `limite` a la vez, en orden de llegada. Si una
 * tarea pide detener (por ejemplo, sin conexión), las pendientes no se ejecutan.
 */
export async function ejecutarEnParalelo<T, R>(
  items: readonly T[],
  limite: number,
  tarea: (item: T, indice: number) => Promise<R>,
  opciones: { alAvanzar?: (hechos: number, total: number) => void; detener?: () => boolean } = {}
): Promise<Array<R | undefined>> {
  const resultados: Array<R | undefined> = new Array(items.length).fill(undefined)
  let siguiente = 0
  let hechos = 0
  const trabajador = async () => {
    while (siguiente < items.length) {
      if (opciones.detener?.()) return
      const i = siguiente++
      resultados[i] = await tarea(items[i], i)
      hechos++
      opciones.alAvanzar?.(hechos, items.length)
    }
  }
  const n = Math.max(1, Math.min(limite, items.length))
  await Promise.all(Array.from({ length: n }, trabajador))
  return resultados
}

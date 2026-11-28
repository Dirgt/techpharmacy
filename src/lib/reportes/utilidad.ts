/**
 * Reporte de ganancia: interpreta la respuesta de utilidad_resumen (claves cortas
 * para que un año completo pese pocos KB) y arma los rangos de fechas.
 */
export interface UtilidadDia {
  fecha: string
  ventas: number
  costo: number
  gastos: number
  utilidad: number
}

export interface UtilidadProducto {
  id: string
  nombre: string
  cajas: number
  ventas: number
  costo: number
  utilidad: number
  margen: number | null
  /** Incluye ventas anteriores sin costo guardado (se usó el costo actual). */
  estimado: boolean
}

export interface ResumenUtilidad {
  desde: string
  hasta: string
  totales: {
    ventas: number
    costo: number
    utilidad: number
    gastos: number
    /** Ganancia después de gastos. */
    neta: number
    margen: number | null
    devoluciones: number
    lineasEstimadas: number
  }
  porDia: UtilidadDia[]
  porProducto: UtilidadProducto[]
}

const n = (v: unknown) => {
  const x = Number(v)
  return Number.isFinite(x) ? x : 0
}

/** Margen sobre la venta en %, con un decimal; null si no hubo ventas. */
export function margenPct(ventas: number, utilidad: number): number | null {
  if (!(ventas > 0)) return null
  return Math.round((utilidad / ventas) * 1000) / 10
}

export function parsearResumenUtilidad(raw: unknown): ResumenUtilidad {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const t = (r.totales && typeof r.totales === 'object' ? r.totales : {}) as Record<string, unknown>
  const ventas = n(t.ventas)
  const costo = n(t.costo)
  const gastos = n(t.gastos)
  const utilidad = ventas - costo
  const porDia = (Array.isArray(r.porDia) ? r.porDia : []).map((x) => {
    const d = (x ?? {}) as Record<string, unknown>
    const v = n(d.v)
    const c = n(d.c)
    return { fecha: String(d.f ?? ''), ventas: v, costo: c, gastos: n(d.g), utilidad: v - c }
  })
  const porProducto = (Array.isArray(r.porProducto) ? r.porProducto : []).map((x) => {
    const p = (x ?? {}) as Record<string, unknown>
    const v = n(p.v)
    const c = n(p.c)
    return {
      id: String(p.id ?? ''),
      nombre: String(p.n ?? 'Producto'),
      cajas: n(p.q),
      ventas: v,
      costo: c,
      utilidad: v - c,
      margen: margenPct(v, v - c),
      estimado: p.e === true,
    }
  })
  return {
    desde: String(r.desde ?? ''),
    hasta: String(r.hasta ?? ''),
    totales: {
      ventas,
      costo,
      utilidad,
      gastos,
      neta: utilidad - gastos,
      margen: margenPct(ventas, utilidad),
      devoluciones: n(t.devoluciones),
      lineasEstimadas: n(t.lineasEstimadas),
    },
    porDia,
    porProducto,
  }
}

export type PresetRango = 'hoy' | 'ayer' | '7d' | 'mes' | 'mes_anterior'

const sumarDias = (fecha: string, dias: number) => {
  const [y, m, d] = fecha.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + dias, 12)).toISOString().slice(0, 10)
}

/** Rango de fechas (YYYY-MM-DD, inclusivo) a partir de la fecha de hoy en Bogotá. */
export function rangoPreset(preset: PresetRango, hoy: string): { desde: string; hasta: string } {
  if (preset === 'ayer') {
    const ayer = sumarDias(hoy, -1)
    return { desde: ayer, hasta: ayer }
  }
  if (preset === '7d') return { desde: sumarDias(hoy, -6), hasta: hoy }
  if (preset === 'mes') return { desde: `${hoy.slice(0, 7)}-01`, hasta: hoy }
  if (preset === 'mes_anterior') {
    const finAnterior = sumarDias(`${hoy.slice(0, 7)}-01`, -1)
    return { desde: `${finAnterior.slice(0, 7)}-01`, hasta: finAnterior }
  }
  return { desde: hoy, hasta: hoy }
}

const celda = (texto: string) => `"${texto.replace(/"/g, '""')}"`

/** Filas CSV (separador ;) de la ganancia por producto, para abrir en Excel. */
export function csvUtilidadProductos(productos: UtilidadProducto[]): string[] {
  const encabezado = ['Producto', 'Cajas equivalentes', 'Ventas sin IVA', 'Costo', 'Ganancia', 'Margen %', 'Costo estimado']
  return [
    encabezado.join(';'),
    ...productos.map((p) =>
      [
        celda(p.nombre),
        p.cajas.toFixed(2).replace('.', ','),
        Math.round(p.ventas),
        Math.round(p.costo),
        Math.round(p.utilidad),
        p.margen === null ? '' : String(p.margen).replace('.', ','),
        p.estimado ? 'Sí' : 'No',
      ].join(';')
    ),
  ]
}

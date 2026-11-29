/**
 * Devoluciones de clientes con el mismo cálculo de devolver_items_tx
 * (supabase/migrations/20261128194210). El navegador muestra el valor antes de
 * confirmar; la base lo recalcula y rechaza la devolución si difiere en más de $1.
 */
import { aplicarDescuento, calcularIvaLinea } from './montos.ts'

export type Presentaciones = { c: number; b: number; u: number }

export interface LineaVendida {
  /** factura_detalles.id */
  id: string
  producto_id: string | null
  nombre: string
  cantidad_cajas: number
  cantidad_blisters: number
  cantidad_unidades: number
  /** Neto cobrado por la línea: después del descuento y sin IVA. */
  precio_unitario: number
  iva_porcentaje: number
  iva_monto: number
  /** Precio por presentación al vender. null en ventas anteriores a la Fase 2. */
  precios: { c?: number; b?: number; u?: number } | null
}

export interface DevueltoLinea extends Presentaciones {
  neto: number
  iva: number
}

const entero = (v: unknown) => {
  const n = Math.floor(Number(v))
  return Number.isFinite(n) && n > 0 ? n : 0
}
const dinero = (v: unknown) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

/** Suma lo ya devuelto de cada línea a partir de devoluciones.items. */
export function sumarDevuelto(devoluciones: Array<{ items: unknown }>): Map<string, DevueltoLinea> {
  const mapa = new Map<string, DevueltoLinea>()
  for (const dev of devoluciones) {
    if (!Array.isArray(dev.items)) continue
    for (const raw of dev.items) {
      const it = (raw ?? {}) as Record<string, unknown>
      const d = typeof it.d === 'string' ? it.d : ''
      if (!d) continue
      const prev = mapa.get(d) ?? { c: 0, b: 0, u: 0, neto: 0, iva: 0 }
      mapa.set(d, {
        c: prev.c + entero(it.c),
        b: prev.b + entero(it.b),
        u: prev.u + entero(it.u),
        neto: prev.neto + dinero(it.neto),
        iva: prev.iva + dinero(it.iva),
      })
    }
  }
  return mapa
}

/** Lo que aún se puede devolver de cada presentación de una línea. */
export function disponibleDevolver(linea: LineaVendida, previo?: DevueltoLinea): Presentaciones {
  return {
    c: Math.max(0, entero(linea.cantidad_cajas) - (previo?.c ?? 0)),
    b: Math.max(0, entero(linea.cantidad_blisters) - (previo?.b ?? 0)),
    u: Math.max(0, entero(linea.cantidad_unidades) - (previo?.u ?? 0)),
  }
}

export interface ResultadoLinea {
  id: string
  neto: number
  iva: number
  /** Sin precios guardados (venta anterior): valor proporcional a las unidades. */
  estimado: boolean
}

export interface ResultadoDevolucion {
  lineas: ResultadoLinea[]
  /** Valor a reintegrar con IVA; nunca supera lo que falta por devolver de la venta. */
  total: number
  /** Con esta devolución ya no queda nada por devolver de la venta. */
  todoDevuelto: boolean
  estimado: boolean
  /** Formato de p_items de devolver_items_tx. */
  items: Array<{ d: string; c: number; b: number; u: number }>
}

/**
 * Valor de una devolución. Por línea: precio de la venta por presentación con el
 * descuento de la factura y su IVA; al completar una línea, lo que faltaba de ella;
 * al completar la venta, lo que faltaba de la venta.
 */
export function calcularDevolucion(params: {
  lineas: LineaVendida[]
  previos: Map<string, DevueltoLinea>
  cantidades: Record<string, Partial<Presentaciones>>
  descuentoPct: number
  totalFactura: number
  totalDevuelto: number
  /** Conversiones vigentes por producto, solo para ventas sin precios guardados. */
  conversiones?: Record<string, { bpc: number; upb: number }>
}): ResultadoDevolucion {
  const resultado: ResultadoLinea[] = []
  const items: ResultadoDevolucion['items'] = []
  let todoDevuelto = true
  let estimado = false
  let suma = 0

  for (const linea of params.lineas) {
    const previo = params.previos.get(linea.id)
    const libre = disponibleDevolver(linea, previo)
    const pedido = params.cantidades[linea.id] ?? {}
    const x = {
      c: Math.min(entero(pedido.c), libre.c),
      b: Math.min(entero(pedido.b), libre.b),
      u: Math.min(entero(pedido.u), libre.u),
    }
    if (x.c !== libre.c || x.b !== libre.b || x.u !== libre.u) todoDevuelto = false
    if (x.c + x.b + x.u === 0) continue

    const completa = x.c === libre.c && x.b === libre.b && x.u === libre.u
    const netoLinea = dinero(linea.precio_unitario)
    const ivaLinea = dinero(linea.iva_monto)
    const prevNeto = previo?.neto ?? 0
    const prevIva = previo?.iva ?? 0
    let neto: number
    let iva: number
    let lineaEstimada = false

    if (linea.precios) {
      const base =
        dinero(linea.precios.c) * x.c + dinero(linea.precios.b) * x.b + dinero(linea.precios.u) * x.u
      neto = aplicarDescuento(base, params.descuentoPct)
      iva = calcularIvaLinea(neto, linea.iva_porcentaje)
    } else {
      lineaEstimada = true
      const conv = (linea.producto_id && params.conversiones?.[linea.producto_id]) || { bpc: 1, upb: 1 }
      const bpc = Math.max(1, entero(conv.bpc))
      const upb = Math.max(1, entero(conv.upb))
      const uLinea = Math.max(
        1,
        (entero(linea.cantidad_cajas) * bpc + entero(linea.cantidad_blisters)) * upb +
          entero(linea.cantidad_unidades)
      )
      const uDev = (x.c * bpc + x.b) * upb + x.u
      neto = Math.round((netoLinea * uDev) / uLinea)
      iva = Math.round((ivaLinea * uDev) / uLinea)
    }
    if (completa) {
      neto = netoLinea - prevNeto
      iva = ivaLinea - prevIva
    }
    neto = Math.max(0, Math.min(neto, netoLinea - prevNeto))
    iva = Math.max(0, Math.min(iva, ivaLinea - prevIva))

    resultado.push({ id: linea.id, neto, iva, estimado: lineaEstimada })
    items.push({ d: linea.id, ...x })
    estimado = estimado || lineaEstimada
    suma += neto + iva
  }

  const restante = Math.max(0, dinero(params.totalFactura) - dinero(params.totalDevuelto))
  const total = items.length === 0 ? 0 : todoDevuelto ? restante : Math.min(suma, restante)
  return { lineas: resultado, total, todoDevuelto, estimado, items }
}

/**
 * En un crédito pendiente la devolución baja primero la deuda; solo el excedente se
 * entrega al cliente. En una venta pagada todo se reembolsa.
 */
export function repartirDevolucion(p: {
  total: number
  estadoPago: string | null | undefined
  totalFactura: number
  totalDevuelto: number
  montoAbonado: number
}): { abonoCredito: number; reembolso: number } {
  const saldo =
    p.estadoPago === 'pendiente'
      ? Math.max(0, dinero(p.totalFactura) - dinero(p.totalDevuelto) - dinero(p.montoAbonado))
      : 0
  const abonoCredito = Math.min(Math.max(0, dinero(p.total)), saldo)
  return { abonoCredito, reembolso: Math.max(0, dinero(p.total) - abonoCredito) }
}

/** Convierte un detalle de factura (VENTAS_SELECT) en una línea devolvible. */
export function lineaVendidaDesdeDetalle(d: Record<string, unknown>): LineaVendida | null {
  if (typeof d.id !== 'string') return null
  const producto = (d.producto ?? null) as { nombre?: string | null } | null
  const precios = d.precios && typeof d.precios === 'object' ? (d.precios as LineaVendida['precios']) : null
  return {
    id: d.id,
    producto_id: typeof d.producto_id === 'string' ? d.producto_id : null,
    nombre: producto?.nombre || 'Producto',
    cantidad_cajas: entero(d.cantidad_cajas),
    cantidad_blisters: entero(d.cantidad_blisters),
    cantidad_unidades: entero(d.cantidad_unidades),
    precio_unitario: dinero(d.precio_unitario),
    iva_porcentaje: dinero(d.iva_porcentaje),
    iva_monto: dinero(d.iva_monto),
    precios,
  }
}

export const MOTIVOS_DEVOLUCION = [
  'El cliente se equivocó de producto',
  'Cambio de fórmula médica',
  'Producto en mal estado',
  'Error al facturar',
] as const

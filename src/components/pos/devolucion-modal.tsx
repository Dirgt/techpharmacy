'use client'

import { useEffect, useMemo, useState } from 'react'
import { Minus, Plus, RotateCcw, X } from 'lucide-react'
import { toast } from '@/lib/toast'
import { formatCurrency } from '@/lib/utils'
import {
  MOTIVOS_DEVOLUCION,
  calcularDevolucion,
  disponibleDevolver,
  lineaVendidaDesdeDetalle,
  repartirDevolucion,
  sumarDevuelto,
  type DevueltoLinea,
  type LineaVendida,
  type Presentaciones,
} from '@/lib/pos/devoluciones'
import {
  cargarDevolucionesFactura,
  devolverProductos,
  type ResultadoDevolucionBD,
} from '@/lib/pos/ventas-navegador'

type Metodo = 'efectivo' | 'transferencia' | 'tarjeta'

const ETIQUETAS: Record<keyof Presentaciones, [string, string]> = {
  c: ['caja', 'cajas'],
  b: ['blíster', 'blísteres'],
  u: ['unidad', 'unidades'],
}

function Paso({
  valor,
  max,
  etiqueta,
  onCambio,
}: {
  valor: number
  max: number
  etiqueta: string
  onCambio: (v: number) => void
}) {
  return (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        aria-label={`Menos ${etiqueta}`}
        disabled={valor <= 0}
        onClick={() => onCambio(valor - 1)}
        className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center disabled:opacity-40"
      >
        <Minus className="w-4 h-4" />
      </button>
      <span className="w-8 text-center text-base font-black text-slate-900" aria-live="polite">
        {valor}
      </span>
      <button
        type="button"
        aria-label={`Más ${etiqueta}`}
        disabled={valor >= max}
        onClick={() => onCambio(valor + 1)}
        className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center disabled:opacity-40"
      >
        <Plus className="w-4 h-4" />
      </button>
      <span className="text-sm font-semibold text-slate-500">
        {etiqueta} <span className="text-slate-500">(máx. {max})</span>
      </span>
    </div>
  )
}

/** Devolución parcial o total de una venta desde "Ventas del día". */
export function DevolucionModal({
  factura,
  numeroFactura,
  cajaId,
  conversiones,
  onCerrar,
  onRegistrada,
}: {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  factura: any
  numeroFactura: string
  cajaId: string | null
  conversiones: Record<string, { bpc: number; upb: number }>
  onCerrar: () => void
  onRegistrada: (resultado: ResultadoDevolucionBD) => void
}) {
  const [previos, setPrevios] = useState<Map<string, DevueltoLinea> | null>(null)
  const [errorCarga, setErrorCarga] = useState<string | null>(null)
  const [cantidades, setCantidades] = useState<Record<string, Presentaciones>>({})
  const [motivo, setMotivo] = useState('')
  const [metodo, setMetodo] = useState<Metodo>('efectivo')
  const [reintegrar, setReintegrar] = useState(true)
  const [guardando, setGuardando] = useState(false)

  const lineas = useMemo<LineaVendida[]>(
    () =>
      ((factura?.detalles as Record<string, unknown>[] | undefined) || [])
        .map(lineaVendidaDesdeDetalle)
        .filter((l): l is LineaVendida => l !== null),
    [factura]
  )

  // Lo ya devuelto de esta venta: define cuánto queda por devolver de cada línea.
  useEffect(() => {
    let activo = true
    void cargarDevolucionesFactura(factura.id).then((res) => {
      if (!activo) return
      if (res.success) setPrevios(sumarDevuelto(res.devoluciones))
      else setErrorCarga(res.error)
    })
    return () => {
      activo = false
    }
  }, [factura.id])

  useEffect(() => {
    const alPresionar = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !guardando) onCerrar()
    }
    window.addEventListener('keydown', alPresionar)
    return () => window.removeEventListener('keydown', alPresionar)
  }, [guardando, onCerrar])

  const resultado = useMemo(
    () =>
      calcularDevolucion({
        lineas,
        previos: previos ?? new Map(),
        cantidades,
        descuentoPct: Number(factura.descuento_porcentaje) || 0,
        totalFactura: Number(factura.total) || 0,
        totalDevuelto: Number(factura.total_devuelto) || 0,
        conversiones,
      }),
    [lineas, previos, cantidades, factura, conversiones]
  )
  const reparto = repartirDevolucion({
    total: resultado.total,
    estadoPago: factura.estado_pago,
    totalFactura: Number(factura.total) || 0,
    totalDevuelto: Number(factura.total_devuelto) || 0,
    montoAbonado: Number(factura.monto_abonado) || 0,
  })
  const valorPorLinea = new Map(resultado.lineas.map((l) => [l.id, l.neto + l.iva]))
  const puedeConfirmar = previos !== null && resultado.items.length > 0 && motivo.trim().length >= 3 && !guardando

  const cambiar = (id: string, clave: keyof Presentaciones, valor: number) =>
    setCantidades((prev) => ({
      ...prev,
      [id]: { ...(prev[id] ?? { c: 0, b: 0, u: 0 }), [clave]: Math.max(0, valor) },
    }))

  const devolverTodo = () => {
    if (!previos) return
    const todo: Record<string, Presentaciones> = {}
    for (const linea of lineas) todo[linea.id] = disponibleDevolver(linea, previos.get(linea.id))
    setCantidades(todo)
  }

  const confirmar = async () => {
    if (!puedeConfirmar) return
    setGuardando(true)
    const res = await devolverProductos({
      facturaId: factura.id,
      items: resultado.items,
      motivo,
      cajaSesionId: cajaId,
      metodoReembolso: metodo,
      reintegrar,
      // Ventas sin precios guardados: el valor es aproximado y lo fija la base.
      totalCliente: resultado.estimado ? null : resultado.total,
    })
    setGuardando(false)
    if (!res.success) {
      toast.error(res.error)
      return
    }
    const r = res.data
    const entregar = Number(r.reembolso) || 0
    const credito = Number(r.abono_credito) || 0
    toast.success(
      entregar > 0
        ? `Devolución registrada. Entrega ${formatCurrency(entregar)} al cliente (${r.metodo_reembolso || metodo}).`
        : `Devolución registrada. Se descontaron ${formatCurrency(credito)} del crédito.`
    )
    onRegistrada(r)
  }

  const yaDevuelto = Number(factura.total_devuelto) || 0

  const describir = (p: Presentaciones) =>
    (['c', 'b', 'u'] as const)
      .filter((k) => p[k] > 0)
      .map((k) => `${p[k]} ${p[k] === 1 ? ETIQUETAS[k][0] : ETIQUETAS[k][1]}`)
      .join(' · ')

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="titulo-devolucion"
    >
      <div className="bg-white rounded-3xl max-w-2xl w-full max-h-[92vh] overflow-y-auto p-6 shadow-2xl space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
              <RotateCcw className="w-5 h-5" />
            </div>
            <div>
              <h3 id="titulo-devolucion" className="text-lg font-black text-slate-900">
                Devolver productos de la venta {numeroFactura}
              </h3>
              <p className="text-sm text-slate-500">
                {factura.cliente_nombre || 'Consumidor Final'} · Total de la venta {formatCurrency(factura.total)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCerrar}
            disabled={guardando}
            aria-label="Cerrar"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {yaDevuelto > 0 && (
          <p className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-sm font-bold text-amber-800">
            Ya se devolvieron {formatCurrency(yaDevuelto)} de esta venta en devoluciones anteriores.
          </p>
        )}
        {errorCarga && (
          <p className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-sm font-bold text-rose-700">{errorCarga}</p>
        )}
        {previos === null && !errorCarga && (
          <p className="text-sm font-semibold text-slate-500 animate-pulse">Revisando lo ya devuelto...</p>
        )}

        {previos && (
          <>
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm font-black text-slate-700">¿Qué devuelve el cliente?</p>
              <button
                type="button"
                onClick={devolverTodo}
                className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-sm font-bold text-slate-700"
              >
                Devolver todo
              </button>
            </div>

            <div className="space-y-3">
              {lineas.map((linea) => {
                const libre = disponibleDevolver(linea, previos.get(linea.id))
                const agotada = libre.c + libre.b + libre.u === 0
                const actual = cantidades[linea.id] ?? { c: 0, b: 0, u: 0 }
                const valor = valorPorLinea.get(linea.id)
                return (
                  <div
                    key={linea.id}
                    className={`rounded-2xl border p-4 ${agotada ? 'bg-slate-50 border-slate-100 opacity-70' : 'bg-white border-slate-200'}`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-black text-slate-900 truncate">{linea.nombre}</p>
                        <p className="text-sm text-slate-500">
                          Vendido: {describir({ c: linea.cantidad_cajas, b: linea.cantidad_blisters, u: linea.cantidad_unidades })}
                          {agotada && ' · ya devuelto por completo'}
                        </p>
                      </div>
                      {valor ? <p className="font-black text-emerald-700 shrink-0">{formatCurrency(valor)}</p> : null}
                    </div>
                    {!agotada && (
                      <div className="mt-3 flex flex-col gap-2">
                        {(['c', 'b', 'u'] as const)
                          .filter((k) => libre[k] > 0)
                          .map((k) => (
                            <Paso
                              key={k}
                              valor={Math.min(actual[k], libre[k])}
                              max={libre[k]}
                              etiqueta={libre[k] === 1 ? ETIQUETAS[k][0] : ETIQUETAS[k][1]}
                              onCambio={(v) => cambiar(linea.id, k, Math.min(v, libre[k]))}
                            />
                          ))}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>

            <div className="space-y-2">
              <label htmlFor="motivo-devolucion" className="text-sm font-bold text-slate-700 block">
                Motivo *
              </label>
              <div className="flex flex-wrap gap-2">
                {MOTIVOS_DEVOLUCION.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMotivo(m)}
                    className={`px-3 py-1.5 rounded-lg text-sm font-semibold border ${
                      motivo === m ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
              <input
                id="motivo-devolucion"
                type="text"
                value={motivo}
                maxLength={300}
                onChange={(e) => setMotivo(e.target.value)}
                placeholder="O escribe el motivo"
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:border-amber-500"
              />
            </div>

            <label className="flex items-start gap-3 rounded-xl border border-slate-200 p-3 cursor-pointer">
              <input
                type="checkbox"
                checked={reintegrar}
                onChange={(e) => setReintegrar(e.target.checked)}
                className="mt-1 w-4 h-4 accent-emerald-600"
              />
              <span className="text-sm text-slate-700">
                <strong>El producto vuelve a la venta</strong> (empaque cerrado y en buen estado).
                {!reintegrar && (
                  <span className="block text-rose-700 font-semibold mt-1">
                    No vuelve al inventario: su costo queda como pérdida en el reporte de ganancias.
                  </span>
                )}
              </span>
            </label>

            <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-slate-600">
                  Valor de la devolución{resultado.estimado ? ' (aproximado: venta anterior a esta versión)' : ''}
                </span>
                <span className="text-2xl font-black text-slate-900">{formatCurrency(resultado.total)}</span>
              </div>
              {reparto.abonoCredito > 0 && (
                <div className="flex items-center justify-between text-sm">
                  <span className="font-semibold text-slate-600">Se descuenta del crédito pendiente</span>
                  <span className="font-black text-amber-700">{formatCurrency(reparto.abonoCredito)}</span>
                </div>
              )}
              {reparto.reembolso > 0 && (
                <>
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-semibold text-slate-600">Se entrega al cliente</span>
                    <span className="font-black text-emerald-700">{formatCurrency(reparto.reembolso)}</span>
                  </div>
                  <div className="flex flex-wrap gap-2 pt-1" role="radiogroup" aria-label="Cómo se devuelve el dinero">
                    {(['efectivo', 'transferencia', 'tarjeta'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        role="radio"
                        aria-checked={metodo === m}
                        onClick={() => setMetodo(m)}
                        className={`px-3 py-1.5 rounded-lg text-sm font-bold border capitalize ${
                          metodo === m ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-slate-600 border-slate-200'
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                  {metodo === 'efectivo' && (
                    <p className="text-xs font-semibold text-slate-500">El efectivo sale de esta caja y se descuenta en el cierre.</p>
                  )}
                </>
              )}
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={onCerrar}
                disabled={guardando}
                className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 py-3 rounded-xl text-sm font-black"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={!puedeConfirmar}
                onClick={confirmar}
                className="flex-1 bg-amber-600 hover:bg-amber-700 text-white py-3 rounded-xl text-sm font-black disabled:opacity-50"
              >
                {guardando ? 'Registrando...' : `Registrar devolución de ${formatCurrency(resultado.total)}`}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

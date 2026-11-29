'use client'

import { useEffect, useMemo, useState } from 'react'
import { FileDown, Info, Search } from 'lucide-react'
import { toast } from '@/lib/toast'
import { createClient } from '@/lib/supabase/client'
import { mensajeErrorBD } from '@/lib/errors'
import { getBogotaDateString } from '@/lib/date/bogota'
import { formatCurrency } from '@/lib/utils'
import {
  csvUtilidadProductos,
  parsearResumenUtilidad,
  rangoPreset,
  type PresetRango,
  type ResumenUtilidad,
} from '@/lib/reportes/utilidad'
import { UtilidadChart } from './utilidad-chart'

const PRESETS: Array<{ id: PresetRango; texto: string }> = [
  { id: 'hoy', texto: 'Hoy' },
  { id: 'ayer', texto: 'Ayer' },
  { id: '7d', texto: 'Últimos 7 días' },
  { id: 'mes', texto: 'Este mes' },
  { id: 'mes_anterior', texto: 'Mes anterior' },
]

type Orden = 'ganancia' | 'perdida' | 'ventas'

function descargarCsv(nombre: string, lineas: string[]) {
  const blob = new Blob(['\uFEFF' + lineas.join('\n')], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = nombre
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

/** Reportes > Ganancias: ventas sin IVA menos el costo de lo vendido. */
export function GananciasTab() {
  const hoy = getBogotaDateString()
  const [preset, setPreset] = useState<PresetRango | 'personalizado'>('hoy')
  const [rango, setRango] = useState(() => rangoPreset('hoy', hoy))
  const [resultado, setResultado] = useState<{ clave: string; datos?: ResumenUtilidad; error?: string } | null>(null)
  const [busqueda, setBusqueda] = useState('')
  const [orden, setOrden] = useState<Orden>('ganancia')
  const [limite, setLimite] = useState(50)

  const clave = `${rango.desde}|${rango.hasta}`
  const cargando = resultado?.clave !== clave

  // Una sola llamada agregada en la base por rango (pocos KB, sin funciones de Vercel).
  useEffect(() => {
    let activo = true
    createClient()
      .rpc('utilidad_resumen', { p_desde: rango.desde, p_hasta: rango.hasta })
      .then(({ data, error }) => {
        if (!activo) return
        if (error) {
          setResultado({
            clave,
            error: error.code ? mensajeErrorBD(error, 'No se pudo calcular la ganancia.') : 'Sin conexión: no se pudo calcular la ganancia.',
          })
        } else {
          setResultado({ clave, datos: parsearResumenUtilidad(data) })
        }
      })
    return () => {
      activo = false
    }
  }, [clave, rango.desde, rango.hasta])

  const datos = resultado?.clave === clave ? resultado.datos : undefined

  const productos = useMemo(() => {
    const q = busqueda.trim().toLowerCase()
    const lista = (datos?.porProducto ?? []).filter((p) => !q || p.nombre.toLowerCase().includes(q))
    const ordenada = [...lista]
    if (orden === 'perdida') ordenada.sort((a, b) => a.utilidad - b.utilidad)
    else if (orden === 'ventas') ordenada.sort((a, b) => b.ventas - a.ventas)
    else ordenada.sort((a, b) => b.utilidad - a.utilidad)
    return ordenada
  }, [datos, busqueda, orden])

  const elegirPreset = (id: PresetRango) => {
    setPreset(id)
    setRango(rangoPreset(id, hoy))
    setLimite(50)
  }

  const cambiarFecha = (campo: 'desde' | 'hasta', valor: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(valor)) return
    setPreset('personalizado')
    setRango((r) => {
      const nuevo = { ...r, [campo]: valor }
      return nuevo.desde > nuevo.hasta ? { desde: nuevo.hasta, hasta: nuevo.desde } : nuevo
    })
    setLimite(50)
  }

  const exportar = () => {
    if (!datos || datos.porProducto.length === 0) {
      toast.error('No hay ventas en este periodo')
      return
    }
    descargarCsv(`ganancias_${rango.desde}_a_${rango.hasta}.csv`, csvUtilidadProductos(productos))
    toast.success('Ganancias exportadas para Excel')
  }

  const t = datos?.totales
  const tarjetas = t
    ? [
        { titulo: 'Vendido sin IVA', valor: t.ventas, nota: t.devoluciones > 0 ? `Ya descuenta devoluciones por ${formatCurrency(t.devoluciones)}` : 'Lo cobrado, sin el IVA', color: 'text-slate-900' },
        { titulo: 'Costo de lo vendido', valor: t.costo, nota: 'Lo que pagaste por esos productos', color: 'text-slate-900' },
        { titulo: 'Ganancia bruta', valor: t.utilidad, nota: t.margen === null ? 'Sin ventas' : `Margen ${t.margen}% sobre la venta`, color: t.utilidad >= 0 ? 'text-emerald-700' : 'text-rose-700' },
        { titulo: 'Gastos del periodo', valor: t.gastos, nota: 'Registrados en caja', color: 'text-slate-900' },
        { titulo: 'Ganancia después de gastos', valor: t.neta, nota: 'Ganancia bruta menos gastos', color: t.neta >= 0 ? 'text-emerald-700' : 'text-rose-700' },
      ]
    : []

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-3xl border border-slate-100 shadow-sm p-5 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => elegirPreset(p.id)}
                className={`px-3.5 py-2 rounded-xl text-sm font-bold border transition-colors ${
                  preset === p.id ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {p.texto}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-600">
            <label className="flex items-center gap-2">
              Desde
              <input
                type="date"
                value={rango.desde}
                max={hoy}
                onChange={(e) => cambiarFecha('desde', e.target.value)}
                className="px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm font-bold text-slate-700"
              />
            </label>
            <label className="flex items-center gap-2">
              Hasta
              <input
                type="date"
                value={rango.hasta}
                max={hoy}
                onChange={(e) => cambiarFecha('hasta', e.target.value)}
                className="px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm font-bold text-slate-700"
              />
            </label>
          </div>
        </div>
        <button
          type="button"
          onClick={exportar}
          disabled={!datos || datos.porProducto.length === 0}
          className="px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-sm font-black inline-flex items-center gap-2 disabled:opacity-50 self-start lg:self-auto"
        >
          <FileDown className="w-4 h-4" />
          Exportar a Excel (CSV)
        </button>
      </div>

      <p className="flex items-start gap-2 text-sm text-slate-500">
        <Info className="w-4 h-4 mt-0.5 shrink-0" />
        Ganancia = lo vendido sin IVA menos lo que costó cada producto según su lote de compra. Las devoluciones restan el
        día en que ocurren; si el producto no volvió al inventario, su costo queda como pérdida.
      </p>

      {resultado?.error && !cargando && (
        <p className="rounded-2xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm font-bold text-rose-700">{resultado.error}</p>
      )}
      {cargando && <p className="text-sm font-bold text-slate-500 animate-pulse">Calculando ganancias...</p>}

      {datos && !cargando && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
            {tarjetas.map((c) => (
              <div key={c.titulo} className="bg-white rounded-2xl border border-slate-100 shadow-sm p-5">
                <p className="text-sm font-black text-slate-500">{c.titulo}</p>
                <p className={`mt-1 text-2xl font-black tracking-tight ${c.color}`}>{formatCurrency(c.valor)}</p>
                <p className="mt-1 text-xs font-semibold text-slate-500">{c.nota}</p>
              </div>
            ))}
          </div>

          {t && t.lineasEstimadas > 0 && (
            <p className="rounded-2xl bg-amber-50 border border-amber-200 px-4 py-3 text-sm font-semibold text-amber-800">
              {t.lineasEstimadas} venta(s) son anteriores a esta versión y no guardaron su costo: se usó el costo actual
              del producto (marcadas con *).
            </p>
          )}

          {datos.porDia.length > 1 && (
            <div className="bg-white rounded-3xl border border-slate-100 shadow-sm p-6">
              <h2 className="text-lg font-black text-slate-900">Ganancia por día</h2>
              <p className="text-sm text-slate-500 mb-4">Verde: ganancia. Rojo: pérdida.</p>
              <UtilidadChart data={datos.porDia} />
            </div>
          )}

          <div className="bg-white rounded-3xl border border-slate-100 shadow-sm overflow-hidden">
            <div className="p-5 border-b border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-black text-slate-900">Ganancia por producto</h2>
                <p className="text-sm text-slate-500">{datos.porProducto.length} productos vendidos en el periodo</p>
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={busqueda}
                    onChange={(e) => setBusqueda(e.target.value)}
                    placeholder="Buscar producto"
                    className="w-full sm:w-56 pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:border-emerald-500"
                  />
                </div>
                <select
                  value={orden}
                  onChange={(e) => setOrden(e.target.value as Orden)}
                  className="px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm font-bold text-slate-700"
                  aria-label="Ordenar productos"
                >
                  <option value="ganancia">Más ganancia primero</option>
                  <option value="perdida">Menos ganancia o pérdida primero</option>
                  <option value="ventas">Más vendidos primero</option>
                </select>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-xs font-black text-slate-500">
                  <tr>
                    <th className="px-5 py-3">Producto</th>
                    <th className="px-5 py-3 text-right">Cajas</th>
                    <th className="px-5 py-3 text-right">Vendido sin IVA</th>
                    <th className="px-5 py-3 text-right">Costo</th>
                    <th className="px-5 py-3 text-right">Ganancia</th>
                    <th className="px-5 py-3 text-right">Margen</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {productos.slice(0, limite).map((p) => (
                    <tr key={p.id} className={p.utilidad < 0 ? 'bg-rose-50/50' : 'hover:bg-slate-50/60'}>
                      <td className="px-5 py-3 font-bold text-slate-800">
                        {p.nombre}
                        {p.estimado && <span className="text-amber-600" title="Costo estimado"> *</span>}
                        {p.utilidad < 0 && (
                          <span className="ml-2 rounded-md bg-rose-100 px-1.5 py-0.5 text-xs font-black text-rose-700">Pérdida</span>
                        )}
                      </td>
                      <td className="px-5 py-3 text-right text-slate-600">{p.cajas.toLocaleString('es-CO', { maximumFractionDigits: 2 })}</td>
                      <td className="px-5 py-3 text-right font-semibold text-slate-700">{formatCurrency(p.ventas)}</td>
                      <td className="px-5 py-3 text-right text-slate-600">{formatCurrency(p.costo)}</td>
                      <td className={`px-5 py-3 text-right font-black ${p.utilidad >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                        {formatCurrency(p.utilidad)}
                      </td>
                      <td className="px-5 py-3 text-right font-bold text-slate-600">{p.margen === null ? '—' : `${p.margen}%`}</td>
                    </tr>
                  ))}
                  {productos.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-5 py-12 text-center font-bold text-slate-500">
                        No hay ventas en este periodo.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {productos.length > limite && (
              <div className="p-4 border-t border-slate-100 text-center">
                <button
                  type="button"
                  onClick={() => setLimite((l) => l + 50)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-sm font-bold text-slate-700"
                >
                  Ver más ({productos.length - limite} restantes)
                </button>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}

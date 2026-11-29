'use client'

import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  Coins,
  Download,
  HelpCircle,
  Package,
  ReceiptText,
  Search,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react'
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

type Orden = 'ganancia' | 'perdida' | 'ventas' | 'margen_bajo'

function descargarCsvTexto(nombre: string, lineas: string[]) {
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

/** Reportes > Cuánto Gané: ventas sin IVA menos el costo real de compra de lo vendido. */
export function GananciasTab() {
  const hoy = getBogotaDateString()
  const [preset, setPreset] = useState<PresetRango | 'personalizado'>('mes')
  const [rango, setRango] = useState(() => rangoPreset('mes', hoy))
  const [resultado, setResultado] = useState<{
    clave: string
    datos?: ResumenUtilidad
    error?: string
  } | null>(null)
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
            error: error.code
              ? mensajeErrorBD(error, 'No se pudo calcular la ganancia.')
              : 'Sin conexión: no se pudo calcular la ganancia.',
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
    const lista = (datos?.porProducto ?? []).filter(
      (p) => !q || p.nombre.toLowerCase().includes(q)
    )
    const ordenada = [...lista]
    if (orden === 'perdida') {
      ordenada.sort((a, b) => a.utilidad - b.utilidad)
    } else if (orden === 'margen_bajo') {
      ordenada.sort((a, b) => (a.margen ?? -999) - (b.margen ?? -999))
    } else if (orden === 'ventas') {
      ordenada.sort((a, b) => b.ventas - a.ventas)
    } else {
      ordenada.sort((a, b) => b.utilidad - a.utilidad)
    }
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
      toast.error('No hay ventas en este periodo para exportar')
      return
    }
    descargarCsvTexto(
      `ganancias_${rango.desde}_a_${rango.hasta}.csv`,
      csvUtilidadProductos(productos)
    )
    toast.success('Reporte de ganancias descargado para Excel')
  }

  const t = datos?.totales
  const pesosPorCadaCien =
    t && t.margen !== null ? Math.max(0, Math.round(t.margen)) : null

  return (
    <div className="space-y-6">
      {/* 1. Selector de fechas claro + Botón Excel */}
      <div className="rounded-3xl border border-slate-200/80 bg-white p-5 sm:p-6 shadow-sm flex flex-col xl:flex-row xl:items-center justify-between gap-4 print:hidden">
        <div className="space-y-3">
          <div>
            <p className="text-xs font-black uppercase tracking-wider text-emerald-700 flex items-center gap-1.5">
              <Calendar className="h-3.5 w-3.5" />
              Elige el periodo que quieres revisar
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => elegirPreset(p.id)}
                  className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-black transition-all cursor-pointer ${
                    preset === p.id
                      ? 'bg-slate-900 text-white shadow-sm'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
                  }`}
                >
                  {p.texto}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs font-bold text-slate-600">
            <label className="inline-flex items-center gap-2 rounded-xl bg-slate-50 border border-slate-200 px-3 py-1.5">
              <span>Desde:</span>
              <input
                type="date"
                value={rango.desde}
                max={hoy}
                onChange={(e) => cambiarFecha('desde', e.target.value)}
                className="bg-transparent font-black text-slate-900 outline-none cursor-pointer"
              />
            </label>
            <label className="inline-flex items-center gap-2 rounded-xl bg-slate-50 border border-slate-200 px-3 py-1.5">
              <span>Hasta:</span>
              <input
                type="date"
                value={rango.hasta}
                max={hoy}
                onChange={(e) => cambiarFecha('hasta', e.target.value)}
                className="bg-transparent font-black text-slate-900 outline-none cursor-pointer"
              />
            </label>
          </div>
        </div>

        <button
          type="button"
          onClick={exportar}
          disabled={!datos || datos.porProducto.length === 0}
          className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 py-2.5 text-xs sm:text-sm font-black text-white shadow-sm disabled:opacity-45 self-start xl:self-auto cursor-pointer"
        >
          <Download className="h-4 w-4" />
          Descargar Ganancias en Excel
        </button>
      </div>

      {/* 2. Explicación visual súper sencilla de cómo se calcula la ganancia */}
      <div className="rounded-2xl border border-emerald-200/80 bg-gradient-to-r from-emerald-50/80 via-teal-50/50 to-white p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="rounded-xl bg-emerald-600 p-2 text-white shrink-0 mt-0.5">
            <HelpCircle className="h-4 w-4" />
          </div>
          <div>
            <p className="text-sm font-black text-slate-900">
              ¿Cómo se calcula cuánto ganaste realmente?
            </p>
            <p className="text-xs font-semibold text-slate-600 mt-0.5">
              A lo que vendiste (sin IVA) le restamos lo que te costó comprar esos mismos productos y los gastos de caja del periodo.
            </p>
          </div>
        </div>

        {pesosPorCadaCien !== null && (
          <div className="shrink-0 rounded-xl bg-white border border-emerald-200 px-3.5 py-2 text-xs font-bold text-emerald-900 shadow-sm">
            <Sparkles className="inline h-3.5 w-3.5 text-emerald-600 mr-1" />
            Por cada <strong>$10.000</strong> vendidos, ganas aprox.{' '}
            <strong className="text-emerald-700">
              {formatCurrency(Math.round((10000 * (t?.margen ?? 0)) / 100))}
            </strong>{' '}
            en producto
          </div>
        )}
      </div>

      {resultado?.error && !cargando && (
        <div className="rounded-2xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm font-bold text-rose-700 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{resultado.error}</span>
        </div>
      )}

      {cargando && (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4 animate-pulse">
          <div className="h-32 rounded-2xl bg-white border border-slate-200/70 p-5" />
          <div className="h-32 rounded-2xl bg-white border border-slate-200/70 p-5" />
          <div className="h-32 rounded-2xl bg-white border border-slate-200/70 p-5" />
          <div className="h-32 rounded-2xl bg-white border border-slate-200/70 p-5" />
        </div>
      )}

      {datos && t && !cargando && (
        <>
          {/* 3. Ecuación visual en 4 tarjetas claras */}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {/* Paso 1: Ventas */}
            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-black uppercase tracking-wider text-slate-500">
                    1. Lo que vendiste
                  </p>
                  <p className="mt-1.5 text-2xl sm:text-3xl font-black tracking-tight text-slate-900">
                    {formatCurrency(t.ventas)}
                  </p>
                </div>
                <div className="rounded-2xl bg-sky-50 p-2.5 text-sky-600 border border-sky-100">
                  <ReceiptText className="h-5 w-5" />
                </div>
              </div>
              <p className="mt-3 text-xs font-semibold text-slate-500">
                {t.devoluciones > 0
                  ? `Ventas sin IVA (ya descuenta ${formatCurrency(t.devoluciones)} en devoluciones)`
                  : 'Total cobrado en mostrador sin contar el IVA'}
              </p>
            </div>

            {/* Paso 2: Costo de mercancía */}
            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-black uppercase tracking-wider text-slate-500">
                    2. Costo de esa mercancía
                  </p>
                  <p className="mt-1.5 text-2xl sm:text-3xl font-black tracking-tight text-slate-900">
                    − {formatCurrency(t.costo)}
                  </p>
                </div>
                <div className="rounded-2xl bg-slate-100 p-2.5 text-slate-600 border border-slate-200">
                  <Package className="h-5 w-5" />
                </div>
              </div>
              <p className="mt-3 text-xs font-semibold text-slate-500">
                Lo que pagaste al proveedor por las unidades que se vendieron
              </p>
            </div>

            {/* Paso 3: Ganancia en productos + Gastos */}
            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-black uppercase tracking-wider text-slate-500">
                    3. Ganancia en productos
                  </p>
                  <p
                    className={`mt-1.5 text-2xl sm:text-3xl font-black tracking-tight ${
                      t.utilidad >= 0 ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {formatCurrency(t.utilidad)}
                  </p>
                </div>
                <div className="rounded-2xl bg-emerald-50 p-2.5 text-emerald-600 border border-emerald-100">
                  <TrendingUp className="h-5 w-5" />
                </div>
              </div>
              <div className="mt-3 flex items-center justify-between text-xs">
                <span className="font-bold text-slate-600">
                  Margen: <strong>{t.margen === null ? '0%' : `${t.margen}%`}</strong>
                </span>
                <span className="font-semibold text-rose-600">
                  Gastos caja: −{formatCurrency(t.gastos)}
                </span>
              </div>
            </div>

            {/* Paso 4: Ganancia Libre Final */}
            <div
              className={`rounded-2xl border p-5 shadow-sm ${
                t.neta >= 0
                  ? 'border-emerald-300 bg-gradient-to-br from-emerald-50/90 via-white to-teal-50/50'
                  : 'border-rose-300 bg-gradient-to-br from-rose-50/90 via-white to-rose-50/30'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p
                    className={`text-xs font-black uppercase tracking-wider ${
                      t.neta >= 0 ? 'text-emerald-800' : 'text-rose-800'
                    }`}
                  >
                    4. Ganancia libre final
                  </p>
                  <p
                    className={`mt-1.5 text-2xl sm:text-3xl font-black tracking-tight ${
                      t.neta >= 0 ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {formatCurrency(t.neta)}
                  </p>
                </div>
                <div
                  className={`rounded-2xl p-2.5 border ${
                    t.neta >= 0
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-rose-600 text-white border-rose-600'
                  }`}
                >
                  {t.neta >= 0 ? (
                    <Coins className="h-5 w-5" />
                  ) : (
                    <TrendingDown className="h-5 w-5" />
                  )}
                </div>
              </div>
              <p className="mt-3 text-xs font-bold text-slate-600">
                Lo que te quedó libre después de pagar mercancía y gastos de caja
              </p>
            </div>
          </div>

          {t.lineasEstimadas > 0 && (
            <div className="rounded-2xl bg-amber-50 border border-amber-200 px-4 py-3 text-xs sm:text-sm font-semibold text-amber-900 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
              <span>
                Nota: {t.lineasEstimadas} venta(s) antiguas se calcularon con el costo actual del inventario (marcadas con *).
              </span>
            </div>
          )}

          {/* 4. Gráfica de ganancia día por día */}
          {datos.porDia.length > 1 && (
            <div className="rounded-3xl border border-slate-200/80 bg-white p-5 sm:p-6 shadow-sm">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-slate-100 mb-4">
                <div>
                  <h2 className="text-lg font-black text-slate-900 tracking-tight">
                    Ganancia libre día por día
                  </h2>
                  <p className="text-xs font-medium text-slate-500">
                    Pasa el cursor sobre cualquier barra para ver cuánto vendiste, cuánto costó y cuánto quedó ese día.
                  </p>
                </div>
                <div className="flex items-center gap-3 text-xs font-bold">
                  <span className="inline-flex items-center gap-1.5 text-emerald-700">
                    <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                    Día con ganancia
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-rose-700">
                    <span className="h-2.5 w-2.5 rounded-full bg-rose-500" />
                    Día en negativo
                  </span>
                </div>
              </div>
              <UtilidadChart data={datos.porDia} />
            </div>
          )}

          {/* 5. Tabla detallada de cuánto deja cada producto */}
          <div className="rounded-3xl border border-slate-200/80 bg-white shadow-sm overflow-hidden">
            <div className="p-5 sm:p-6 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-black text-slate-900 tracking-tight">
                  ¿Cuánto te deja ganar cada producto?
                </h2>
                <p className="text-xs font-medium text-slate-500 mt-0.5">
                  {datos.porProducto.length} producto(s) vendidos en este periodo • Identifica cuáles dejan mejor margen y cuáles revisar.
                </p>
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={busqueda}
                    onChange={(e) => setBusqueda(e.target.value)}
                    placeholder="Buscar medicamento..."
                    className="w-full sm:w-60 pl-10 pr-3 py-2 bg-slate-50 focus:bg-white border border-slate-200 rounded-xl text-xs sm:text-sm font-semibold outline-none focus:border-emerald-500"
                  />
                </div>
                <select
                  value={orden}
                  onChange={(e) => setOrden(e.target.value as Orden)}
                  className="px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm font-black text-slate-700 outline-none focus:border-emerald-500 cursor-pointer"
                  aria-label="Ordenar productos"
                >
                  <option value="ganancia">Los que más ganancia dejan</option>
                  <option value="ventas">Los que más dinero venden</option>
                  <option value="margen_bajo">Menor % de margen primero</option>
                  <option value="perdida">En pérdida o menor ganancia</option>
                </select>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50/90 text-xs font-black uppercase tracking-wider text-slate-500 border-b border-slate-200/80">
                  <tr>
                    <th className="px-5 py-3.5">Producto</th>
                    <th className="px-5 py-3.5 text-right">Cantidad (cajas eq.)</th>
                    <th className="px-5 py-3.5 text-right">Se vendió en</th>
                    <th className="px-5 py-3.5 text-right">Te costó</th>
                    <th className="px-5 py-3.5 text-right">Te dejó de ganancia</th>
                    <th className="px-5 py-3.5 text-right">% Margen</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {productos.slice(0, limite).map((p) => {
                    const margenNum = p.margen ?? 0
                    return (
                      <tr
                        key={p.id}
                        className={
                          p.utilidad < 0 ? 'bg-rose-50/50' : 'hover:bg-slate-50/70 transition-colors'
                        }
                      >
                        <td className="px-5 py-3.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-black text-slate-900">{p.nombre}</span>
                            {p.estimado && (
                              <span
                                className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-black text-amber-800"
                                title="Calculado con el costo actual del inventario"
                              >
                                Costo aprox. *
                              </span>
                            )}
                            {p.utilidad < 0 && (
                              <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-black text-rose-700">
                                Vendido bajo costo
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-5 py-3.5 text-right font-bold text-slate-600">
                          {p.cajas.toLocaleString('es-CO', { maximumFractionDigits: 2 })}
                        </td>
                        <td className="px-5 py-3.5 text-right font-bold text-slate-800">
                          {formatCurrency(p.ventas)}
                        </td>
                        <td className="px-5 py-3.5 text-right font-semibold text-slate-500">
                          {formatCurrency(p.costo)}
                        </td>
                        <td
                          className={`px-5 py-3.5 text-right font-black ${
                            p.utilidad >= 0 ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {p.utilidad >= 0 ? '+' : ''}
                          {formatCurrency(p.utilidad)}
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          {p.margen === null ? (
                            <span className="text-slate-400">—</span>
                          ) : (
                            <span
                              className={`inline-flex items-center rounded-lg px-2.5 py-0.5 text-xs font-black border ${
                                margenNum < 0
                                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                                  : margenNum < 15
                                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                                    : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              }`}
                            >
                              {p.margen}%
                            </span>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                  {productos.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-5 py-12 text-center">
                        <div className="inline-flex rounded-2xl bg-slate-100 p-3 text-slate-400 mb-2">
                          <Wallet className="h-6 w-6" />
                        </div>
                        <p className="text-sm font-black text-slate-700">
                          No se encontraron ventas para mostrar en este periodo
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Prueba cambiando el filtro de fechas arriba (por ejemplo &quot;Este mes&quot; o &quot;Últimos 7 días&quot;).
                        </p>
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
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-black text-slate-700 cursor-pointer"
                >
                  Mostrar más productos ({productos.length - limite} restantes)
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}

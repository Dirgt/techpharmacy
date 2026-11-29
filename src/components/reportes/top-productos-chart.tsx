'use client'

import { useState } from 'react'
import { Award } from 'lucide-react'
import { formatCurrency } from '@/lib/utils'

export interface TopProductoItem {
  name: string
  ventas: number
  unidades?: number
  ingresos?: number
}

export function TopProductosChart({ data }: { data: TopProductoItem[] }) {
  const [criterio, setCriterio] = useState<'ingresos' | 'cantidad'>('ingresos')

  const tieneIngresos = data.some((d) => (d.ingresos ?? 0) > 0)
  const modoActivo = criterio === 'ingresos' && !tieneIngresos ? 'cantidad' : criterio

  const ordenada = [...data]
    .sort((a, b) =>
      modoActivo === 'ingresos'
        ? (b.ingresos ?? 0) - (a.ingresos ?? 0)
        : (b.ventas ?? 0) - (a.ventas ?? 0)
    )
    .slice(0, 8)

  const maximo = Math.max(
    1,
    ...ordenada.map((item) => (modoActivo === 'ingresos' ? item.ingresos ?? 0 : item.ventas ?? 0))
  )

  return (
    <div className="space-y-4">
      {tieneIngresos && (
        <div className="flex items-center justify-end">
          <div className="inline-flex rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setCriterio('ingresos')}
              className={`rounded-lg px-3 py-1 text-xs font-black transition-all cursor-pointer ${
                modoActivo === 'ingresos'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              Por dinero ($)
            </button>
            <button
              type="button"
              onClick={() => setCriterio('cantidad')}
              className={`rounded-lg px-3 py-1 text-xs font-black transition-all cursor-pointer ${
                modoActivo === 'cantidad'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              Por cantidad
            </button>
          </div>
        </div>
      )}

      <div className="space-y-3">
        {ordenada.map((prod, idx) => {
          const metrica = modoActivo === 'ingresos' ? prod.ingresos ?? 0 : prod.ventas ?? 0
          const pct = Math.max(8, Math.round((metrica / maximo) * 100))

          return (
            <div key={`${prod.name}-${idx}`} className="space-y-1.5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-xs font-black ${
                      idx === 0
                        ? 'bg-amber-100 text-amber-800 border border-amber-200'
                        : idx === 1
                          ? 'bg-slate-200 text-slate-700'
                          : idx === 2
                            ? 'bg-orange-100 text-orange-800'
                            : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    #{idx + 1}
                  </span>
                  <span className="text-xs sm:text-sm font-black text-slate-800 truncate">
                    {prod.name}
                  </span>
                </div>

                <div className="text-right shrink-0">
                  {modoActivo === 'ingresos' ? (
                    <>
                      <span className="text-xs sm:text-sm font-black text-slate-900 block">
                        {formatCurrency(prod.ingresos ?? 0)}
                      </span>
                      <span className="text-[11px] font-bold text-slate-500">
                        {prod.unidades && prod.unidades > 0
                          ? `${prod.unidades.toLocaleString('es-CO')} uds (${prod.ventas} cajas)`
                          : `${prod.ventas} cajas eq.`}
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="text-xs sm:text-sm font-black text-slate-900 block">
                        {prod.ventas} cajas eq.
                      </span>
                      <span className="text-[11px] font-bold text-slate-500">
                        {prod.ingresos ? formatCurrency(prod.ingresos) : ''}
                        {prod.unidades ? ` • ${prod.unidades} uds` : ''}
                      </span>
                    </>
                  )}
                </div>
              </div>

              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${
                    idx === 0
                      ? 'bg-gradient-to-r from-emerald-500 to-teal-400'
                      : idx < 3
                        ? 'bg-emerald-500/85'
                        : 'bg-teal-500/70'
                  }`}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          )
        })}

        {ordenada.length === 0 && (
          <div className="py-12 flex flex-col items-center justify-center text-center">
            <div className="rounded-2xl bg-slate-100 p-3 text-slate-400 mb-2">
              <Award className="h-6 w-6" />
            </div>
            <p className="text-sm font-black text-slate-700">Aún sin ventas en los últimos 30 días</p>
            <p className="text-xs text-slate-500 mt-0.5">
              Aquí verás cuáles son los productos que más piden tus clientes.
            </p>
          </div>
        )}
      </div>
    </div>
  )
}

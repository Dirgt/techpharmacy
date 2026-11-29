'use client'

import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { formatCurrency } from '@/lib/utils'
import type { UtilidadDia } from '@/lib/reportes/utilidad'

const MESES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic']

const fechaCorta = (iso: string) => {
  const [, m, d] = String(iso).split('-').map(Number)
  return m && d ? `${d} ${MESES[m - 1] ?? ''}` : iso
}

const compacto = (valor: number) => {
  const n = Math.abs(Number(valor) || 0)
  const signo = valor < 0 ? '-' : ''
  if (n >= 1_000_000) return `${signo}$${(n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 1)}M`
  if (n >= 1_000) return `${signo}$${Math.round(n / 1_000)}k`
  return `${signo}$${Math.round(n)}`
}

/** Ganancia neta por día: verde cuando deja utilidad, rojo si hubo pérdida. */
export function UtilidadChart({ data, height = 270 }: { data: UtilidadDia[]; height?: number }) {
  const enriched = data.map((d) => ({
    ...d,
    netaDia: d.utilidad - d.gastos,
  }))

  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={enriched} margin={{ top: 10, right: 8, left: -8, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
          <ReferenceLine y={0} stroke="#94a3b8" strokeDasharray="3 3" />
          <XAxis
            dataKey="fecha"
            tickLine={false}
            axisLine={false}
            tick={{ fill: '#64748b', fontSize: 11, fontWeight: 700 }}
            tickFormatter={fechaCorta}
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            tick={{ fill: '#64748b', fontSize: 11, fontWeight: 700 }}
            tickFormatter={compacto}
          />
          <Tooltip
            cursor={{ fill: '#f1f5f9' }}
            content={({ active, payload, label }) => {
              if (!active || !payload?.length) return null
              const row = payload[0]?.payload as UtilidadDia & { netaDia: number }
              return (
                <div className="rounded-2xl border border-slate-800 bg-slate-900 px-3.5 py-2.5 text-xs text-white shadow-xl space-y-1">
                  <p className="font-black text-slate-300 border-b border-slate-800 pb-1">
                    {fechaCorta(String(label))}
                  </p>
                  <div className="flex justify-between gap-4">
                    <span className="text-slate-400">Vendido (sin IVA):</span>
                    <span className="font-bold">{formatCurrency(row.ventas)}</span>
                  </div>
                  <div className="flex justify-between gap-4">
                    <span className="text-slate-400">Costo productos:</span>
                    <span className="font-bold">− {formatCurrency(row.costo)}</span>
                  </div>
                  {row.gastos > 0 && (
                    <div className="flex justify-between gap-4">
                      <span className="text-slate-400">Gastos de caja:</span>
                      <span className="font-bold text-rose-300">− {formatCurrency(row.gastos)}</span>
                    </div>
                  )}
                  <div className="flex justify-between gap-4 pt-1 border-t border-slate-800">
                    <span className="font-black text-emerald-300">Ganancia libre:</span>
                    <span
                      className={`font-black ${
                        row.netaDia >= 0 ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {formatCurrency(row.netaDia)}
                    </span>
                  </div>
                </div>
              )
            }}
          />
          <Bar dataKey="netaDia" radius={[6, 6, 0, 0]} maxBarSize={32}>
            {enriched.map((d) => (
              <Cell key={d.fecha} fill={d.netaDia >= 0 ? '#10b981' : '#f43f5e'} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

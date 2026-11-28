'use client'

import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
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

/** Ganancia por día: verde si hubo ganancia, rojo si hubo pérdida. */
export function UtilidadChart({ data, height = 260 }: { data: UtilidadDia[]; height?: number }) {
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 10, right: 8, left: -8, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
          <XAxis
            dataKey="fecha"
            tickLine={false}
            axisLine={false}
            tick={{ fill: '#64748b', fontSize: 12, fontWeight: 600 }}
            tickFormatter={fechaCorta}
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            tick={{ fill: '#64748b', fontSize: 12, fontWeight: 600 }}
            tickFormatter={compacto}
          />
          <Tooltip
            cursor={{ fill: '#f1f5f9' }}
            contentStyle={{ borderRadius: '14px', border: '1px solid #e2e8f0', padding: '10px 14px' }}
            labelFormatter={(label) => fechaCorta(String(label))}
            formatter={(value) => [formatCurrency(Number(value ?? 0)), 'Ganancia']}
          />
          <Bar dataKey="utilidad" radius={[6, 6, 0, 0]} maxBarSize={32}>
            {data.map((d) => (
              <Cell key={d.fecha} fill={d.utilidad >= 0 ? '#10b981' : '#f43f5e'} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

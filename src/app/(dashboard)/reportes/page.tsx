import { redirect } from 'next/navigation'
import { requireAdmin } from '@/lib/auth/session'
import {
  getReporteFinancieroDiario,
  getIngresosGastosMensuales,
  getTopProductos,
  getPedidoSugerido,
  getLogsAuditoria,
  getHistorialCajas,
} from '@/app/actions/reportes'
import ReportesClient from './reportes-client'

export const dynamic = 'force-dynamic'

export default async function ReportesPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string | string[] }>
}) {
  const [auth, { tab }, reporteRes, chartRes, topRes, pedidoRes, logsRes, cajasRes] =
    await Promise.all([
      requireAdmin(),
      searchParams,
      getReporteFinancieroDiario(),
      getIngresosGastosMensuales(),
      getTopProductos(),
      getPedidoSugerido(),
      getLogsAuditoria(),
      getHistorialCajas(),
    ])
  if (!auth.ok) redirect('/dashboard')
  const tabInicial = tab === 'ganancias' ? 'ganancias' : 'resumen'

  const reporte =
    reporteRes.success && reporteRes.data
      ? reporteRes.data
      : { facturas: [], compras: [], gastos: [], devoluciones: [] }
  const chartData = chartRes.success && chartRes.data ? chartRes.data : []
  const topData = topRes.success && topRes.data ? topRes.data : []
  const pedidoSugerido = pedidoRes.success ? pedidoRes.data : []
  const logsAuditoria = logsRes.success ? logsRes.data : []
  const historialCajas = cajasRes.success ? cajasRes.data : []

  return (
    <div className="h-full flex flex-col p-6 lg:p-8">
      <div className="flex flex-col md:flex-row justify-between md:items-end gap-4 mb-8">
        <div>
          <h1 className="text-3xl font-black text-slate-900 tracking-tight">
            Reportes, Analíticas y Auditoría
          </h1>
          <p className="text-slate-500 font-bold mt-1">
            Resumen financiero, ganancias, arqueos de caja, pedido sugerido y bitácora de actividad
          </p>
        </div>
      </div>

      <ReportesClient
        tabInicial={tabInicial}
        reporte={reporte}
        chartData={chartData}
        topData={topData}
        pedidoSugerido={pedidoSugerido}
        logsAuditoria={logsAuditoria}
        historialCajas={historialCajas}
      />
    </div>
  )
}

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
  const tabInicial =
    tab === 'ganancias'
      ? 'ganancias'
      : tab === 'cajas'
        ? 'cajas'
        : tab === 'pedido'
          ? 'pedido'
          : tab === 'auditoria'
            ? 'auditoria'
            : 'resumen'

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
    <ReportesClient
      tabInicial={tabInicial}
      drogueriaNombre={auth.profile.drogueria?.nombre || 'Mi Droguería'}
      reporte={reporte}
      chartData={chartData}
      topData={topData}
      pedidoSugerido={pedidoSugerido}
      logsAuditoria={logsAuditoria}
      historialCajas={historialCajas}
    />
  )
}

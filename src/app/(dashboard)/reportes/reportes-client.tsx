'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Award,
  Banknote,
  BarChart3,
  Calendar,
  CheckCircle2,
  Clock,
  Coins,
  CreditCard,
  Download,
  History,
  LineChart,
  Package,
  Printer,
  ReceiptText,
  Search,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Smartphone,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react'
import { toast } from '@/lib/toast'
import { IngresosGastosChart } from '@/components/reportes/ingresos-gastos-chart'
import { TopProductosChart, type TopProductoItem } from '@/components/reportes/top-productos-chart'
import { GananciasTab } from '@/components/reportes/ganancias-tab'
import { formatCurrency } from '@/lib/utils'
import { descargarCsv } from '@/lib/csv'
import { getBogotaMonthString } from '@/lib/date/bogota'
import {
  type AuditLogItem,
  getVentasMesContable,
  type HistorialCajaItem,
  type PedidoSugeridoItem,
} from '@/app/actions/reportes'

interface ReporteFactura {
  total: number | null
  metodo_pago: string | null
  estado_pago: string | null
  tipo_venta?: string | null
  monto_abonado?: number | null
  pago_efectivo?: number | null
  pago_tarjeta?: number | null
  pago_transferencia?: number | null
}

interface ReporteCompra {
  total: number | null
  metodo_pago: string | null
  estado_pago: string | null
}

interface ReporteGasto {
  monto: number | null
  tipo: string | null
}

interface ReporteDevolucion {
  total: number | null
  reembolso: number | null
  metodo_reembolso: string | null
}

type TabReportes = 'resumen' | 'ganancias' | 'cajas' | 'pedido' | 'auditoria'
type FiltroArqueo = 'todos' | 'cuadradas' | 'faltante' | 'sobrante' | 'abiertas'
type FiltroPedido = 'todos' | 'urgentes' | 'alta_rotacion'

function formatearAccionHumana(accionRaw: string): {
  etiqueta: string
  tono: 'emerald' | 'rose' | 'amber' | 'sky' | 'slate'
} {
  const upper = (accionRaw || '').toUpperCase()
  if (upper.includes('ANUL') || upper.includes('BAJA') || upper.includes('ELIMIN')) {
    return { etiqueta: accionRaw.replace(/_/g, ' '), tono: 'rose' }
  }
  if (upper.includes('DEVOL')) {
    return { etiqueta: accionRaw.replace(/_/g, ' '), tono: 'amber' }
  }
  if (upper.includes('VENTA') || upper.includes('FACTURA') || upper.includes('ABONO')) {
    return { etiqueta: accionRaw.replace(/_/g, ' '), tono: 'emerald' }
  }
  if (upper.includes('CAJA') || upper.includes('COMPRA')) {
    return { etiqueta: accionRaw.replace(/_/g, ' '), tono: 'sky' }
  }
  return { etiqueta: accionRaw.replace(/_/g, ' '), tono: 'slate' }
}

export default function ReportesClient({
  tabInicial = 'resumen',
  drogueriaNombre = 'Mi Droguería',
  reporte,
  chartData,
  topData,
  pedidoSugerido = [],
  logsAuditoria = [],
  historialCajas = [],
}: {
  tabInicial?: TabReportes
  drogueriaNombre?: string
  reporte: {
    facturas: ReporteFactura[]
    compras: ReporteCompra[]
    gastos: ReporteGasto[]
    devoluciones?: ReporteDevolucion[]
  }
  chartData: { fecha: string; ingresos: number; gastos: number }[]
  topData: TopProductoItem[]
  pedidoSugerido?: PedidoSugeridoItem[]
  logsAuditoria?: AuditLogItem[]
  historialCajas?: HistorialCajaItem[]
}) {
  const { facturas, compras, gastos } = reporte
  const devoluciones = useMemo(() => reporte.devoluciones ?? [], [reporte.devoluciones])

  const [activeTab, setActiveTab] = useState<TabReportes>(tabInicial)
  const [exportingMes, setExportingMes] = useState(false)
  const [mesContable, setMesContable] = useState(() => getBogotaMonthString())

  // Controles de gráficas (7d / 14d y Área / Barras)
  const [diasGrafica, setDiasGrafica] = useState<7 | 14>(7)
  const [modoGrafica, setModoGrafica] = useState<'area' | 'bar'>('bar')

  // Filtros de Arqueos de Caja
  const [filtroArqueo, setFiltroArqueo] = useState<FiltroArqueo>('todos')
  const [busquedaCajero, setBusquedaCajero] = useState('')

  // Filtros de Pedido Sugerido
  const [filtroPedido, setFiltroPedido] = useState<FiltroPedido>('todos')
  const [busquedaPedido, setBusquedaPedido] = useState('')

  // Buscador de Auditoría
  const [searchLog, setSearchLog] = useState('')

  // --- CÁLCULO CLARO Y EXACTO DE LAS CUENTAS DE HOY ---
  const finanzas = useMemo(() => {
    let ventasEfectivo = 0
    let ventasTarjeta = 0
    let ventasTransferencia = 0
    let ventasCreditoPendiente = 0
    let facturasValidasCount = 0

    let comprasEfectivo = 0
    let comprasOtros = 0
    let comprasCreditoHoy = 0

    let gastosOperativos = 0
    let gastosNomina = 0

    facturas.forEach((f) => {
      if (f.estado_pago === 'anulada') return
      facturasValidasCount += 1
      const total = Number(f.total) || 0

      // Si fue venta a crédito pendiente, solo cuenta como efectivo lo que haya dejado abonado hoy
      if (f.tipo_venta === 'credito' || f.estado_pago === 'pendiente') {
        const abonado = Math.min(total, Math.max(0, Number(f.monto_abonado) || 0))
        const saldoPendiente = Math.max(0, total - abonado)
        ventasCreditoPendiente += saldoPendiente
        if (abonado > 0) {
          if (f.metodo_pago === 'tarjeta') ventasTarjeta += abonado
          else if (f.metodo_pago === 'transferencia') ventasTransferencia += abonado
          else ventasEfectivo += abonado
        }
        return
      }

      if (f.metodo_pago === 'mixto') {
        ventasEfectivo += Number(f.pago_efectivo) || 0
        ventasTarjeta += Number(f.pago_tarjeta) || 0
        ventasTransferencia += Number(f.pago_transferencia) || 0
      } else if (f.metodo_pago === 'efectivo') {
        ventasEfectivo += total
      } else if (f.metodo_pago === 'tarjeta') {
        ventasTarjeta += total
      } else if (f.metodo_pago === 'transferencia') {
        ventasTransferencia += total
      }
    })

    compras.forEach((c) => {
      const t = Number(c.total) || 0
      if (c.estado_pago === 'pagado') {
        if (c.metodo_pago === 'efectivo') comprasEfectivo += t
        else comprasOtros += t
      } else {
        comprasCreditoHoy += t
      }
    })

    gastos.forEach((g) => {
      const m = Number(g.monto) || 0
      if (g.tipo === 'nomina') gastosNomina += m
      else gastosOperativos += m
    })

    let devolucionesTotal = 0
    let devolucionesEfectivo = 0
    devoluciones.forEach((d) => {
      devolucionesTotal += Number(d.total) || 0
      if (d.metodo_reembolso === 'efectivo') devolucionesEfectivo += Number(d.reembolso) || 0
    })

    const recaudadoDigital = ventasTarjeta + ventasTransferencia
    const totalFacturadoNeto =
      ventasEfectivo + recaudadoDigital + ventasCreditoPendiente - devolucionesTotal
    const totalRecaudadoHoy = ventasEfectivo + recaudadoDigital - devolucionesTotal
    const totalSalidasPagadas = comprasEfectivo + comprasOtros + gastosOperativos + gastosNomina
    const balanceFlujoHoy = totalRecaudadoHoy - totalSalidasPagadas
    const efectivoNetoCajon =
      ventasEfectivo - devolucionesEfectivo - comprasEfectivo - gastosOperativos - gastosNomina

    return {
      facturasValidasCount,
      ventasEfectivo,
      ventasTarjeta,
      ventasTransferencia,
      recaudadoDigital,
      ventasCreditoPendiente,
      devolucionesTotal,
      devolucionesEfectivo,
      totalFacturadoNeto,
      totalRecaudadoHoy,
      comprasEfectivo,
      comprasOtros,
      comprasCreditoHoy,
      gastosOperativos,
      gastosNomina,
      totalSalidasPagadas,
      balanceFlujoHoy,
      efectivoNetoCajon,
    }
  }, [facturas, compras, gastos, devoluciones])

  // --- SERIE GRÁFICA (7 o 14 DÍAS) ---
  const serieActiva = useMemo(() => {
    if (diasGrafica === 7) return chartData.slice(-7)
    return chartData
  }, [chartData, diasGrafica])

  const totalesSerie = useMemo(() => {
    const vendido = serieActiva.reduce((acc, d) => acc + Number(d.ingresos || 0), 0)
    const gastado = serieActiva.reduce((acc, d) => acc + Number(d.gastos || 0), 0)
    return { vendido, gastado, neto: vendido - gastado }
  }, [serieActiva])

  // --- RESUMEN DE ARQUEOS DE CAJA ---
  const resumenCajas = useMemo(() => {
    let cerradas = 0
    let cuadradas = 0
    let conFaltante = 0
    let conSobrante = 0
    let abiertas = 0
    let sumaSobrantes = 0
    let sumaFaltantes = 0

    for (const c of historialCajas) {
      const cerrada = c.estado === 'cerrado' || c.estado === 'cerrada'
      if (!cerrada) {
        abiertas += 1
        continue
      }
      cerradas += 1
      const diff = Number(c.diferencia ?? 0)
      if (Math.abs(diff) < 1) {
        cuadradas += 1
      } else if (diff > 0) {
        conSobrante += 1
        sumaSobrantes += diff
      } else {
        conFaltante += 1
        sumaFaltantes += Math.abs(diff)
      }
    }

    const exactitudPct = cerradas > 0 ? Math.round((cuadradas / cerradas) * 100) : 100

    return {
      cerradas,
      cuadradas,
      conFaltante,
      conSobrante,
      abiertas,
      sumaSobrantes,
      sumaFaltantes,
      exactitudPct,
    }
  }, [historialCajas])

  const cajasFiltradas = useMemo(() => {
    const q = busquedaCajero.trim().toLowerCase()
    return historialCajas.filter((c) => {
      const cerrada = c.estado === 'cerrado' || c.estado === 'cerrada'
      const diff = Number(c.diferencia ?? 0)

      if (filtroArqueo === 'abiertas' && cerrada) return false
      if (filtroArqueo === 'cuadradas' && (!cerrada || Math.abs(diff) >= 1)) return false
      if (filtroArqueo === 'faltante' && (!cerrada || diff >= -0.99)) return false
      if (filtroArqueo === 'sobrante' && (!cerrada || diff <= 0.99)) return false

      if (!q) return true
      return (
        c.abierto_por_nombre.toLowerCase().includes(q) ||
        (c.cerrado_por_nombre || '').toLowerCase().includes(q)
      )
    })
  }, [historialCajas, filtroArqueo, busquedaCajero])

  // --- PEDIDO SUGERIDO ---
  const resumenPedido = useMemo(() => {
    let urgentes = 0
    let totalCajasPedir = 0
    for (const p of pedidoSugerido) {
      if (p.stock_actual_cajas <= p.stock_minimo) urgentes += 1
      totalCajasPedir += Number(p.sugerido_cajas || 0)
    }
    return { urgentes, totalCajasPedir }
  }, [pedidoSugerido])

  const pedidosFiltrados = useMemo(() => {
    const q = busquedaPedido.trim().toLowerCase()
    return pedidoSugerido.filter((p) => {
      if (filtroPedido === 'urgentes' && p.stock_actual_cajas > p.stock_minimo) return false
      if (filtroPedido === 'alta_rotacion' && p.ventas_30d_cajas < 5) return false
      if (!q) return true
      return (
        p.nombre.toLowerCase().includes(q) ||
        p.codigo.toLowerCase().includes(q) ||
        p.laboratorio.toLowerCase().includes(q) ||
        (p.principio_activo || '').toLowerCase().includes(q)
      )
    })
  }, [pedidoSugerido, filtroPedido, busquedaPedido])

  // --- LOGS DE AUDITORÍA ---
  const filteredLogs = useMemo(() => {
    const q = searchLog.trim().toLowerCase()
    if (!q) return logsAuditoria
    return logsAuditoria.filter(
      (l) =>
        l.accion.toLowerCase().includes(q) ||
        l.detalles.toLowerCase().includes(q) ||
        l.usuario_nombre.toLowerCase().includes(q) ||
        (l.tipo_entidad || '').toLowerCase().includes(q)
    )
  }, [logsAuditoria, searchLog])

  // --- EXPORTADORES EXCEL (CSV UTF-8) ---
  const handleExportMesContable = async () => {
    setExportingMes(true)
    try {
      const res = await getVentasMesContable(mesContable)
      if (!res.success || !res.data) {
        toast.error(res.error || 'No se pudo exportar el mes')
        return
      }
      if (res.data.length === 0) {
        toast.error(`No hay ventas registradas en ${mesContable}`)
        return
      }

      const filas: Array<readonly unknown[]> = [
        [
          'Recibo #',
          'Fecha y Hora',
          'Cliente',
          'Documento',
          'Modalidad',
          'Medio de Pago',
          'Efectivo',
          'Tarjeta',
          'Transferencia / Nequi',
          'Estado',
          'Subtotal',
          'Descuento',
          'IVA',
          'Total Factura',
          'Devuelto',
          'Abonado',
        ],
        ...res.data.map((f) => [
          f.numero,
          f.created_at ? new Date(f.created_at).toLocaleString('es-CO') : '',
          f.cliente_nombre || 'Consumidor Final',
          f.cliente_documento || '',
          f.tipo_venta || 'contado',
          f.metodo_pago || '',
          f.pago_efectivo || 0,
          f.pago_tarjeta || 0,
          f.pago_transferencia || 0,
          f.estado_pago || '',
          f.subtotal_bruto || 0,
          f.descuento_monto || 0,
          f.iva_total || 0,
          f.total || 0,
          f.total_devuelto || 0,
          f.monto_abonado || 0,
        ]),
      ]

      descargarCsv(`ventas_contables_${mesContable}.csv`, filas)
      toast.success(`Se descargaron ${res.data.length} ventas de ${mesContable} para Excel`)
    } finally {
      setExportingMes(false)
    }
  }

  const handleExportArqueos = () => {
    if (historialCajas.length === 0) {
      toast.error('No hay cierres de caja para exportar')
      return
    }
    const filas: Array<readonly unknown[]> = [
      [
        'Estado',
        'Fecha Apertura',
        'Fecha Cierre',
        'Abrió Turno',
        'Cerró Turno',
        'Base Inicial',
        'Efectivo Esperado',
        'Efectivo Contado',
        'Diferencia',
      ],
      ...historialCajas.map((c) => [
        c.estado || '',
        c.fecha_apertura ? new Date(c.fecha_apertura).toLocaleString('es-CO') : '',
        c.fecha_cierre ? new Date(c.fecha_cierre).toLocaleString('es-CO') : 'En curso',
        c.abierto_por_nombre,
        c.cerrado_por_nombre || '',
        c.monto_apertura,
        c.monto_esperado ?? '',
        c.monto_cierre ?? '',
        c.diferencia ?? '',
      ]),
    ]
    descargarCsv(`cierres_caja_${new Date().toISOString().slice(0, 10)}.csv`, filas)
    toast.success('Cierres de caja descargados para Excel')
  }

  const handleExportPedido = () => {
    if (pedidosFiltrados.length === 0) {
      toast.error('No hay productos sugeridos para exportar')
      return
    }
    const filas: Array<readonly unknown[]> = [
      [
        'Código',
        'Producto',
        'Principio Activo',
        'Laboratorio',
        'Cajas que tienes',
        'Mínimo alerta',
        'Vendidas últimos 30d',
        'Cajas sugeridas a pedir',
      ],
      ...pedidosFiltrados.map((p) => [
        p.codigo,
        p.nombre,
        p.principio_activo || '',
        p.laboratorio,
        p.stock_actual_cajas,
        p.stock_minimo,
        p.ventas_30d_cajas,
        p.sugerido_cajas,
      ]),
    ]
    descargarCsv(`lista_pedido_${new Date().toISOString().slice(0, 10)}.csv`, filas)
    toast.success('Lista de pedido descargada para enviar al proveedor')
  }

  const handleExportAuditoria = () => {
    if (filteredLogs.length === 0) {
      toast.error('No hay eventos para exportar')
      return
    }
    const filas: Array<readonly unknown[]> = [
      ['Fecha y Hora', 'Persona', 'Acción', 'Detalle'],
      ...filteredLogs.map((l) => [
        l.created_at ? new Date(l.created_at).toLocaleString('es-CO') : '',
        l.usuario_nombre,
        l.accion,
        l.detalles,
      ]),
    ]
    descargarCsv(`historial_acciones_${new Date().toISOString().slice(0, 10)}.csv`, filas)
    toast.success('Historial de acciones descargado para Excel')
  }

  const tabsConfig: Array<{
    id: TabReportes
    label: string
    sub: string
    icon: typeof BarChart3
    badge?: number
  }> = [
    {
      id: 'resumen',
      label: 'Balance de Hoy',
      sub: 'Entradas, salidas y plata en caja',
      icon: BarChart3,
    },
    {
      id: 'ganancias',
      label: 'Cuánto Gané',
      sub: 'Utilidad libre por fecha y producto',
      icon: Coins,
    },
    {
      id: 'cajas',
      label: 'Cierres de Caja',
      sub: 'Arqueos, sobrantes y faltantes',
      icon: Wallet,
      badge: historialCajas.length,
    },
    {
      id: 'pedido',
      label: 'Qué Pedir',
      sub: 'Lista sugerida por ventas',
      icon: ShoppingBag,
      badge: pedidoSugerido.length,
    },
    {
      id: 'auditoria',
      label: 'Historial',
      sub: 'Registro de seguridad',
      icon: History,
      badge: logsAuditoria.length,
    },
  ]

  const baseEntradas = Math.max(
    1,
    finanzas.ventasEfectivo +
      finanzas.ventasTransferencia +
      finanzas.ventasTarjeta +
      finanzas.ventasCreditoPendiente
  )
  const baseSalidas = Math.max(1, finanzas.totalSalidasPagadas)

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      {/* 1. HERO EJECUTIVO DE REPORTES Y CUENTAS CLARAS */}
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-slate-900 via-emerald-950 to-teal-950 p-6 sm:p-7 text-white shadow-xl shadow-slate-900/10 border border-emerald-500/20 print:hidden">
        <div className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full bg-emerald-500/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 left-1/3 h-64 w-64 rounded-full bg-teal-400/15 blur-3xl" />

        <div className="relative z-10 flex flex-col xl:flex-row xl:items-center justify-between gap-5">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 border border-emerald-400/30 px-3 py-1 text-xs font-bold text-emerald-200">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                Cuentas Claras • {drogueriaNombre}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 border border-white/15 px-3 py-1 text-xs font-semibold text-slate-200">
                <ReceiptText className="h-3.5 w-3.5 text-teal-300" />
                Hoy: {finanzas.facturasValidasCount} venta(s) registrada(s)
              </span>
            </div>

            <div>
              <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white">
                Reportes, Ganancias y Arqueos de Caja
              </h1>
              <p className="mt-0.5 text-sm text-emerald-100/80">
                Revisa de forma sencilla cuánto vendiste, cuánto te quedó libre, cómo cerraron los turnos y qué mercancía pedir.
              </p>
            </div>
          </div>

          {/* Barra de descarga contable mensual e impresión */}
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <div
              className="relative inline-flex items-center rounded-xl border border-white/20 bg-white/10 px-3 py-2 backdrop-blur-sm"
              title="Mes para descargar ventas contables"
            >
              <Calendar className="h-4 w-4 text-teal-300 mr-2 shrink-0" />
              <input
                type="month"
                value={mesContable}
                onChange={(e) => e.target.value && setMesContable(e.target.value)}
                aria-label="Seleccionar mes contable"
                className="bg-transparent text-xs sm:text-sm font-black text-white outline-none cursor-pointer [&::-webkit-calendar-picker-indicator]:invert"
              />
            </div>

            <button
              type="button"
              onClick={handleExportMesContable}
              disabled={exportingMes}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-400 to-teal-400 px-4 sm:px-5 py-2.5 text-xs sm:text-sm font-black text-slate-950 shadow-lg shadow-emerald-500/30 transition-all hover:from-emerald-300 hover:to-teal-300 hover:scale-[1.02] disabled:opacity-50 cursor-pointer"
            >
              <Download className="h-4 w-4" />
              {exportingMes ? 'Descargando...' : 'Ventas del Mes (Excel)'}
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-2.5 text-xs sm:text-sm font-bold text-white backdrop-blur-sm transition-all hover:bg-white/20 cursor-pointer"
            >
              <Printer className="h-4 w-4 text-emerald-300" />
              Imprimir
            </button>
          </div>
        </div>
      </section>

      {/* 2. NAVEGACIÓN DE SECCIONES CLARAS Y RESPONSIVAS */}
      <nav
        aria-label="Secciones de reportes"
        className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-2.5 print:hidden"
      >
        {tabsConfig.map((tab) => {
          const activa = activeTab === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`group text-left rounded-2xl border p-3.5 transition-all cursor-pointer flex items-start gap-3 ${
                activa
                  ? 'border-emerald-500 bg-white ring-4 ring-emerald-500/10 shadow-sm'
                  : 'border-slate-200/80 bg-white/80 hover:bg-white hover:border-slate-300'
              }`}
            >
              <div
                className={`rounded-xl p-2 shrink-0 transition-colors ${
                  activa
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-100 text-slate-500 group-hover:text-slate-800'
                }`}
              >
                <tab.icon className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-1.5">
                  <span
                    className={`text-xs sm:text-sm font-black truncate ${
                      activa ? 'text-slate-900' : 'text-slate-700'
                    }`}
                  >
                    {tab.label}
                  </span>
                  {tab.badge !== undefined && (
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-black shrink-0 ${
                        activa
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {tab.badge}
                    </span>
                  )}
                </div>
                <p className="text-[11px] font-medium text-slate-500 truncate mt-0.5 hidden sm:block">
                  {tab.sub}
                </p>
              </div>
            </button>
          )
        })}
      </nav>

      {/* ========================================================================
          PESTAÑA 1: BALANCE DE HOY (CUENTAS CLARAS + GRÁFICAS)
         ======================================================================== */}
      {activeTab === 'resumen' && (
        <div className="space-y-6">
          {/* 4 KPI Cards fáciles de entender */}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {/* KPI 1: Ventas Netas de Hoy */}
            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm transition-all hover:border-emerald-300 hover:shadow-md">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-black uppercase tracking-wider text-slate-500">
                    Lo que vendiste hoy
                  </p>
                  <p className="mt-1.5 text-2xl sm:text-3xl font-black tracking-tight text-slate-900">
                    {formatCurrency(finanzas.totalFacturadoNeto)}
                  </p>
                </div>
                <div className="rounded-2xl bg-emerald-50 p-3 text-emerald-600 border border-emerald-100">
                  <TrendingUp className="h-5 w-5" />
                </div>
              </div>
              <p className="mt-3 text-xs font-semibold text-slate-600">
                En <strong>{finanzas.facturasValidasCount}</strong> venta(s) válidas hoy
                {finanzas.devolucionesTotal > 0 && (
                  <span className="text-amber-700 font-bold">
                    {' '}
                    (ya resta {formatCurrency(finanzas.devolucionesTotal)} devueltos)
                  </span>
                )}
              </p>
              <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-500">Ya cobrado hoy:</span>
                <span className="font-black text-emerald-700">
                  {formatCurrency(finanzas.totalRecaudadoHoy)}
                </span>
              </div>
            </div>

            {/* KPI 2: Efectivo Neto del Día (Cajón) */}
            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm transition-all hover:border-teal-300 hover:shadow-md">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-black uppercase tracking-wider text-slate-500">
                    Efectivo generado hoy
                  </p>
                  <p
                    className={`mt-1.5 text-2xl sm:text-3xl font-black tracking-tight ${
                      finanzas.efectivoNetoCajon >= 0 ? 'text-slate-900' : 'text-rose-700'
                    }`}
                  >
                    {formatCurrency(finanzas.efectivoNetoCajon)}
                  </p>
                </div>
                <div className="rounded-2xl bg-teal-50 p-3 text-teal-600 border border-teal-100">
                  <Banknote className="h-5 w-5" />
                </div>
              </div>
              <p className="mt-3 text-xs font-semibold text-slate-600">
                Billetes y monedas de ventas menos gastos y compras sacadas de la caja
              </p>
              <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-500">Entró en efectivo:</span>
                <span className="font-black text-slate-800">
                  {formatCurrency(finanzas.ventasEfectivo)}
                </span>
              </div>
            </div>

            {/* KPI 3: Plata en Nequi / Transferencias / Datáfono */}
            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm transition-all hover:border-violet-300 hover:shadow-md">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-black uppercase tracking-wider text-slate-500">
                    Nequi y Datáfono hoy
                  </p>
                  <p className="mt-1.5 text-2xl sm:text-3xl font-black tracking-tight text-slate-900">
                    {formatCurrency(finanzas.recaudadoDigital)}
                  </p>
                </div>
                <div className="rounded-2xl bg-violet-50 p-3 text-violet-600 border border-violet-100">
                  <Smartphone className="h-5 w-5" />
                </div>
              </div>
              <p className="mt-3 text-xs font-semibold text-slate-600">
                Plata que llegó directo a tu banco, Nequi, Daviplata o tarjeta
              </p>
              <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-500">
                  Transf.: <strong>{formatCurrency(finanzas.ventasTransferencia)}</strong>
                </span>
                <span className="font-semibold text-slate-500">
                  Tarjeta: <strong>{formatCurrency(finanzas.ventasTarjeta)}</strong>
                </span>
              </div>
            </div>

            {/* KPI 4: Salidas y Balance de Flujo */}
            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm transition-all hover:border-amber-300 hover:shadow-md">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-black uppercase tracking-wider text-slate-500">
                    Salidas pagadas hoy
                  </p>
                  <p className="mt-1.5 text-2xl sm:text-3xl font-black tracking-tight text-slate-900">
                    {formatCurrency(finanzas.totalSalidasPagadas)}
                  </p>
                </div>
                <div className="rounded-2xl bg-rose-50 p-3 text-rose-600 border border-rose-100">
                  <TrendingDown className="h-5 w-5" />
                </div>
              </div>
              <p className="mt-3 text-xs font-semibold text-slate-600">
                Suma de gastos del local, nómina y facturas de proveedor pagadas hoy
              </p>
              <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-500">Flujo libre hoy:</span>
                <span
                  className={`font-black ${
                    finanzas.balanceFlujoHoy >= 0 ? 'text-emerald-700' : 'text-rose-700'
                  }`}
                >
                  {finanzas.balanceFlujoHoy >= 0 ? '+' : ''}
                  {formatCurrency(finanzas.balanceFlujoHoy)}
                </span>
              </div>
            </div>
          </div>

          {/* Desglose visual lado a lado: Cómo entró la plata vs En qué salió */}
          <div className="grid gap-6 lg:grid-cols-2">
            {/* Columna Izquierda: De dónde vino la plata */}
            <div className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm flex flex-col justify-between gap-5">
              <div>
                <div className="flex items-center justify-between gap-2 pb-4 border-b border-slate-100">
                  <div>
                    <h2 className="text-lg font-black text-slate-900 flex items-center gap-2">
                      <ArrowUpRight className="h-5 w-5 text-emerald-600" />
                      ¿Cómo pagaron tus clientes hoy?
                    </h2>
                    <p className="text-xs font-medium text-slate-500 mt-0.5">
                      Detalle por cada medio de pago recibido en mostrador
                    </p>
                  </div>
                </div>

                <div className="mt-4 space-y-3.5">
                  {[
                    {
                      label: 'Efectivo (billetes y monedas)',
                      sub: 'Entró directo al cajón de la caja',
                      valor: finanzas.ventasEfectivo,
                      barCls: 'bg-emerald-500',
                      icon: Banknote,
                      iconCls: 'bg-emerald-50 text-emerald-600 border-emerald-200/70',
                    },
                    {
                      label: 'Transferencias (Nequi / Daviplata / QR)',
                      sub: 'Entró a tu cuenta o billetera digital',
                      valor: finanzas.ventasTransferencia,
                      barCls: 'bg-violet-500',
                      icon: Smartphone,
                      iconCls: 'bg-violet-50 text-violet-600 border-violet-200/70',
                    },
                    {
                      label: 'Tarjeta (Datáfono débito o crédito)',
                      sub: 'Cobrado por terminal bancaria',
                      valor: finanzas.ventasTarjeta,
                      barCls: 'bg-sky-500',
                      icon: CreditCard,
                      iconCls: 'bg-sky-50 text-sky-600 border-sky-200/70',
                    },
                    {
                      label: 'Ventas fiadas hoy (pendientes por cobrar)',
                      sub: 'Mercancía entregada a crédito — aún no entra plata',
                      valor: finanzas.ventasCreditoPendiente,
                      barCls: 'bg-amber-500',
                      icon: Clock,
                      iconCls: 'bg-amber-50 text-amber-700 border-amber-200/70',
                    },
                  ].map((item) => {
                    const pct =
                      item.valor > 0 ? Math.max(4, Math.round((item.valor / baseEntradas) * 100)) : 0
                    return (
                      <div key={item.label} className="space-y-1.5">
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className={`rounded-xl border p-2 shrink-0 ${item.iconCls}`}>
                              <item.icon className="h-4 w-4" />
                            </div>
                            <div className="min-w-0">
                              <p className="text-xs sm:text-sm font-black text-slate-800 truncate">
                                {item.label}
                              </p>
                              <p className="text-[11px] font-medium text-slate-500 truncate">
                                {item.sub}
                              </p>
                            </div>
                          </div>
                          <span className="text-sm font-black text-slate-900 shrink-0">
                            {formatCurrency(item.valor)}
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-500 ${item.barCls}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    )
                  })}

                  {finanzas.devolucionesTotal > 0 && (
                    <div className="rounded-2xl bg-amber-50/80 border border-amber-200 px-4 py-2.5 flex items-center justify-between text-xs font-bold text-amber-900">
                      <span>Devoluciones de clientes hoy:</span>
                      <span className="font-black">− {formatCurrency(finanzas.devolucionesTotal)}</span>
                    </div>
                  )}
                </div>
              </div>

              <div className="rounded-2xl bg-emerald-50/70 border border-emerald-200/80 px-4 py-3 flex items-center justify-between">
                <div>
                  <span className="text-xs font-black uppercase tracking-wider text-emerald-800 block">
                    Total neto vendido hoy
                  </span>
                  <span className="text-[11px] font-semibold text-emerald-700">
                    Contado + crédito menos devoluciones
                  </span>
                </div>
                <span className="text-xl font-black text-emerald-900">
                  {formatCurrency(finanzas.totalFacturadoNeto)}
                </span>
              </div>
            </div>

            {/* Columna Derecha: En qué salió dinero hoy */}
            <div className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm flex flex-col justify-between gap-5">
              <div>
                <div className="flex items-center justify-between gap-2 pb-4 border-b border-slate-100">
                  <div>
                    <h2 className="text-lg font-black text-slate-900 flex items-center gap-2">
                      <ArrowDownRight className="h-5 w-5 text-rose-600" />
                      ¿En qué salió dinero hoy?
                    </h2>
                    <p className="text-xs font-medium text-slate-500 mt-0.5">
                      Pagos de mercancía a proveedores y gastos registrados en turno
                    </p>
                  </div>
                </div>

                <div className="mt-4 space-y-3.5">
                  {[
                    {
                      label: 'Compras a proveedores (pagadas con efectivo de caja)',
                      sub: 'Restan directamente de los billetes del cajón',
                      valor: finanzas.comprasEfectivo,
                    },
                    {
                      label: 'Compras a proveedores (pagadas por banco / transferencia)',
                      sub: 'Pagadas desde cuenta bancaria o tarjeta',
                      valor: finanzas.comprasOtros,
                    },
                    {
                      label: 'Gastos del local (bolsas, aseo, servicios, domicilios)',
                      sub: 'Salidas operativas registradas desde la caja',
                      valor: finanzas.gastosOperativos,
                    },
                    {
                      label: 'Pagos a personal / adelantos de nómina',
                      sub: 'Salidas de nómina entregadas desde la caja',
                      valor: finanzas.gastosNomina,
                    },
                  ].map((item) => {
                    const pct =
                      item.valor > 0 ? Math.max(4, Math.round((item.valor / baseSalidas) * 100)) : 0
                    return (
                      <div
                        key={item.label}
                        className="rounded-2xl bg-slate-50/70 border border-slate-200/60 p-3.5 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-xs sm:text-sm font-black text-slate-800 truncate">
                              {item.label}
                            </p>
                            <p className="text-[11px] font-medium text-slate-500 truncate">
                              {item.sub}
                            </p>
                          </div>
                          <span className="text-sm font-black text-slate-900 shrink-0">
                            {formatCurrency(item.valor)}
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-slate-200/70 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-rose-500 transition-all duration-500"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    )
                  })}

                  {finanzas.comprasCreditoHoy > 0 && (
                    <div className="rounded-2xl bg-sky-50/70 border border-sky-200 px-4 py-2.5 flex items-center justify-between text-xs font-bold text-sky-900">
                      <span>Mercancía recibida hoy a crédito (por pagar después):</span>
                      <span className="font-black">{formatCurrency(finanzas.comprasCreditoHoy)}</span>
                    </div>
                  )}
                </div>
              </div>

              <div className="rounded-2xl bg-rose-50/70 border border-rose-200/80 px-4 py-3 flex items-center justify-between">
                <div>
                  <span className="text-xs font-black uppercase tracking-wider text-rose-800 block">
                    Total salidas pagadas hoy
                  </span>
                  <span className="text-[11px] font-semibold text-rose-700">
                    ¿Quieres ver tu ganancia real por producto? Entra a &quot;Cuánto Gané&quot; arriba.
                  </span>
                </div>
                <span className="text-xl font-black text-rose-900">
                  {formatCurrency(finanzas.totalSalidasPagadas)}
                </span>
              </div>
            </div>
          </div>

          {/* Fila de Gráficas: Evolución 7d/14d + Top Productos Estrella */}
          <div className="grid gap-6 lg:grid-cols-12">
            {/* Evolución de Ventas vs Salidas */}
            <div className="lg:col-span-7 rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm flex flex-col justify-between">
              <div>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
                  <div>
                    <h2 className="text-lg font-black text-slate-900 tracking-tight">
                      Ritmo de Ventas vs Salidas
                    </h2>
                    <p className="text-xs font-medium text-slate-500 mt-0.5">
                      Compara día por día cuánto entró por ventas (verde) frente a compras y gastos (rojo)
                    </p>
                  </div>

                  <div className="flex items-center gap-2 self-start sm:self-auto">
                    <div className="inline-flex rounded-xl bg-slate-100 p-1">
                      <button
                        type="button"
                        onClick={() => setDiasGrafica(7)}
                        className={`rounded-lg px-2.5 py-1 text-xs font-black transition-all cursor-pointer ${
                          diasGrafica === 7
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        7 Días
                      </button>
                      <button
                        type="button"
                        onClick={() => setDiasGrafica(14)}
                        className={`rounded-lg px-2.5 py-1 text-xs font-black transition-all cursor-pointer ${
                          diasGrafica === 14
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        14 Días
                      </button>
                    </div>

                    <div className="inline-flex rounded-xl bg-slate-100 p-1">
                      <button
                        type="button"
                        onClick={() => setModoGrafica('bar')}
                        title="Ver en barras"
                        className={`rounded-lg p-1.5 transition-all cursor-pointer ${
                          modoGrafica === 'bar'
                            ? 'bg-white text-emerald-600 shadow-sm'
                            : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        <BarChart3 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setModoGrafica('area')}
                        title="Ver en curva"
                        className={`rounded-lg p-1.5 transition-all cursor-pointer ${
                          modoGrafica === 'area'
                            ? 'bg-white text-emerald-600 shadow-sm'
                            : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        <LineChart className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Franja resumen del periodo graficado */}
                <div className="grid grid-cols-3 gap-2.5 py-4">
                  <div className="rounded-2xl bg-emerald-50/60 border border-emerald-100 px-3.5 py-2.5">
                    <span className="text-[11px] font-black uppercase text-emerald-700 block">
                      Vendido ({diasGrafica}d)
                    </span>
                    <span className="text-sm sm:text-base font-black text-slate-900 block truncate">
                      {formatCurrency(totalesSerie.vendido)}
                    </span>
                  </div>
                  <div className="rounded-2xl bg-rose-50/60 border border-rose-100 px-3.5 py-2.5">
                    <span className="text-[11px] font-black uppercase text-rose-700 block">
                      Salidas ({diasGrafica}d)
                    </span>
                    <span className="text-sm sm:text-base font-black text-slate-900 block truncate">
                      {formatCurrency(totalesSerie.gastado)}
                    </span>
                  </div>
                  <div className="rounded-2xl bg-slate-50 border border-slate-200/80 px-3.5 py-2.5">
                    <span className="text-[11px] font-black uppercase text-slate-500 block">
                      Diferencia
                    </span>
                    <span
                      className={`text-sm sm:text-base font-black block truncate ${
                        totalesSerie.neto >= 0 ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {formatCurrency(totalesSerie.neto)}
                    </span>
                  </div>
                </div>
              </div>

              <div>
                {serieActiva.length > 0 ? (
                  <IngresosGastosChart data={serieActiva} mode={modoGrafica} height={280} />
                ) : (
                  <div className="h-[280px] flex flex-col items-center justify-center text-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/50">
                    <Activity className="h-6 w-6 text-slate-400 mb-2" />
                    <p className="text-sm font-black text-slate-700">Sin movimientos recientes</p>
                  </div>
                )}
              </div>
            </div>

            {/* Top Productos Estrella */}
            <div className="lg:col-span-5 rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm flex flex-col">
              <div className="pb-4 border-b border-slate-100 mb-3">
                <h2 className="text-lg font-black text-slate-900 tracking-tight flex items-center gap-2">
                  <Award className="h-5 w-5 text-amber-500" />
                  Productos Estrella (30 Días)
                </h2>
                <p className="text-xs font-medium text-slate-500 mt-0.5">
                  Los medicamentos que más ingresos y rotación generan en tu mostrador
                </p>
              </div>

              <div className="flex-1">
                <TopProductosChart data={topData} />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================
          PESTAÑA 2: CUÁNTO GANÉ (GANANCIAS REALES POR PRODUCTO Y DÍA)
         ======================================================================== */}
      {activeTab === 'ganancias' && <GananciasTab />}

      {/* ========================================================================
          PESTAÑA 3: CIERRES DE CAJA (ARQUEOS CLAROS)
         ======================================================================== */}
      {activeTab === 'cajas' && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
              <p className="text-xs font-black uppercase tracking-wider text-slate-500">
                Turnos registrados
              </p>
              <p className="mt-1.5 text-2xl sm:text-3xl font-black text-slate-900">
                {historialCajas.length}
              </p>
              <p className="mt-2 text-xs font-semibold text-slate-500">
                {resumenCajas.cerradas} cerrados • {resumenCajas.abiertas} en curso
              </p>
            </div>

            <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/50 p-5 shadow-sm">
              <p className="text-xs font-black uppercase tracking-wider text-emerald-800">
                Turnos que cuadraron exacto
              </p>
              <p className="mt-1.5 text-2xl sm:text-3xl font-black text-emerald-700">
                {resumenCajas.exactitudPct}%
              </p>
              <p className="mt-2 text-xs font-semibold text-emerald-800/80">
                {resumenCajas.cuadradas} de {resumenCajas.cerradas} cierres sin descuadre
              </p>
            </div>

            <div className="rounded-2xl border border-sky-200/80 bg-sky-50/50 p-5 shadow-sm">
              <p className="text-xs font-black uppercase tracking-wider text-sky-800">
                Sobrantes acumulados
              </p>
              <p className="mt-1.5 text-2xl sm:text-3xl font-black text-sky-800">
                +{formatCurrency(resumenCajas.sumaSobrantes)}
              </p>
              <p className="mt-2 text-xs font-semibold text-sky-800/80">
                En {resumenCajas.conSobrante} turno(s) hubo más efectivo del esperado
              </p>
            </div>

            <div className="rounded-2xl border border-rose-200/80 bg-rose-50/50 p-5 shadow-sm">
              <p className="text-xs font-black uppercase tracking-wider text-rose-800">
                Faltantes acumulados
              </p>
              <p className="mt-1.5 text-2xl sm:text-3xl font-black text-rose-700">
                −{formatCurrency(resumenCajas.sumaFaltantes)}
              </p>
              <p className="mt-2 text-xs font-semibold text-rose-800/80">
                En {resumenCajas.conFaltante} turno(s) faltó dinero al contar el cajón
              </p>
            </div>
          </div>

          <div className="rounded-3xl border border-slate-200/80 bg-white shadow-sm overflow-hidden">
            <div className="p-5 sm:p-6 border-b border-slate-100 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-black text-slate-900 tracking-tight">
                  Revisión de Turnos y Arqueos de Efectivo
                </h2>
                <p className="text-xs font-medium text-slate-500 mt-0.5">
                  Compara cuánto efectivo debía haber en el cajón según las ventas frente a lo que contó realmente el cajero.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={busquedaCajero}
                    onChange={(e) => setBusquedaCajero(e.target.value)}
                    placeholder="Filtrar por cajero..."
                    className="pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold outline-none focus:bg-white focus:border-emerald-500"
                  />
                </div>

                <Link
                  href="/facturas"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-black text-slate-700"
                >
                  <Wallet className="h-3.5 w-3.5 text-emerald-600" />
                  Ir a Caja Actual
                </Link>

                <button
                  type="button"
                  onClick={handleExportArqueos}
                  disabled={historialCajas.length === 0}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black disabled:opacity-45 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Descargar Excel
                </button>
              </div>
            </div>

            {/* Píldoras de filtro de arqueo */}
            <div className="px-5 sm:px-6 py-3 bg-slate-50/60 border-b border-slate-100 flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'todos', label: `Todos (${historialCajas.length})` },
                  { id: 'cuadradas', label: `Cuadraron exacto (${resumenCajas.cuadradas})` },
                  { id: 'faltante', label: `Faltó plata (${resumenCajas.conFaltante})` },
                  { id: 'sobrante', label: `Sobró plata (${resumenCajas.conSobrante})` },
                  { id: 'abiertas', label: `En curso (${resumenCajas.abiertas})` },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFiltroArqueo(f.id)}
                  className={`rounded-xl px-3 py-1 text-xs font-black transition-colors cursor-pointer ${
                    filtroArqueo === f.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-white text-slate-600 border border-slate-200/80 hover:bg-slate-100'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50/90 border-b border-slate-200/80 text-xs font-black text-slate-500 uppercase tracking-wider">
                  <tr>
                    <th className="px-5 py-3.5">Horario del Turno</th>
                    <th className="px-5 py-3.5">Cajero Responsable</th>
                    <th className="px-5 py-3.5 text-right">Abrió con (Base)</th>
                    <th className="px-5 py-3.5 text-right">Debía haber</th>
                    <th className="px-5 py-3.5 text-right">Contó al cerrar</th>
                    <th className="px-5 py-3.5 text-right">Resultado del Arqueo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {cajasFiltradas.map((c) => {
                    const diff = Number(c.diferencia ?? 0)
                    const isClosed = c.estado === 'cerrada' || c.estado === 'cerrado'
                    return (
                      <tr key={c.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="px-5 py-3.5 text-xs">
                          <p className="font-black text-slate-900">
                            {c.fecha_apertura
                              ? new Date(c.fecha_apertura).toLocaleString('es-CO', {
                                  dateStyle: 'medium',
                                  timeStyle: 'short',
                                })
                              : '—'}
                          </p>
                          <p className="text-slate-500 font-medium mt-0.5">
                            {c.fecha_cierre
                              ? `Cerró: ${new Date(c.fecha_cierre).toLocaleString('es-CO', {
                                  dateStyle: 'short',
                                  timeStyle: 'short',
                                })}`
                              : 'Turno abierto actualmente'}
                          </p>
                        </td>
                        <td className="px-5 py-3.5 text-xs">
                          <div className="flex items-center gap-2">
                            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-black">
                              {c.abierto_por_nombre.charAt(0).toUpperCase()}
                            </span>
                            <div>
                              <p className="font-black text-slate-900">{c.abierto_por_nombre}</p>
                              {c.cerrado_por_nombre &&
                                c.cerrado_por_nombre !== c.abierto_por_nombre && (
                                  <p className="text-slate-500">Cerró: {c.cerrado_por_nombre}</p>
                                )}
                            </div>
                          </div>
                        </td>
                        <td className="px-5 py-3.5 text-right font-bold text-slate-700">
                          {formatCurrency(c.monto_apertura)}
                        </td>
                        <td className="px-5 py-3.5 text-right font-bold text-slate-700">
                          {c.monto_esperado !== null ? formatCurrency(c.monto_esperado) : '—'}
                        </td>
                        <td className="px-5 py-3.5 text-right font-black text-slate-900">
                          {c.monto_cierre !== null ? formatCurrency(c.monto_cierre) : '—'}
                        </td>
                        <td className="px-5 py-3.5 text-right whitespace-nowrap">
                          {!isClosed ? (
                            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-xs font-black text-emerald-700">
                              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                              Caja abierta
                            </span>
                          ) : c.diferencia !== null ? (
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-black border ${
                                Math.abs(diff) < 1
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                  : diff > 0
                                    ? 'bg-sky-50 text-sky-800 border-sky-200'
                                    : 'bg-rose-50 text-rose-800 border-rose-200'
                              }`}
                            >
                              {Math.abs(diff) < 1 ? (
                                <>
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  Cuadró exacto
                                </>
                              ) : diff > 0 ? (
                                `Sobraron ${formatCurrency(diff)}`
                              ) : (
                                `Faltaron ${formatCurrency(Math.abs(diff))}`
                              )}
                            </span>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                  {cajasFiltradas.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-6 py-12 text-center text-sm font-bold text-slate-500">
                        No hay turnos de caja que coincidan con el filtro seleccionado.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================
          PESTAÑA 4: QUÉ PEDIR (LISTA SUGERIDA DE COMPRA)
         ======================================================================== */}
      {activeTab === 'pedido' && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm">
              <p className="text-xs font-black uppercase tracking-wider text-slate-500">
                Referencias sugeridas a pedir
              </p>
              <p className="mt-1.5 text-2xl sm:text-3xl font-black text-slate-900">
                {pedidoSugerido.length}
              </p>
              <p className="mt-2 text-xs font-semibold text-slate-500">
                Productos cuya existencia no alcanza para 30 días de venta
              </p>
            </div>

            <div className="rounded-2xl border border-rose-200/80 bg-rose-50/50 p-5 shadow-sm">
              <p className="text-xs font-black uppercase tracking-wider text-rose-800">
                Urgentes (en stock mínimo o agotados)
              </p>
              <p className="mt-1.5 text-2xl sm:text-3xl font-black text-rose-700">
                {resumenPedido.urgentes}
              </p>
              <p className="mt-2 text-xs font-semibold text-rose-800/80">
                Priorízalos en tu próximo pedido al distribuidor
              </p>
            </div>

            <div className="rounded-2xl border border-indigo-200/80 bg-indigo-50/50 p-5 shadow-sm">
              <p className="text-xs font-black uppercase tracking-wider text-indigo-800">
                Total cajas sugeridas
              </p>
              <p className="mt-1.5 text-2xl sm:text-3xl font-black text-indigo-800">
                {resumenPedido.totalCajasPedir} cajas
              </p>
              <p className="mt-2 text-xs font-semibold text-indigo-800/80">
                Cantidad estimada para cubrir la demanda del mes
              </p>
            </div>
          </div>

          <div className="rounded-3xl border border-slate-200/80 bg-white shadow-sm overflow-hidden">
            <div className="p-5 sm:p-6 border-b border-slate-100 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-black text-slate-900 tracking-tight">
                  Lista Inteligente para Pedir a Proveedores
                </h2>
                <p className="text-xs font-medium text-slate-500 mt-0.5">
                  El sistema revisa cuánto vendiste en los últimos 30 días y te dice cuántas cajas pedir para no quedarte sin mercancía.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={busquedaPedido}
                    onChange={(e) => setBusquedaPedido(e.target.value)}
                    placeholder="Buscar producto o laboratorio..."
                    className="pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold outline-none focus:bg-white focus:border-emerald-500"
                  />
                </div>

                <Link
                  href="/compras"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-black text-slate-700"
                >
                  <ShoppingCart className="h-3.5 w-3.5 text-emerald-600" />
                  Ir a Compras
                </Link>

                <button
                  type="button"
                  onClick={handleExportPedido}
                  disabled={pedidosFiltrados.length === 0}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black disabled:opacity-45 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Descargar Lista Excel
                </button>
              </div>
            </div>

            <div className="px-5 sm:px-6 py-3 bg-slate-50/60 border-b border-slate-100 flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'todos', label: `Todos (${pedidoSugerido.length})` },
                  { id: 'urgentes', label: `Urgentes bajo mínimo (${resumenPedido.urgentes})` },
                  { id: 'alta_rotacion', label: 'Alta rotación (5+ cajas/mes)' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFiltroPedido(f.id)}
                  className={`rounded-xl px-3 py-1 text-xs font-black transition-colors cursor-pointer ${
                    filtroPedido === f.id
                      ? 'bg-slate-900 text-white'
                      : 'bg-white text-slate-600 border border-slate-200/80 hover:bg-slate-100'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50/90 border-b border-slate-200/80 text-xs font-black text-slate-500 uppercase tracking-wider">
                  <tr>
                    <th className="px-5 py-3.5">Medicamento / Producto</th>
                    <th className="px-5 py-3.5">Laboratorio</th>
                    <th className="px-5 py-3.5 text-center">Tienes hoy</th>
                    <th className="px-5 py-3.5 text-center">Mínimo</th>
                    <th className="px-5 py-3.5 text-center">Vendiste en 30 días</th>
                    <th className="px-5 py-3.5 text-right">Sugerido pedir</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pedidosFiltrados.map((item) => {
                    const urgente = item.stock_actual_cajas <= item.stock_minimo
                    return (
                      <tr key={item.producto_id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-2">
                            <p className="font-black text-slate-900">{item.nombre}</p>
                            {urgente && (
                              <span className="rounded-md bg-rose-100 px-1.5 py-0.5 text-[10px] font-black uppercase text-rose-700">
                                Urgente
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-500 font-medium mt-0.5">
                            Cód. {item.codigo}
                            {item.principio_activo ? ` • ${item.principio_activo}` : ''}
                          </p>
                        </td>
                        <td className="px-5 py-3.5 text-xs font-bold text-slate-600">
                          {item.laboratorio}
                        </td>
                        <td className="px-5 py-3.5 text-center">
                          <span
                            className={`inline-flex px-2.5 py-1 rounded-full text-xs font-black border ${
                              urgente
                                ? 'bg-rose-50 text-rose-700 border-rose-200'
                                : 'bg-slate-50 text-slate-700 border-slate-200'
                            }`}
                          >
                            {item.stock_actual_cajas} caja(s)
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-center text-xs font-bold text-slate-500">
                          {item.stock_minimo}
                        </td>
                        <td className="px-5 py-3.5 text-center text-xs font-black text-slate-700">
                          {item.ventas_30d_cajas} caja(s)
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <span className="inline-flex items-center gap-1 px-3 py-1 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 font-black text-xs">
                            <Package className="h-3.5 w-3.5 text-emerald-600" />
                            Pedir {item.sugerido_cajas} caja(s)
                          </span>
                        </td>
                      </tr>
                    )
                  })}
                  {pedidosFiltrados.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-6 py-12 text-center">
                        <div className="inline-flex rounded-2xl bg-emerald-50 p-3 text-emerald-600 mb-2">
                          <CheckCircle2 className="h-6 w-6" />
                        </div>
                        <p className="text-sm font-black text-slate-800">
                          Tu estantería está bien surtida
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          No hay productos pendientes de reposición con este filtro.
                        </p>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================
          PESTAÑA 5: HISTORIAL DE ACCIONES (AUDITORÍA CLARA)
         ======================================================================== */}
      {activeTab === 'auditoria' && (
        <div className="rounded-3xl border border-slate-200/80 bg-white shadow-sm overflow-hidden">
          <div className="p-5 sm:p-6 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-black text-slate-900 tracking-tight">
                Historial de Actividad y Seguridad
              </h2>
              <p className="text-xs font-medium text-slate-500 mt-0.5">
                Consulta quién realizó ventas, aperturas, cierres, anulaciones o ajustes en la droguería.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative flex-1 sm:flex-initial">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchLog}
                  onChange={(e) => setSearchLog(e.target.value)}
                  placeholder="Buscar persona, evento o detalle..."
                  className="w-full sm:w-72 pl-10 pr-4 py-2 bg-slate-50 focus:bg-white border border-slate-200 rounded-xl text-xs sm:text-sm font-semibold outline-none focus:border-emerald-500"
                />
              </div>

              <button
                type="button"
                onClick={handleExportAuditoria}
                disabled={filteredLogs.length === 0}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-black disabled:opacity-45 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Descargar Excel
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50/90 border-b border-slate-200/80 text-xs font-black text-slate-500 uppercase tracking-wider">
                <tr>
                  <th className="px-5 py-3.5">Fecha y Hora</th>
                  <th className="px-5 py-3.5">Realizado por</th>
                  <th className="px-5 py-3.5">Evento</th>
                  <th className="px-5 py-3.5">Descripción detallada</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredLogs.map((log) => {
                  const meta = formatearAccionHumana(log.accion)
                  const badgeCls =
                    meta.tono === 'rose'
                      ? 'bg-rose-50 text-rose-700 border-rose-200'
                      : meta.tono === 'amber'
                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                        : meta.tono === 'emerald'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : meta.tono === 'sky'
                            ? 'bg-sky-50 text-sky-700 border-sky-200'
                            : 'bg-slate-100 text-slate-700 border-slate-200'
                  return (
                    <tr key={log.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="px-5 py-3.5 text-xs font-semibold text-slate-500 whitespace-nowrap">
                        {log.created_at ? new Date(log.created_at).toLocaleString('es-CO') : '—'}
                      </td>
                      <td className="px-5 py-3.5 text-xs font-black text-slate-900 whitespace-nowrap">
                        {log.usuario_nombre}
                      </td>
                      <td className="px-5 py-3.5 whitespace-nowrap">
                        <span
                          className={`inline-flex px-2.5 py-0.5 rounded-full border text-[11px] font-black uppercase ${badgeCls}`}
                        >
                          {meta.etiqueta}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-xs font-medium text-slate-600">
                        {log.detalles}
                      </td>
                    </tr>
                  )
                })}
                {filteredLogs.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-6 py-12 text-center">
                      <div className="inline-flex rounded-2xl bg-slate-100 p-3 text-slate-400 mb-2">
                        <AlertTriangle className="h-6 w-6" />
                      </div>
                      <p className="text-sm font-black text-slate-700">
                        Sin eventos registrados con ese criterio
                      </p>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}

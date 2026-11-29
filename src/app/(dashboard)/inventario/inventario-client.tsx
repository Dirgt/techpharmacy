/* eslint-disable react-hooks/set-state-in-effect */
/* eslint-disable @typescript-eslint/no-unused-vars */
/* eslint-disable @typescript-eslint/no-explicit-any */
'use client'

import React, { useState, useMemo, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import {
  Plus, Search, Package, Edit3, Info, Check,
  AlertCircle, Activity, History, TrendingUp, FileText,
  ArrowDownCircle, Gem, MousePointer2, Calculator, Upload, Download, Layers, Trash2
} from 'lucide-react'
import { format, isAfter, isBefore, addDays, parseISO } from 'date-fns'
import { es } from 'date-fns/locale/es'
import { toast } from '@/lib/toast'
import { upsertInventario, createLaboratorio, getAuditoria, darBajaLote } from '@/app/actions/inventario'
import {
  CsvInventarioRow,
  CsvParseError,
  generateInventarioCsvTemplate,
} from '@/lib/inventario/csv-import'
import { descargarPlantillaExcel, leerArchivoInventario } from '@/lib/inventario/excel'
import { importarInventarioNavegador } from '@/lib/inventario/importar-navegador'
import { DevolucionProveedorForm } from '@/components/inventario/devolucion-proveedor-form'
import type { NormalizedLoteStock } from '@/lib/inventario/fraccionamiento'
import { Database } from '@/lib/supabase/database.types'
import { calculatePV, formatCurrency } from '@/lib/utils'
import { CampoPesos } from '@/components/ui/campo-pesos'
import type { UpsertInventarioInput } from '@/lib/validations/inventario.schema'

type InventarioRow = Database['public']['Views']['vista_inventario_completo']['Row'] & {
  requiere_formula?: boolean
  iva_porcentaje?: number
  lotes_activos?: NormalizedLoteStock[]
  tiene_stock_vencido?: boolean
  todo_vencido?: boolean
}
type LaboratorioRow = Database['public']['Tables']['laboratorios']['Row']

interface InventarioClientProps {
  initialData: InventarioRow[]
  laboratorios: LaboratorioRow[]
  /** Se llama tras guardar, importar o dar de baja (el catálogo local se pone al día). */
  onDatosCambiados?: () => void
  /** Droguería activa (la importación crea laboratorios en ella). */
  drogueriaId?: string | null
  /** Solo un administrador modifica inventario y devuelve lotes al proveedor. */
  esAdmin?: boolean
}

// --- COMPONENTE NUMERICO MEJORADO ---
// Con `step` (márgenes en %) es un campo de texto que acepta coma o punto decimal:
// type="number" descarta la coma y "25,5" quedaba como 255. Sin `step` (cantidades
// enteras) sigue siendo numérico. Los montos en pesos usan CampoPesos.
const NumericInput = ({ label, value, onChange, min, step, required, className, inputClass, children }: any) => {
  const decimal = Boolean(step)
  // Hasta 2 decimales, con coma en los campos decimales ("23,08").
  const formatDisplay = (val: any) => {
    if (val === null || val === undefined || val === '') return '';
    const n = Number(val)
    if (!Number.isFinite(n)) return String(val)
    const texto = Number.isInteger(n) ? String(n) : parseFloat(n.toFixed(2)).toString()
    return decimal ? texto.replace('.', ',') : texto
  };

  const [localVal, setLocalVal] = useState<string>(formatDisplay(value));
  const [isFocused, setIsFocused] = useState(false);

  useEffect(() => {
    if (!isFocused) {
      setLocalVal(formatDisplay(value));
    }
  }, [value, isFocused]);

  const handleChange = (e: any) => {
    let val: string = e.target.value;
    if (decimal) {
      // Solo dígitos y un separador decimal; el punto se muestra como coma.
      val = val.replace(/[^\d.,]/g, '');
      const sep = val.search(/[.,]/);
      if (sep !== -1) val = val.slice(0, sep) + ',' + val.slice(sep + 1).replace(/[.,]/g, '').slice(0, 2);
    }
    setLocalVal(val);

    if (val === '') {
      onChange(min !== undefined ? min : 0);
      return;
    }

    const num = decimal ? parseFloat(val.replace(',', '.')) : parseInt(val, 10);
    if (!isNaN(num)) {
      onChange(num);
    }
  };

  const handleBlur = () => {
    setIsFocused(false);
    if (localVal === '' || localVal === '-') {
      setLocalVal(formatDisplay(min !== undefined ? min : 0));
      onChange(min !== undefined ? min : 0);
    }
  };

  return (
    <div className={className || "space-y-2"}>
      {label && <label className="text-sm font-semibold text-slate-700 block">{label}</label>}
      {children}
      <input
        type={decimal ? 'text' : 'number'}
        inputMode={decimal ? 'decimal' : undefined}
        autoComplete={decimal ? 'off' : undefined}
        min={decimal ? undefined : min}
        step={decimal ? undefined : step}
        required={required}
        className={inputClass || "w-full p-3 bg-white border border-slate-300 rounded-lg text-base font-medium focus:ring-2 focus:ring-indigo-600/20 focus:border-indigo-600 outline-none transition-all shadow-sm"}
        value={isFocused ? localVal : formatDisplay(value)}
        onChange={handleChange}
        onFocus={() => setIsFocused(true)}
        onBlur={handleBlur}
      />
    </div>
  );
};

// --- COMPONENTE PVP MANUAL ---
// Precio de venta en pesos enteros (calculatePV redondea a peso). Al escribirlo se
// recalcula el margen; CampoPesos lee "12.500" como doce mil quinientos.
const PVPInput = ({ label, cost, margin, marginKey, setFormData, calculatePV }: any) => {
  const handleChange = (pvp: number | null) => {
    if (pvp === null) {
      setFormData((p: any) => ({ ...p, [marginKey]: 0 }));
      return;
    }

    if (cost > 0) {
      if (pvp === 0) {
        setFormData((p: any) => ({ ...p, [marginKey]: 0 }));
      } else {
        const newMargin = (1 - (cost / pvp)) * 100;
        // Guardamos el margen con toda su precisión matemática para que el cálculo reversible dé exactamente el PVP ingresado.
        setFormData((p: any) => ({ ...p, [marginKey]: newMargin }));
      }
    }
  };

  const margen = typeof margin === 'number' && !Number.isInteger(margin) ? parseFloat(margin.toFixed(2)) : (margin || 0)

  return (
    <div className="bg-white p-4 rounded-lg border border-slate-200 shadow-sm space-y-1">
      <span className="text-sm font-semibold text-slate-600 block mb-1">{label}</span>
      <div className="relative">
        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 font-bold">$</span>
        <CampoPesos
          disabled={cost <= 0}
          title={cost <= 0 ? "Ingresa el Costo primero" : ""}
          aria-label={label}
          className="w-full pl-7 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-lg font-bold text-slate-800 focus:ring-2 focus:ring-indigo-600/20 focus:border-indigo-600 outline-none transition-all disabled:opacity-50 disabled:cursor-not-allowed"
          valor={calculatePV(cost, margin)}
          alCambiar={handleChange}
        />
      </div>
      <div className="flex-1 text-center">
        <span className="text-xs font-semibold text-slate-500">Margen: {String(margen).replace('.', ',')}%</span>
      </div>
    </div>
  );
}

export default function InventarioClient({
  initialData,
  laboratorios,
  onDatosCambiados,
  drogueriaId = null,
  esAdmin = false,
}: InventarioClientProps) {
  const router = useRouter()
  const refrescar = () => (onDatosCambiados ? onDatosCambiados() : router.refresh())
  const [data, setData] = useState(initialData)

  useEffect(() => {
    setData(initialData)
  }, [initialData])
  const [searchTerm, setSearchTerm] = useState('')
  const [filterType, setFilterType] = useState('todos')
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [isAddingLab, setIsAddingLab] = useState(false)
  const [newLabName, setNewLabName] = useState('')
  const [localLabs, setLocalLabs] = useState(laboratorios)

  const [showHistory, setShowHistory] = useState(false)
  const [historyProduct, setHistoryProduct] = useState<any>(null)

  const [isImportModalOpen, setIsImportModalOpen] = useState(false)
  const [importRows, setImportRows] = useState<CsvInventarioRow[]>([])
  const [importErrors, setImportErrors] = useState<CsvParseError[]>([])
  const [importFileName, setImportFileName] = useState('')
  const [importingCsv, setImportingCsv] = useState(false)
  const [leyendoArchivo, setLeyendoArchivo] = useState(false)
  const [progresoImportacion, setProgresoImportacion] = useState<{ hechos: number; total: number } | null>(null)
  const [erroresImportacion, setErroresImportacion] = useState<string[]>([])

  const [lotesModalProduct, setLotesModalProduct] = useState<InventarioRow | null>(null)
  const [devolviendoLoteId, setDevolviendoLoteId] = useState<string | null>(null)
  const [confirmingBajaLoteId, setConfirmingBajaLoteId] = useState<string | null>(null)
  const [bajaMotivo, setBajaMotivo] = useState('Vencimiento / Retiro sanitario')
  const [bajaLoadingId, setBajaLoadingId] = useState<string | null>(null)

  const [currentPage, setCurrentPage] = useState(1)
  const itemsPerPage = 8

  const [esProductoUnico, setEsProductoUnico] = useState(false)

  // Estado del Formulario Robusto
  const [formData, setFormData] = useState<UpsertInventarioInput>({
    id: '', producto_id: '', codigo: '', nombre: '', principio_activo: '', laboratorio_id: '',
    fecha_vencimiento: '',
    cajas: 0, blisters: 0, unidades: 0,
    blisters_por_caja: 1,
    unidades_por_blister: 1,
    precio_caja: 0,
    precio_blister: 0,
    precio_unidad: 0,
    porcentaje_ganancia: 20,
    margen_blister: 20,
    margen_unidad: 30,
    lote: '',
    registro_invima: '',
    seccion: '',
    ubicacion: '',
    stock_minimo: 2,
    requiere_formula: false,
    iva_porcentaje: 0,
  })


  // --- SECCIONES DE FARMACIA ---
  const SECCIONES = [
    'Analgésicos', 'Antibióticos', 'Éticos', 'Genéricos', 'Óvulos', 'Cremas',
    'Inyectables', 'Fitoterapéuticos', 'Pediátricos', 'Gastrointestinales',
    'Oftálmicos', 'Dermatológicos', 'Cuidado Personal', 'Suplementos', 'Otros'
  ]

  // --- LÓGICA DE CALCULO AUTOMÁTICO (LA MATRIZ) ---
  useEffect(() => {
    const costoBlister = formData.precio_caja / (formData.blisters_por_caja || 1)
    const costoUnidad = costoBlister / (formData.unidades_por_blister || 1)

    setFormData(prev => ({
      ...prev,
      precio_blister: Number(costoBlister.toFixed(2)),
      precio_unidad: Number(costoUnidad.toFixed(2))
    }))
  }, [formData.precio_caja, formData.blisters_por_caja, formData.unidades_por_blister])

  const stats = useMemo(() => {
    const today = new Date()
    const next3Months = addDays(today, 90)
    const tenDaysAgo = addDays(today, -10)

    const performance = data.map(item => {
      const costoC = parseFloat(item.precio_caja as any) || 0
      const costoB = parseFloat(item.precio_blister as any) || 0
      const costoU = parseFloat(item.precio_unidad as any) || 0

      const margenC = parseFloat(item.margen_caja as any) || 0
      const margenB = parseFloat(item.margen_blister as any) || 0
      const margenU = parseFloat(item.margen_unidad as any) || 0

      const stockC = parseInt(item.cajas as any) || 0
      const stockB = parseInt(item.blisters as any) || 0
      const stockU = parseInt(item.unidades as any) || 0

      const val = (costoC * stockC) + (costoB * stockB) + (costoU * stockU)

      const pvC = calculatePV(costoC, margenC)
      const pvB = calculatePV(costoB, margenB)
      const pvU = calculatePV(costoU, margenU)

      const profitItem = ((pvC - costoC) * stockC) + ((pvB - costoB) * stockB) + ((pvU - costoU) * stockU)

      return { name: item.nombre_producto, val, totalProfit: profitItem }
    })

    const totalVal = performance.reduce((acc, item) => acc + item.val, 0)
    const totalProfit = performance.reduce((acc, item) => acc + item.totalProfit, 0)
    const sortedPerformance = [...performance].sort((a, b) => b.totalProfit - a.totalProfit)

    const deadStock = data.filter(item => {
      if (!item.updated_at) return false
      const lastUpdate = parseISO(item.updated_at)
      return isBefore(lastUpdate, tenDaysAgo) && (parseInt(item.cajas as any) || 0) > 0
    }).length

    return {
      totalItems: data.length,
      lowStock: data.filter(item => (parseInt(item.cajas as any) || 0) <= (parseInt(item.stock_minimo as any) || 2)).length,
      expiringSoon: data.filter(item => item.fecha_vencimiento && isBefore(parseISO(item.fecha_vencimiento), next3Months)).length,
      inventoryValue: totalVal,
      starProduct: sortedPerformance[0]?.name || 'N/A',
      estimatedProfit: totalProfit,
      deadStock
    }
  }, [data])

  const filteredData = useMemo(() => {
    let result = data.filter(item =>
      (item.nombre_producto || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (item.codigo || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (item.laboratorio || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (item.seccion || '').toLowerCase().includes(searchTerm.toLowerCase())
    )
    if (filterType === 'stock_bajo') result = result.filter(item => (item.cajas || 0) <= (item.stock_minimo || 2))
    if (filterType === 'vencimiento') result = result.filter(item => item.fecha_vencimiento && isBefore(parseISO(item.fecha_vencimiento), addDays(new Date(), 90)))
    if (filterType === 'dead_stock') {
      const tenDaysAgo = addDays(new Date(), -10)
      result = result.filter(item => item.updated_at ? (isBefore(parseISO(item.updated_at), tenDaysAgo) && (item.cajas || 0) > 0) : false)
    }
    return result
  }, [data, searchTerm, filterType])

  const paginatedData = useMemo(() => {
    const startIndex = (currentPage - 1) * itemsPerPage
    return filteredData.slice(startIndex, startIndex + itemsPerPage)
  }, [filteredData, currentPage])

  const totalPages = Math.ceil(filteredData.length / itemsPerPage)

  // calculatePV movido arriba

  // --- EXPORTACIÓN ROBUSTA (COMPATIBILIDAD EXCEL TOTAL) ---
  const handleDownloadTemplate = async () => {
    try {
      await descargarPlantillaExcel()
      toast.success('Plantilla de Excel descargada')
    } catch {
      toast.error('No se pudo generar la plantilla. Intenta con la plantilla CSV.')
    }
  }

  const handleDownloadCsvTemplate = () => {
    const csv = generateInventarioCsvTemplate()
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.setAttribute('download', 'plantilla_inventario_techpharmacy.csv')
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
    toast.success('Plantilla CSV descargada')
  }

  const handleCsvFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setImportFileName(file.name)
    setErroresImportacion([])
    setLeyendoArchivo(true)
    try {
      const parsed = await leerArchivoInventario(file)
      setImportRows(parsed.rows)
      setImportErrors(parsed.errors)
    } finally {
      setLeyendoArchivo(false)
    }
  }

  // La importación va del navegador a Supabase (4 productos a la vez), sin pasar
  // por funciones de Vercel. Volver a importar el mismo archivo no duplica nada.
  const handleConfirmImport = async () => {
    if (importRows.length === 0 || importingCsv) return
    setImportingCsv(true)
    setErroresImportacion([])
    setProgresoImportacion({ hechos: 0, total: importRows.length })
    try {
      const res = await importarInventarioNavegador(importRows, {
        drogueriaId,
        alAvanzar: (hechos, total) => setProgresoImportacion({ hechos, total }),
      })
      if (res.importados > 0) refrescar()
      if (res.sinConexion) {
        toast.error(
          `Se perdió la conexión: se cargaron ${res.importados} de ${importRows.length}. Vuelve a importar el archivo cuando haya internet; los ya cargados no se duplican.`
        )
      } else if (res.fallidos === 0) {
        toast.success(`Importación completada: ${res.importados} productos cargados`)
        setIsImportModalOpen(false)
        setImportRows([])
        setImportErrors([])
        setImportFileName('')
      } else {
        toast.error(`Se cargaron ${res.importados} productos; ${res.fallidos} tienen errores (revisa la lista).`)
      }
      setErroresImportacion(res.errores)
    } catch {
      toast.error('Error de conexión al importar. Vuelve a intentarlo.')
    } finally {
      setImportingCsv(false)
      setProgresoImportacion(null)
    }
  }

  const handleExport = () => {
    const headers = ['CODIGO', 'PRODUCTO', 'LABORATORIO', 'SECCION', 'UBICACION', 'LOTE', 'INVIMA', 'VENCIMIENTO', 'STOCK_CAJAS', 'VALOR_COMPRA_TOTAL', 'VALOR_VENTA_ESTIMADO', 'MARGEN_%']

    const csvRows = [
      "sep=;",
      headers.join(";"),
      ...filteredData.map(item => {
        const ventaTotal = calculatePV(item.precio_caja || 0, item.margen_caja || 0) * (item.cajas || 0)
        const costoTotal = (item.precio_caja || 0) * (item.cajas || 0)
        return [
          item.codigo || 'N/A',
          `"${item.nombre_producto || 'N/A'}"`,
          `"${item.laboratorio || 'N/A'}"`,
          `"${item.seccion || 'N/A'}"`,
          `"${item.ubicacion || 'N/A'}"`,
          item.lote || 'N/A',
          item.registro_invima || 'N/A',
          item.fecha_vencimiento || 'N/A',
          item.cajas || 0,
          costoTotal.toFixed(2).replace('.', ','),
          ventaTotal.toFixed(2).replace('.', ','),
          item.margen_caja || 0
        ].join(";")
      })
    ]

    const csvContent = "\uFEFF" + csvRows.join("\n")
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
    const link = document.createElement("a")
    const url = URL.createObjectURL(blob)

    link.setAttribute("href", url)
    link.setAttribute("download", `auditoria_techpharmacy_${format(new Date(), 'yyyyMMdd_HHmm')}.csv`)
    link.style.visibility = 'hidden'
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)

    toast.success('Auditoría exportada para Excel')
  }

  const selectProduct = (item: any) => {
    setFormData({
      ...formData,
      id: item.inventario_id,
      producto_id: item.producto_id,
      codigo: item.codigo,
      nombre: item.nombre_producto,
      principio_activo: item.principio_activo || '',
      laboratorio_id: item.laboratorio_id || '',
      fecha_vencimiento: item.fecha_vencimiento || '',
      cajas: item.cajas || 0,
      blisters: item.blisters || 0,
      unidades: item.unidades || 0,
      precio_caja: item.precio_caja || 0,
      porcentaje_ganancia: item.margen_caja || item.porcentaje_ganancia || 20,
      margen_blister: item.margen_blister || 20,
      margen_unidad: item.margen_unidad || 30,
      blisters_por_caja: item.blisters_por_caja !== undefined ? item.blisters_por_caja : 1,
      unidades_por_blister: item.unidades_por_blister !== undefined ? item.unidades_por_blister : 1,
      lote: item.lote || '',
      registro_invima: item.registro_invima || '',
      seccion: item.seccion || '',
      ubicacion: item.ubicacion || '',
      stock_minimo: item.stock_minimo || 2,
      requiere_formula: Boolean(item.requiere_formula),
      iva_porcentaje: ([0, 5, 19].includes(Number(item.iva_porcentaje))
        ? Number(item.iva_porcentaje)
        : 0) as 0 | 5 | 19,
    })
    setEsProductoUnico(false)
    toast.success('Producto cargado con éxito')
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    try {
      const result = await upsertInventario(formData)
      if (result.success) {
        toast.success('Inventario guardado con éxito')
        setIsModalOpen(false)
        refrescar()
      } else {
        toast.error(result.error || 'Error al guardar')
      }
    } catch (error) {
      toast.error('Error de conexión')
    } finally {
      setLoading(false)
    }
  }

  const [realHistory, setRealHistory] = useState<any[]>([])
  const openHistory = async (item: any) => {
    setHistoryProduct(item)
    setShowHistory(true)
    const logs = await getAuditoria(item.inventario_id)
    setRealHistory(logs)
  }

  const handleInputChange = (field: string, value: any) => {
    setFormData(prev => ({ ...prev, [field]: value }))
  }

  const handleAddLab = async () => {
    if (!newLabName) return
    try {
      const result = await createLaboratorio(newLabName)
      if (result.success) {
        const lab = result.data
        if (lab && lab.id) {
          if (!localLabs.find(l => l.id === lab.id)) {
            setLocalLabs([...localLabs, lab])
          }
          setFormData({ ...formData, laboratorio_id: lab.id })
          setIsAddingLab(false)
          setNewLabName('')
          toast.success('Laboratorio seleccionado/creado')
        }
      } else {
        toast.error(result.error || 'Error al crear laboratorio')
      }
    } catch (error) {
      toast.error('Error de conexión al crear laboratorio')
    }
  }

  // --- HELPER DE SEMÁFORO ---
  const getExpirationStatus = (dateStr: string) => {
    if (!dateStr) return { color: 'bg-slate-200', text: 'Sin fecha' }
    const date = parseISO(dateStr)
    const today = new Date()
    const months3 = addDays(today, 90)
    const months6 = addDays(today, 180)

    if (isBefore(date, today)) return { color: 'bg-rose-600 animate-pulse', text: 'VENCIDO' }
    if (isBefore(date, months3)) return { color: 'bg-rose-500', text: 'CRÍTICO' }
    if (isBefore(date, months6)) return { color: 'bg-amber-500', text: 'ALERTA' }
    return { color: 'bg-emerald-500', text: 'SEGURO' }
  }

  return (
    <div className="animate-in fade-in duration-1000 space-y-10 pb-20">
      {/* SEMÁFORO DE SALUD Y BI (Cards) */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-5 gap-4 lg:gap-6">
        {[
          { label: 'VALOR DEL STOCK', val: formatCurrency(stats.inventoryValue), icon: TrendingUp, color: 'text-blue-600', bg: 'bg-blue-50', filter: 'todos', sub: 'Capital Activo' },
          { label: 'MARGEN ESPERADO', val: formatCurrency(stats.estimatedProfit), icon: Gem, color: 'text-emerald-600', bg: 'bg-emerald-50', filter: 'todos', sub: 'Ganancia Proyectada' },
          { label: 'STOCK BAJO', val: stats.lowStock, icon: AlertCircle, color: 'text-rose-600', bg: 'bg-rose-50', filter: 'stock_bajo', sub: 'Requiere Pedido' },
          { label: 'VENCIMIENTO', val: stats.expiringSoon, icon: AlertCircle, color: 'text-amber-600', bg: 'bg-amber-50', filter: 'vencimiento', sub: 'Revisión Inmediata' },
          { label: 'STOCK MUERTO', val: stats.deadStock, icon: Activity, color: 'text-slate-600', bg: 'bg-slate-50', filter: 'dead_stock', sub: '10 Días Inactivo' },
        ].map((item, i) => (
          <button
            key={i}
            onClick={() => {
              setFilterType(filterType === item.filter ? 'todos' : item.filter)
              setCurrentPage(1)
            }}
            className={`text-left p-5 lg:p-6 rounded-[2rem] lg:rounded-[2.5rem] border transition-all relative group h-full flex flex-col justify-between ${filterType === item.filter && item.filter !== 'todos' ? 'border-indigo-500 ring-[8px] ring-indigo-500/5 bg-white shadow-xl' : 'bg-white border-slate-100 hover:shadow-xl hover:-translate-y-1'}`}
          >
            <div className="flex flex-col items-start gap-4 mb-6 w-full">
              <div className="flex items-center gap-3 w-full">
                <div className={`p-3 lg:p-4 rounded-xl lg:rounded-2xl shrink-0 ${item.bg} group-hover:scale-105 transition-transform shadow-sm`}>
                  <item.icon className={`w-5 h-5 lg:w-6 lg:h-6 ${item.color}`} />
                </div>
                <p className="text-slate-500 text-xs lg:text-xs font-bold uppercase tracking-wider leading-tight flex-1 break-words">{item.label}</p>
              </div>
              <div className="w-full">
                <h3 className="text-2xl lg:text-3xl font-black text-slate-900 tracking-tighter break-words" title={item.val.toString()}>{item.val}</h3>
              </div>
            </div>
            <div className="flex items-center justify-between w-full mt-auto gap-2">
              <span className="text-xs lg:text-xs font-bold text-slate-500 uppercase bg-slate-50 px-3 py-2 rounded-lg border border-slate-100 flex-1 whitespace-normal text-left leading-tight break-words">{item.sub}</span>
              <div className={`w-2 h-2 shrink-0 rounded-full ${item.color.replace('text', 'bg')} animate-pulse`} />
            </div>
          </button>
        ))}
      </div>

      {filterType !== 'todos' && (
        <div className="flex items-center justify-between bg-indigo-50 border border-indigo-100 px-6 py-3 rounded-2xl animate-in fade-in duration-200">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-indigo-600 animate-ping" />
            <p className="text-xs font-bold text-indigo-900">
              Filtro activo: <span className="uppercase font-black text-indigo-700">{filterType.replace('_', ' ')}</span> ({filteredData.length} resultados)
            </p>
          </div>
          <button
            onClick={() => {
              setFilterType('todos')
              setCurrentPage(1)
            }}
            className="text-xs font-black text-indigo-600 hover:text-indigo-800 bg-white px-3 py-1.5 rounded-xl border border-indigo-200 shadow-sm transition-all active:scale-95"
          >
            Quitar Filtro ✕
          </button>
        </div>
      )}

      {/* BARRA DE ACCIÓN SUPREMA */}
      <div className="relative bg-white p-4 lg:p-6 rounded-[2rem] lg:rounded-[3rem] border border-slate-100 shadow-xl flex flex-col xl:flex-row gap-4 lg:gap-6 items-center">
        <div className="relative flex-1 group w-full">
          <Search className="absolute left-6 lg:left-8 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-indigo-600 w-5 h-5 lg:w-6 lg:h-6 transition-colors" />
          <input
            type="text"
            placeholder="Escanear código de barras o buscar medicamento/sección..."
            className="w-full pl-14 lg:pl-20 pr-6 lg:pr-10 py-4 lg:py-6 bg-slate-50 border-none rounded-[2rem] lg:rounded-[2.5rem] text-base lg:text-lg font-bold focus:bg-white focus:ring-[10px] lg:focus:ring-[15px] focus:ring-indigo-600/5 transition-all outline-none shadow-inner"
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value)
              setCurrentPage(1)
            }}
          />
        </div>
        <div className="flex flex-col sm:flex-row gap-3 lg:gap-4 w-full xl:w-auto">
          <button
            onClick={() => {
              setImportRows([])
              setImportErrors([])
              setImportFileName('')
              setErroresImportacion([])
              setIsImportModalOpen(true)
            }}
            className="w-full sm:w-auto justify-center px-6 py-4 lg:py-6 bg-emerald-50 border-2 border-emerald-200 rounded-[2rem] lg:rounded-[2.5rem] text-sm font-black text-emerald-700 flex items-center gap-2 hover:bg-emerald-100 transition-all active:scale-95 shadow-sm whitespace-nowrap"
          >
            <Upload className="w-4 h-4 lg:w-5 lg:h-5" /> Importar Excel
          </button>
          <button onClick={handleExport} className="w-full sm:w-auto justify-center px-6 lg:px-10 py-4 lg:py-6 bg-white border-2 border-slate-100 rounded-[2rem] lg:rounded-[2.5rem] text-sm font-black text-slate-600 flex items-center gap-2 lg:gap-3 hover:border-indigo-600 hover:text-indigo-600 transition-all active:scale-95 shadow-sm">
            <FileText className="w-4 h-4 lg:w-5 lg:h-5" /> Exportar inventario
          </button>
          <button

            onClick={() => {
              setFormData({
                id: '', producto_id: '', codigo: '', nombre: '', principio_activo: '', laboratorio_id: '',
                fecha_vencimiento: '', cajas: 0, blisters: 0, unidades: 0,
                blisters_por_caja: 1, unidades_por_blister: 1,
                precio_caja: 0, precio_blister: 0, precio_unidad: 0,
                porcentaje_ganancia: 20, margen_blister: 20, margen_unidad: 30,
                lote: '', registro_invima: '', seccion: '', ubicacion: '', stock_minimo: 2, requiere_formula: false, iva_porcentaje: 0
              })
              setEsProductoUnico(false)
              setIsModalOpen(true)
            }}
            className="w-full sm:w-auto justify-center bg-indigo-600 text-white px-8 lg:px-12 py-4 lg:py-6 rounded-[2rem] lg:rounded-[2.5rem] text-sm font-black flex items-center gap-2 lg:gap-4 hover:bg-indigo-700 hover:shadow-2xl hover:shadow-indigo-200 transition-all active:scale-95 whitespace-nowrap"
          >
            <Plus className="w-5 h-5 lg:w-6 lg:h-6" /> Agregar producto
          </button>
        </div>
      </div>

      {/* TABLA DE ALTA DENSIDAD SUPREME */}
      <div className="bg-white rounded-[3rem] border border-slate-100 shadow-[0_40px_80px_-15px_rgba(0,0,0,0.08)] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-100">
                <th className="px-8 py-5 text-left text-xs font-black text-slate-500 uppercase tracking-widest">Medicamento / Legal</th>
                <th className="px-4 py-5 text-center text-xs font-black text-slate-500 uppercase tracking-widest">Sección</th>
                <th className="px-4 py-5 text-center text-xs font-black text-slate-500 uppercase tracking-widest">Vencimiento</th>
                <th className="px-4 py-5 text-center text-xs font-black text-slate-500 uppercase tracking-widest">Stock (C/B/U)</th>
                <th className="px-4 py-5 text-center text-xs font-black text-slate-500 uppercase tracking-widest">Venta (PVP)</th>
                <th className="px-8 py-5 text-right text-xs font-black text-slate-500 uppercase tracking-widest">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {paginatedData.map((item) => {
                const pvCaja = calculatePV(item.precio_caja || 0, item.margen_caja || 0)
                const pvBlister = calculatePV(item.precio_blister || 0, item.margen_blister || 0)
                const pvUnidad = calculatePV(item.precio_unidad || 0, item.margen_unidad || 0)

                const expStatus = getExpirationStatus(item.fecha_vencimiento || '')
                const isCritical = (item.cajas || 0) <= 2

                return (
                  <tr key={item.inventario_id} className="hover:bg-slate-50/80 transition-all group">
                    <td className="px-8 py-4">
                      <div className="flex items-center gap-4">
                        <div className={`w-12 h-12 rounded-2xl flex items-center justify-center transition-all bg-slate-100 text-slate-500 group-hover:bg-white group-hover:shadow-lg`}>
                          <Package className="w-6 h-6" />
                        </div>
                        <div className="flex flex-col min-w-0">
                          <div className="flex items-center gap-2">
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-black text-slate-900 uppercase truncate max-w-[200px] leading-tight group-hover:text-indigo-600" title={item.nombre_producto || undefined}>{item.nombre_producto}</span>
                              {item.requiere_formula && (
                                <span className="text-xs font-black text-rose-700 bg-rose-50 px-1.5 py-0.5 rounded border border-rose-200 uppercase">Rx</span>
                              )}
                              <span className="text-xs font-bold text-slate-500 bg-slate-50 px-2 py-0.5 rounded border border-slate-100">{item.codigo}</span>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 mt-1 flex-wrap">
                            <span className="text-xs font-black text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-lg border border-indigo-100">{item.laboratorio || 'S.L'}</span>
                            <span className="text-xs font-black text-white bg-slate-900 px-2 py-0.5 rounded-lg">Lote: {item.lote || 'N/A'}</span>
                            {(item.lotes_activos?.length || 0) > 1 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setLotesModalProduct(item)
                                  setConfirmingBajaLoteId(null)
                                }}
                                className="text-xs font-black text-emerald-700 bg-emerald-50 hover:bg-emerald-100 px-2 py-0.5 rounded-lg border border-emerald-200 transition-colors"
                              >
                                {item.lotes_activos!.length} Lotes (FEFO)
                              </button>
                            )}
                            {item.todo_vencido ? (
                              <span className="text-xs font-black text-rose-700 bg-rose-50 px-2 py-0.5 rounded-lg border border-rose-200 uppercase">
                                Bloqueado POS
                              </span>
                            ) : item.tiene_stock_vencido ? (
                              <span className="text-xs font-black text-amber-700 bg-amber-50 px-2 py-0.5 rounded-lg border border-amber-200">
                                Lote vencido retenido
                              </span>
                            ) : null}
                            <span className="text-xs font-bold text-slate-500 truncate max-w-[80px]">INVIMA: {item.registro_invima || 'N/A'}</span>
                          </div>
                        </div>
                      </div>
                    </td>

                    <td className="px-4 py-4 text-center">
                      <div className="flex flex-col items-center gap-1">
                        <span className="text-xs font-black text-indigo-600 bg-indigo-50 px-3 py-1 rounded-full border border-indigo-100 uppercase">{item.seccion || 'General'}</span>
                        {item.ubicacion && <span className="text-xs font-bold text-slate-500 uppercase tracking-tighter">{item.ubicacion}</span>}
                      </div>
                    </td>

                    <td className="px-4 py-4 text-center">
                      <div className="flex flex-col items-center gap-1">
                        <div className={`w-3 h-3 rounded-full ${expStatus.color}`} />
                        <span className="text-xs font-black text-slate-900 whitespace-nowrap">{item.fecha_vencimiento ? format(parseISO(item.fecha_vencimiento), 'dd MMM yyyy', { locale: es }) : 'Sin fecha'}</span>
                      </div>
                    </td>

                    <td className="px-4 py-4 text-center">
                      <div className={`inline-flex items-center gap-3 px-4 py-2 rounded-2xl border font-black text-xs ${isCritical ? 'bg-rose-50 border-rose-100 text-rose-600' : 'bg-slate-50 border-slate-100 text-slate-700'}`}>
                        <div className="flex flex-col items-center"><span className="text-xs text-slate-500">C</span>{item.cajas}</div>
                        <div className="w-px h-4 bg-slate-200" />
                        <div className="flex flex-col items-center"><span className="text-xs text-slate-500">B</span>{item.blisters}</div>
                        <div className="w-px h-4 bg-slate-200" />
                        <div className="flex flex-col items-center"><span className="text-xs text-slate-500">U</span>{item.unidades}</div>
                      </div>
                    </td>

                    <td className="px-4 py-4">
                      <div className="flex justify-center gap-4 text-sm font-black">
                        <div className="flex flex-col items-center text-emerald-700"><span className="text-xs font-bold text-slate-500">Caja</span>${pvCaja.toLocaleString('es-CO')}</div>
                        <div className="flex flex-col items-center text-emerald-700"><span className="text-xs font-bold text-slate-500">Sobre</span>${pvBlister.toLocaleString('es-CO')}</div>
                        <div className="flex flex-col items-center text-emerald-700"><span className="text-xs font-bold text-slate-500">Unidad</span>${pvUnidad.toLocaleString('es-CO')}</div>
                      </div>
                    </td>

                    <td className="px-8 py-4 text-right">
                      <div className="flex justify-end gap-2 opacity-100 md:opacity-75 md:group-hover:opacity-100 transition-opacity">
                        <button
                          onClick={() => {
                            setLotesModalProduct(item)
                            setConfirmingBajaLoteId(null)
                          }}
                          aria-label="Ver lotes y vencimientos"
                          title="Ver lotes y dar de baja"
                          className="w-8 h-8 flex items-center justify-center bg-white hover:bg-emerald-600 hover:text-white rounded-xl border border-slate-200 transition-all shadow-sm"
                        >
                          <Layers className="w-4 h-4" />
                        </button>
                        <button onClick={() => openHistory(item)} aria-label="Ver historial" title="Historial de auditoría" className="w-8 h-8 flex items-center justify-center bg-white hover:bg-amber-500 hover:text-white rounded-xl border border-slate-200 transition-all shadow-sm"><History className="w-4 h-4" /></button>
                        <button onClick={() => { selectProduct(item); setIsModalOpen(true); }} aria-label="Editar producto" title="Editar producto" className="w-8 h-8 flex items-center justify-center bg-white hover:bg-slate-900 hover:text-white rounded-xl border border-slate-200 transition-all shadow-sm"><Edit3 className="w-4 h-4" /></button>
                      </div>
                    </td>
                  </tr>
                )
              })}
              {paginatedData.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-8 py-12 text-center text-slate-500 font-bold">
                    No se encontraron productos con los filtros actuales.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {filteredData.length > 0 && (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 px-6 lg:px-8 py-4 bg-slate-50/70 border-t border-slate-100">
            <p className="text-xs font-bold text-slate-500">
              Mostrando <span className="text-slate-900">{(currentPage - 1) * itemsPerPage + 1}</span>–
              <span className="text-slate-900">{Math.min(currentPage * itemsPerPage, filteredData.length)}</span> de{' '}
              <span className="text-slate-900">{filteredData.length}</span> productos
            </p>
            {totalPages > 1 && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage === 1}
                  className="px-3 py-1.5 rounded-xl text-xs font-bold bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  Anterior
                </button>
                <span className="text-xs font-black text-slate-700 px-2">
                  Página {currentPage} de {totalPages}
                </span>
                <button
                  type="button"
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  disabled={currentPage >= totalPages}
                  className="px-3 py-1.5 rounded-xl text-xs font-bold bg-white border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  Siguiente
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* TERMINAL DE ABASTECIMIENTO ROBUSTA (Sidebar XXL) */}
      {isModalOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-end bg-slate-900/60 backdrop-blur-sm p-4 sm:p-6 animate-in fade-in duration-300">
          <div className="bg-white w-full max-w-3xl h-[calc(100vh-2rem)] sm:h-[calc(100vh-3rem)] rounded-2xl shadow-2xl flex flex-col animate-in slide-in-from-right duration-500 overflow-hidden relative border border-slate-200">

            <div className="p-6 border-b border-slate-100 flex justify-between items-center bg-white">
              <div>
                <h2 className="text-xl font-semibold text-slate-800 uppercase tracking-wide">{formData.id ? 'Editar Producto' : 'Nuevo Ingreso'}</h2>
                <p className="text-indigo-600 text-xs font-medium uppercase tracking-wider mt-1 flex items-center gap-1"><Package className="w-4 h-4" /> Gestión de Existencias</p>
                <p className="text-xs text-slate-500 font-semibold mt-2">* Campos obligatorios</p>
              </div>
              <button onClick={() => setIsModalOpen(false)} className="w-10 h-10 bg-slate-50 hover:bg-rose-50 hover:text-rose-600 flex items-center justify-center rounded-lg transition-colors shadow-sm border border-slate-200">
                <Plus className="w-6 h-6 rotate-45" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 sm:p-8 space-y-6 custom-scrollbar">
              <form id="matrix-form" onSubmit={handleSubmit} className="space-y-8">

                {/* Identificación */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                  <div className="col-span-1 space-y-2">
                    <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide">Código <span className="text-rose-500">*</span></label>
                    <input
                      type="text"
                      placeholder="ID..."
                      className="w-full p-3 bg-white border border-slate-300 rounded-lg text-sm font-medium focus:ring-2 focus:ring-indigo-600/20 focus:border-indigo-600 outline-none transition-all shadow-sm"
                      value={formData.codigo}
                      required
                      onChange={(e) => {
                        const val = e.target.value
                        handleInputChange('codigo', val)
                        // Buscar producto por código automáticamente
                        const found = initialData.find(p => p.codigo === val)
                        if (found) {
                          setFormData(prev => ({
                            ...prev,
                            producto_id: found.producto_id || '',
                            nombre: found.nombre_producto || '',
                            laboratorio_id: found.laboratorio_id || '',
                            seccion: found.seccion || ''
                          }))
                        }
                      }}
                    />
                  </div>
                  <div className="col-span-1 md:col-span-2 space-y-2">
                    <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide">Nombre del Medicamento <span className="text-rose-500">*</span></label>
                    <input
                      type="text"
                      placeholder="Escribir nombre..."
                      className="w-full p-3 bg-white border border-slate-300 rounded-lg text-sm font-medium focus:ring-2 focus:ring-indigo-600/20 focus:border-indigo-600 outline-none transition-all shadow-sm"
                      value={formData.nombre}
                      onChange={(e) => handleInputChange('nombre', e.target.value)}
                      required
                    />
                  </div>
                  <div className="col-span-1 md:col-span-3 space-y-2 pt-2 border-t border-slate-100">
                    <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide">Principio Activo (Molécula)</label>
                    <input
                      type="text"
                      placeholder="Ej. Acetaminofén, Ibuprofeno..."
                      className="w-full p-3 bg-white border border-slate-300 rounded-lg text-sm font-medium focus:ring-2 focus:ring-indigo-600/20 focus:border-indigo-600 outline-none transition-all shadow-sm"
                      value={formData.principio_activo ?? ''}
                      onChange={(e) => handleInputChange('principio_activo', e.target.value)}
                    />
                    <p className="text-xs font-medium text-slate-500 italic mt-1">Corresponde a la molécula principal (ej. Acetaminofén) para diferenciar del nombre de marca (Dolex).</p>
                  </div>
                  <div className="col-span-1 md:col-span-3 pt-1 grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                    <label className="inline-flex items-center gap-3 px-4 py-3 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer hover:bg-slate-100 transition-colors">
                      <input
                        type="checkbox"
                        checked={Boolean(formData.requiere_formula)}
                        onChange={(e) => handleInputChange('requiere_formula', e.target.checked)}
                        className="w-4 h-4 accent-rose-600"
                      />
                      <div>
                        <span className="text-xs font-black text-slate-800 uppercase block">
                          Requiere Fórmula Médica / Medicamento Controlado (Rx)
                        </span>
                        <span className="text-xs font-medium text-slate-500">
                          Mostrará alerta preventiva al vendedor en el punto de venta antes de facturar.
                        </span>
                      </div>
                    </label>
                    <label className="px-4 py-3 rounded-xl border border-slate-200 bg-slate-50">
                      <span className="text-xs font-black text-slate-800 uppercase block mb-2">
                        Tarifa de IVA del producto
                      </span>
                      <select
                        value={Number(formData.iva_porcentaje || 0)}
                        onChange={(e) => handleInputChange('iva_porcentaje', Number(e.target.value))}
                        className="w-full p-2.5 bg-white border border-slate-300 rounded-lg text-sm font-bold outline-none focus:border-indigo-600"
                      >
                        <option value={0}>0% — Excluido / exento</option>
                        <option value={5}>5%</option>
                        <option value={19}>19%</option>
                      </select>
                      <span className="text-xs font-medium text-slate-500 mt-1 block">
                        Confirma la tarifa con el responsable contable de la droguería.
                      </span>
                    </label>
                  </div>
                </div>

                {/* Sección y Laboratorio */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="space-y-2">
                    <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide flex justify-between items-center">
                      <span>Laboratorio <span className="text-rose-500">*</span></span>
                      {!isAddingLab && (
                        <button type="button" onClick={() => setIsAddingLab(true)} className="text-indigo-600 hover:underline">+ Nuevo</button>
                      )}
                    </label>
                    {isAddingLab ? (
                      <div className="flex gap-2">
                        <input type="text" className="flex-1 p-3 bg-white border border-slate-300 rounded-lg text-sm font-medium focus:ring-2 focus:ring-indigo-600/20 focus:border-indigo-600 outline-none transition-all shadow-sm" value={newLabName} onChange={e => setNewLabName(e.target.value)} placeholder="Nombre..." />
                        <button type="button" onClick={handleAddLab} className="p-3 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 transition-colors shadow-sm"><Check className="w-4 h-4" /></button>
                        <button type="button" onClick={() => setIsAddingLab(false)} className="p-3 bg-slate-100 text-slate-600 rounded-lg hover:bg-slate-200 transition-colors shadow-sm"><Plus className="w-4 h-4 rotate-45" /></button>
                      </div>
                    ) : (
                      <select required className="w-full p-3 bg-white border border-slate-300 rounded-lg text-sm font-medium focus:ring-2 focus:ring-indigo-600/20 focus:border-indigo-600 outline-none transition-all shadow-sm" value={formData.laboratorio_id} onChange={e => handleInputChange('laboratorio_id', e.target.value)}>
                        <option value="">Seleccionar Laboratorio...</option>
                        {localLabs.map(l => <option key={l.id} value={l.id}>{l.nombre}</option>)}
                      </select>
                    )}
                  </div>
                  <div className="space-y-2">
                    <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide">Sección / Categoría <span className="text-rose-500">*</span></label>
                    <select required className="w-full p-3 bg-white border border-slate-300 rounded-lg text-sm font-medium focus:ring-2 focus:ring-indigo-600/20 focus:border-indigo-600 outline-none transition-all shadow-sm" value={formData.seccion ?? ''} onChange={e => handleInputChange('seccion', e.target.value)}>
                      <option value="">Seleccionar Sección...</option>
                      {SECCIONES.map(s => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                  <div className="space-y-2">
                    <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide">Lote No.</label>
                    <input type="text" className="w-full p-3 bg-white border border-slate-300 rounded-lg text-sm font-medium focus:ring-2 focus:ring-indigo-600/20 focus:border-indigo-600 outline-none transition-all shadow-sm" value={formData.lote ?? ''} onChange={e => handleInputChange('lote', e.target.value)} placeholder="Ej: L9082..." />
                  </div>
                  <div className="space-y-2">
                    <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide">Reg. INVIMA</label>
                    <input type="text" className="w-full p-3 bg-white border border-slate-300 rounded-lg text-sm font-medium focus:ring-2 focus:ring-indigo-600/20 focus:border-indigo-600 outline-none transition-all shadow-sm" value={formData.registro_invima ?? ''} onChange={e => handleInputChange('registro_invima', e.target.value)} placeholder="Ej: 2023M..." />
                  </div>
                  <div className="space-y-2">
                    <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide">Vencimiento <span className="text-rose-500">*</span></label>
                    <input type="date" required className="w-full p-3 bg-white border border-slate-300 rounded-lg text-sm font-medium focus:ring-2 focus:ring-indigo-600/20 focus:border-indigo-600 outline-none transition-all shadow-sm" value={formData.fecha_vencimiento ?? ''} onChange={e => handleInputChange('fecha_vencimiento', e.target.value)} />
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-semibold text-slate-600 uppercase tracking-wide">Ubicación Detallada (Módulo/Estante)</label>
                  <input type="text" className="w-full p-3 bg-white border border-slate-300 rounded-lg text-sm font-medium focus:ring-2 focus:ring-indigo-600/20 focus:border-indigo-600 outline-none transition-all shadow-sm" value={formData.ubicacion ?? ''} onChange={e => handleInputChange('ubicacion', e.target.value)} placeholder="Ej: Módulo A - Fila 2" />
                </div>

                <div className="flex items-center gap-3 bg-indigo-50 p-4 rounded-xl border border-indigo-100">
                  <input type="checkbox" id="esProductoUnico" className="w-5 h-5 rounded text-indigo-600 focus:ring-indigo-500 border-indigo-300 cursor-pointer" checked={esProductoUnico} onChange={(e) => {
                    setEsProductoUnico(e.target.checked);
                    if (e.target.checked) {
                      setFormData(prev => ({ ...prev, blisters_por_caja: 1, unidades_por_blister: 1, blisters: 0, unidades: 0 }));
                    }
                  }} />
                  <label htmlFor="esProductoUnico" className="text-sm font-semibold text-indigo-900 cursor-pointer">
                    Es un producto único / No trae blísters (Ej. Jarabe, Shampoo)
                  </label>
                </div>

                {/* Matriz de Conversión */}
                {!esProductoUnico && (
                  <div className="bg-slate-50 p-6 rounded-xl border border-slate-200 space-y-4">
                    <div className="flex items-center gap-2 text-slate-700 font-semibold uppercase text-xs tracking-wide"><Calculator className="w-4 h-4" /> Matriz de Empaque</div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                      <NumericInput
                        label="Blísters por Caja"
                        min={0}
                        value={formData.blisters_por_caja}
                        onChange={(v: number) => setFormData({ ...formData, blisters_por_caja: v })}
                      />
                      <NumericInput
                        label="Unidades por Blíster"
                        min={0}
                        value={formData.unidades_por_blister}
                        onChange={(v: number) => setFormData({ ...formData, unidades_por_blister: v })}
                      />
                    </div>
                  </div>
                )}

                {/* Existencias */}
                <div className="bg-slate-50 p-6 rounded-xl border border-slate-200 space-y-4">
                  <p className="text-xs font-semibold text-slate-700 uppercase tracking-wide flex items-center gap-2"><Package className="w-4 h-4" /> Conteo Físico</p>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                    {[{ l: esProductoUnico ? 'Cantidad Total' : 'Cajas', k: 'cajas' },
                    ...(!esProductoUnico ? [{ l: 'Blísters', k: 'blisters' }, { l: 'Unidades', k: 'unidades' }] : [])
                    ].map((x, i) => (
                      <NumericInput
                        key={i}
                        label={x.l}
                        value={(formData as any)[x.k]}
                        min={0}
                        onChange={(v: number) => setFormData({ ...formData, [x.k]: v })}
                      />
                    ))}
                  </div>

                  <div className="pt-4 mt-4 border-t border-slate-200">
                    <div className="md:w-1/3 space-y-2">
                      <NumericInput
                        min={0}
                        value={formData.stock_minimo}
                        onChange={(v: number) => setFormData({ ...formData, stock_minimo: v })}
                        inputClass="w-full p-3 bg-amber-50/30 border border-amber-200 rounded-lg text-sm font-medium focus:ring-2 focus:ring-amber-600/20 focus:border-amber-600 outline-none transition-all shadow-sm"
                      >
                        <label className="text-xs font-bold text-amber-600 uppercase flex items-center gap-2 mb-2">
                          <AlertCircle className="w-4 h-4" /> Stock Mínimo (Alerta)
                        </label>
                      </NumericInput>
                      <p className="text-xs text-slate-500 font-medium leading-tight mt-1">El sistema generará una alerta en rojo cuando el inventario caiga a este número de cajas/unidades.</p>
                    </div>
                  </div>
                </div>

                {/* Precios */}
                <div className="bg-slate-50 p-6 rounded-xl border border-slate-200 space-y-6">
                  <div className="space-y-2">
                    <label htmlFor="costo-adquisicion" className="text-sm font-semibold text-slate-700 block">
                      {esProductoUnico ? "Costo Adquisición" : "Costo Adquisición (Caja) *"}
                    </label>
                    <div className="relative">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 font-bold">$</span>
                      <CampoPesos
                        id="costo-adquisicion"
                        decimales
                        required
                        className="w-full p-3 pl-7 bg-white border border-slate-300 rounded-lg text-base font-medium focus:ring-2 focus:ring-indigo-600/20 focus:border-indigo-600 outline-none transition-all shadow-sm"
                        valor={formData.precio_caja}
                        alCambiar={(v) => setFormData({ ...formData, precio_caja: v ?? 0 })}
                      />
                    </div>
                  </div>

                  <div className={`grid grid-cols-1 md:grid-cols-${esProductoUnico ? '1' : '3'} gap-6`}>
                    {[
                      { l: esProductoUnico ? 'PVP Final' : 'PVP Caja', v: formData.precio_caja, m: formData.porcentaje_ganancia, mk: 'porcentaje_ganancia' },
                      ...(!esProductoUnico ? [
                        { l: 'PVP Blíster', v: formData.precio_blister, m: formData.margen_blister, mk: 'margen_blister' },
                        { l: 'PVP Unidad', v: formData.precio_unidad, m: formData.margen_unidad, mk: 'margen_unidad' }
                      ] : [])
                    ].map((x, i) => (
                      <PVPInput
                        key={i}
                        label={x.l}
                        cost={x.v}
                        margin={x.m}
                        marginKey={x.mk}
                        setFormData={setFormData}
                        calculatePV={calculatePV}
                      />
                    ))}
                  </div>

                  <div className={`grid grid-cols-1 md:grid-cols-${esProductoUnico ? '1' : '3'} gap-6`}>
                    {[
                      { l: esProductoUnico ? 'Margen de Ganancia %' : 'Margen Caja %', k: 'porcentaje_ganancia' },
                      ...(!esProductoUnico ? [
                        { l: 'Margen Blíster %', k: 'margen_blister' },
                        { l: 'Margen Unidad %', k: 'margen_unidad' }
                      ] : [])
                    ].map((x, i) => (
                      <div key={i} className="flex items-center gap-3 bg-white p-3 rounded-lg border border-slate-200">
                        <button type="button" onClick={() => setFormData({ ...formData, [x.k]: (Number(formData[x.k as keyof typeof formData] || 0) - 1) })} className="w-8 h-8 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center font-bold transition-colors">-</button>
                        <NumericInput
                          value={Number(formData[x.k as keyof typeof formData] || 0)}
                          step="0.01"
                          onChange={(v: number) => setFormData({ ...formData, [x.k]: v })}
                          inputClass="w-full text-center border-none focus:ring-0 text-sm font-bold text-slate-700 bg-transparent"
                        />
                        <button type="button" onClick={() => setFormData({ ...formData, [x.k]: (Number(formData[x.k as keyof typeof formData] || 0) + 1) })} className="w-8 h-8 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center font-bold transition-colors">+</button>
                      </div>
                    ))}
                  </div>
                </div>
              </form>
            </div>

            <div className="p-6 bg-slate-50 border-t border-slate-200 flex gap-4 justify-end">
              <button type="button" onClick={() => setIsModalOpen(false)} className="px-6 py-2.5 bg-white border border-slate-300 text-slate-700 rounded-lg font-medium hover:bg-slate-50 transition-colors">
                Cancelar
              </button>
              <button form="matrix-form" disabled={loading} className="px-8 py-2.5 bg-indigo-600 text-white rounded-lg font-medium hover:bg-indigo-700 transition-all shadow-sm flex items-center gap-2 disabled:opacity-50">
                {loading ? 'Procesando...' : 'Guardar Cambios'}
                <Check className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Historial Auditoría */}
      {showHistory && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4 md:p-6 animate-in fade-in">
          <div className="bg-white w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-3xl shadow-2xl p-5 md:p-8 space-y-6 animate-in zoom-in-95 border border-slate-100">
            <div className="flex justify-between items-start border-b border-slate-100 pb-6">
              <div className="flex items-center gap-5">
                <div className="p-4 bg-indigo-50 text-indigo-600 rounded-2xl border border-indigo-100">
                  <History className="w-8 h-8" />
                </div>
                <div>
                  <h2 className="text-2xl md:text-3xl font-bold text-slate-800 tracking-tight">Bitácora de Auditoría</h2>
                  <p className="text-slate-500 text-sm font-medium mt-1">Trazabilidad y control de cambios</p>
                </div>
              </div>
              <button onClick={() => setShowHistory(false)} className="p-3 text-slate-500 bg-slate-50 border border-slate-200 rounded-xl hover:bg-slate-100 hover:text-slate-700 transition-colors">
                <Plus className="w-6 h-6 rotate-45" />
              </button>
            </div>
            <div className="space-y-4 max-h-[55vh] overflow-y-auto pr-2 custom-scrollbar">
              {realHistory.length > 0 ? realHistory.map((log, i) => (
                <div key={i} className="flex gap-6 p-6 bg-slate-50/80 hover:bg-white rounded-2xl border border-slate-200 hover:border-indigo-100 transition-all shadow-sm hover:shadow-md relative overflow-hidden group">
                  <div className={`absolute left-0 top-0 bottom-0 w-1.5 transition-all ${log.accion === 'ENTRADA' ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                  <div className="flex-1 pl-2">
                    <div className="flex justify-between items-start mb-2">
                      <p className="text-xs font-semibold text-slate-500">{format(parseISO(log.created_at), 'dd MMM yyyy, hh:mm a', { locale: es })}</p>
                      <span className={`px-2.5 py-1 rounded-md text-xs font-bold ${log.accion === 'ENTRADA' ? 'bg-emerald-100 text-emerald-700 border border-emerald-200' : 'bg-amber-100 text-amber-700 border border-amber-200'}`}>{log.accion}</span>
                    </div>
                    <p className="text-base font-bold text-slate-700 mb-1">Operador: <span className="font-semibold text-indigo-600">{log.operador ? log.operador.split('@')[0] : 'Sistema'}</span></p>
                    <p className="text-sm text-slate-500 leading-relaxed">{log.detalles}</p>
                  </div>
                </div>
              )) : (
                <div className="text-center py-16 bg-slate-50 rounded-2xl border border-dashed border-slate-300">
                  <Info className="w-12 h-12 text-slate-300 mx-auto mb-4" />
                  <p className="text-slate-500 font-medium">No hay registros de auditoría para este producto.</p>
                </div>
              )}
            </div>
            <div className="pt-4 border-t border-slate-100">
              <button onClick={() => setShowHistory(false)} className="w-full bg-slate-800 hover:bg-slate-900 text-white p-4 rounded-xl text-sm font-bold shadow-md transition-colors flex items-center justify-center gap-2">
                Cerrar Bitácora
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL IMPORTACIÓN MASIVA CSV / EXCEL */}
      {isImportModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl w-full max-w-2xl p-6 md:p-8 shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
              <div>
                <h2 className="text-xl font-black text-slate-900 flex items-center gap-2">
                  <Upload className="w-5 h-5 text-emerald-600" />
                  Importación Masiva de Inventario
                </h2>
                <p className="text-sm text-slate-500 mt-1">
                  Carga o actualiza hasta 2.000 productos con la plantilla de Excel. Si un código ya existe, se
                  actualiza y su stock queda con la cantidad del archivo.
                </p>
              </div>
              <button
                onClick={() => setIsImportModalOpen(false)}
                disabled={importingCsv}
                aria-label="Cerrar"
                className="p-2 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-500 disabled:opacity-40"
              >
                <Plus className="w-5 h-5 rotate-45" />
              </button>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl bg-slate-50 border border-slate-200 p-4">
              <div className="text-sm text-slate-600 space-y-0.5">
                <p className="font-bold text-slate-800">Paso 1: Descarga la plantilla y llénala</p>
                <p>Trae una hoja de instrucciones. Solo código y nombre son obligatorios.</p>
              </div>
              <div className="flex flex-col items-stretch sm:items-end gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleDownloadTemplate}
                  className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-black inline-flex items-center justify-center gap-2 shadow-sm"
                >
                  <Download className="w-4 h-4" />
                  Descargar plantilla Excel
                </button>
                <button
                  type="button"
                  onClick={handleDownloadCsvTemplate}
                  className="text-xs font-bold text-slate-500 hover:text-indigo-600 underline underline-offset-2"
                >
                  o plantilla CSV
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <label htmlFor="archivo-importacion" className="text-sm font-bold text-slate-700 block">
                Paso 2: Selecciona el archivo lleno (.xlsx o .csv)
              </label>
              <input
                id="archivo-importacion"
                type="file"
                accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={handleCsvFileChange}
                disabled={importingCsv}
                className="block w-full text-sm text-slate-600 file:mr-4 file:py-2.5 file:px-4 file:rounded-xl file:border-0 file:text-sm file:font-black file:bg-indigo-50 file:text-indigo-700 hover:file:bg-indigo-100 border border-dashed border-slate-300 rounded-2xl p-3 cursor-pointer"
              />
              {leyendoArchivo && (
                <p className="text-sm font-semibold text-indigo-600 animate-pulse">Revisando el archivo...</p>
              )}
              {importFileName && !leyendoArchivo && (
                <p className="text-sm font-semibold text-slate-500">
                  Archivo: <span className="text-slate-800">{importFileName}</span>
                </p>
              )}
            </div>

            {(importRows.length > 0 || importErrors.length > 0) && (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-2 text-xs font-black">
                  <span className="px-3 py-1 rounded-full bg-emerald-100 text-emerald-700">
                    {importRows.length} productos válidos
                  </span>
                  {importErrors.length > 0 && (
                    <span className="px-3 py-1 rounded-full bg-rose-100 text-rose-700">
                      {importErrors.length} filas con error
                    </span>
                  )}
                </div>

                {importErrors.length > 0 && (
                  <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-700 space-y-1 max-h-28 overflow-y-auto">
                    {importErrors.slice(0, 8).map((err, idx) => (
                      <p key={idx}>
                        <strong>Línea {err.line}:</strong> {err.message}
                      </p>
                    ))}
                  </div>
                )}

                {importRows.length > 0 && (
                  <div className="rounded-2xl border border-slate-200 overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-50 text-xs font-black uppercase text-slate-500">
                        <tr>
                          <th className="px-3 py-2">Código</th>
                          <th className="px-3 py-2">Producto</th>
                          <th className="px-3 py-2">Lab</th>
                          <th className="px-3 py-2">Stock (C/B/U)</th>
                          <th className="px-3 py-2">Costo Caja</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {importRows.slice(0, 5).map((r, idx) => (
                          <tr key={idx}>
                            <td className="px-3 py-2 font-mono">{r.codigo}</td>
                            <td className="px-3 py-2 font-bold text-slate-800">{r.nombre}</td>
                            <td className="px-3 py-2 text-slate-500">{r.laboratorio || '-'}</td>
                            <td className="px-3 py-2">
                              {r.cajas}/{r.blisters}/{r.unidades}
                            </td>
                            <td className="px-3 py-2 font-bold">${r.precio_caja.toLocaleString('es-CO')}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {importRows.length > 5 && (
                      <p className="px-3 py-1.5 text-xs font-semibold text-slate-500 bg-slate-50 border-t border-slate-100">
                        ... y {importRows.length - 5} productos adicionales listos para importar.
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {progresoImportacion && (
              <div className="space-y-1.5" role="status" aria-live="polite">
                <div className="flex justify-between text-sm font-bold text-slate-700">
                  <span>Cargando productos...</span>
                  <span>
                    {progresoImportacion.hechos} de {progresoImportacion.total}
                  </span>
                </div>
                <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 transition-all duration-300"
                    style={{
                      width: `${Math.round((progresoImportacion.hechos / Math.max(1, progresoImportacion.total)) * 100)}%`,
                    }}
                  />
                </div>
                <p className="text-xs text-slate-500">No cierres esta ventana hasta que termine.</p>
              </div>
            )}

            {erroresImportacion.length > 0 && (
              <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-sm text-rose-700 space-y-1 max-h-36 overflow-y-auto">
                <p className="font-black">No se cargaron estos productos:</p>
                {erroresImportacion.map((err, idx) => (
                  <p key={idx}>{err}</p>
                ))}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsImportModalOpen(false)}
                disabled={importingCsv}
                className="px-5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-black disabled:opacity-50"
              >
                {erroresImportacion.length > 0 ? 'Cerrar' : 'Cancelar'}
              </button>
              <button
                type="button"
                disabled={importingCsv || leyendoArchivo || importRows.length === 0}
                onClick={handleConfirmImport}
                className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-black disabled:opacity-50"
              >
                {importingCsv ? 'Importando...' : `Importar ${importRows.length.toLocaleString('es-CO')} productos`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL LOTES Y VENCIMIENTOS (FEFO) */}
      {lotesModalProduct && (
        <div className="fixed inset-0 z-[110] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl w-[calc(100vw-2rem)] max-w-2xl p-6 md:p-8 shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
              <div>
                <p className="text-xs font-black uppercase tracking-widest text-emerald-600">
                  Control Multi-Lote FEFO (Primero en vencer, primero en salir)
                </p>
                <h2 className="text-xl font-black text-slate-900 mt-1">
                  {lotesModalProduct.nombre_producto}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Cada compra con lote o fecha distinta conserva su propio registro sin borrar las existencias anteriores.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLotesModalProduct(null)}
                className="p-2 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-500"
              >
                <Plus className="w-5 h-5 rotate-45" />
              </button>
            </div>

            <div className="space-y-3">
              {lotesModalProduct.lotes_activos && lotesModalProduct.lotes_activos.length > 0 ? (
                lotesModalProduct.lotes_activos.map((loteItem, idx) => {
                  const exp = getExpirationStatus(loteItem.fecha_vencimiento || '')
                  const isConfirming = confirmingBajaLoteId === (loteItem.id || `idx-${idx}`)
                  return (
                    <div
                      key={loteItem.id || idx}
                      className={`rounded-2xl border p-4 space-y-3 ${
                        loteItem.vencido
                          ? 'bg-rose-50/70 border-rose-200'
                          : 'bg-slate-50/80 border-slate-200'
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-black bg-slate-900 text-white px-2.5 py-0.5 rounded-lg">
                              Lote: {loteItem.lote}
                            </span>
                            {loteItem.vencido ? (
                              <span className="text-xs font-black uppercase bg-rose-600 text-white px-2 py-0.5 rounded-md">
                                VENCIDO • BLOQUEADO EN POS
                              </span>
                            ) : idx === 0 ? (
                              <span className="text-xs font-black uppercase bg-emerald-100 text-emerald-800 border border-emerald-200 px-2 py-0.5 rounded-md">
                                #1 Sale primero (FEFO)
                              </span>
                            ) : (
                              <span className="text-xs font-black uppercase bg-slate-200 text-slate-700 px-2 py-0.5 rounded-md">
                                #{idx + 1} En reserva
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 text-xs text-slate-600 font-semibold">
                            <span className={`w-2.5 h-2.5 rounded-full ${exp.color}`} />
                            <span>
                              Vencimiento:{' '}
                              {loteItem.fecha_vencimiento
                                ? format(parseISO(loteItem.fecha_vencimiento), 'dd MMM yyyy', { locale: es })
                                : 'Sin fecha'}
                            </span>
                            {loteItem.costo_caja !== null && (
                              <span className="text-slate-500">
                                • Costo caja: {formatCurrency(loteItem.costo_caja)}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                          <div className="inline-flex items-center gap-2 bg-white border border-slate-200 px-3 py-1.5 rounded-xl text-sm font-black text-slate-800">
                            <span>{loteItem.cajas}C</span>
                            <span className="text-slate-500">|</span>
                            <span>{loteItem.blisters}B</span>
                            <span className="text-slate-500">|</span>
                            <span>{loteItem.unidades}U</span>
                          </div>
                          {loteItem.id && esAdmin && (
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmingBajaLoteId(null)
                                setDevolviendoLoteId(devolviendoLoteId === loteItem.id ? null : loteItem.id!)
                              }}
                              className="px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-sm font-black inline-flex items-center gap-1"
                            >
                              Devolver al proveedor
                            </button>
                          )}
                          {loteItem.id && (
                            <button
                              type="button"
                              onClick={() => {
                                setDevolviendoLoteId(null)
                                setConfirmingBajaLoteId(
                                  isConfirming ? null : loteItem.id || `idx-${idx}`
                                )
                                setBajaMotivo(
                                  loteItem.vencido
                                    ? 'Retiro por medicamento vencido'
                                    : 'Avería o deterioro de empaque'
                                )
                              }}
                              className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-black inline-flex items-center gap-1"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Dar de baja
                            </button>
                          )}
                        </div>
                      </div>

                      {devolviendoLoteId === loteItem.id && loteItem.id && (
                        <DevolucionProveedorForm
                          lote={{ ...loteItem, id: loteItem.id }}
                          productoId={lotesModalProduct.producto_id ?? null}
                          bpc={Number(lotesModalProduct.blisters_por_caja) || 1}
                          upb={Number(lotesModalProduct.unidades_por_blister) || 1}
                          precioCaja={lotesModalProduct.precio_caja ?? null}
                          onCancelar={() => setDevolviendoLoteId(null)}
                          onRegistrada={() => {
                            setDevolviendoLoteId(null)
                            setLotesModalProduct(null)
                            refrescar()
                          }}
                        />
                      )}

                      {isConfirming && loteItem.id && (
                        <div className="rounded-xl bg-white border border-rose-200 p-3 flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
                          <input
                            type="text"
                            value={bajaMotivo}
                            onChange={(e) => setBajaMotivo(e.target.value)}
                            placeholder="Motivo de baja..."
                            className="flex-1 px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs font-medium outline-none"
                          />
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => setConfirmingBajaLoteId(null)}
                              className="px-3 py-2 rounded-lg bg-slate-100 text-slate-700 text-xs font-bold"
                            >
                              Cancelar
                            </button>
                            <button
                              type="button"
                              disabled={bajaLoadingId === loteItem.id}
                              onClick={async () => {
                                setBajaLoadingId(loteItem.id!)
                                const res = await darBajaLote(loteItem.id!, bajaMotivo)
                                setBajaLoadingId(null)
                                if (res.success) {
                                  toast.success(`Lote ${loteItem.lote} dado de baja correctamente`)
                                  setLotesModalProduct(null)
                                  setConfirmingBajaLoteId(null)
                                  refrescar()
                                } else {
                                  toast.error(res.error || 'No se pudo dar de baja el lote')
                                }
                              }}
                              className="px-3 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-black disabled:opacity-50"
                            >
                              {bajaLoadingId === loteItem.id ? 'Retirando...' : 'Confirmar Baja'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )
                })
              ) : (
                <div className="rounded-2xl bg-slate-50 border border-dashed border-slate-200 p-8 text-center text-xs font-bold text-slate-500">
                  Este producto no tiene unidades activas en ningún lote.
                </div>
              )}
            </div>

            <div className="flex justify-end pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setLotesModalProduct(null)}
                className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-black"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function calculateNetProfit(cost: number, margin: number) {
  return (cost * margin / 100)
}

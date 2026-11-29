'use client'

import { useEffect, useMemo, useState } from 'react'
import { Truck } from 'lucide-react'
import { toast } from '@/lib/toast'
import { createClient } from '@/lib/supabase/client'
import { mensajeErrorBD } from '@/lib/errors'
import { formatCurrency } from '@/lib/utils'
import { canFulfillWithUnpacking, type NormalizedLoteStock } from '@/lib/inventario/fraccionamiento'

type Motivo = 'vencido' | 'averiado' | 'otro'

const MOTIVOS: Array<{ id: Motivo; texto: string }> = [
  { id: 'vencido', texto: 'Vencido' },
  { id: 'averiado', texto: 'Averiado' },
  { id: 'otro', texto: 'Otro' },
]

/**
 * Devolución de un lote al proveedor: saca el stock del lote (también vencido) y
 * queda pendiente hasta registrar la nota crédito en Proveedores.
 */
export function DevolucionProveedorForm({
  lote,
  productoId,
  bpc,
  upb,
  precioCaja,
  onCancelar,
  onRegistrada,
}: {
  lote: NormalizedLoteStock & { id: string }
  productoId: string | null
  bpc: number
  upb: number
  precioCaja: number | null
  onCancelar: () => void
  onRegistrada: () => void
}) {
  const [proveedores, setProveedores] = useState<Array<{ id: string; nombre: string }>>([])
  const [proveedorId, setProveedorId] = useState('')
  const [cargando, setCargando] = useState(true)
  const [cantidades, setCantidades] = useState({ cajas: lote.cajas, blisters: lote.blisters, unidades: lote.unidades })
  const [motivo, setMotivo] = useState<Motivo>(lote.vencido ? 'vencido' : 'averiado')
  const [detalle, setDetalle] = useState('')
  const [guardando, setGuardando] = useState(false)

  // Proveedores de la sede y, si hay compras de este lote, el proveedor que lo vendió.
  useEffect(() => {
    let activo = true
    const supabase = createClient()
    void (async () => {
      const [provs, compra] = await Promise.all([
        supabase.from('proveedores').select('id, nombre').order('nombre', { ascending: true }).limit(500),
        productoId
          ? supabase
              .from('compra_detalles')
              .select('compra:compras ( proveedor_id, created_at )')
              .eq('producto_id', productoId)
              .eq('lote', lote.lote)
              .limit(20)
          : Promise.resolve({ data: [] as Array<{ compra: unknown }>, error: null }),
      ])
      if (!activo) return
      setProveedores(provs.data || [])
      const compras = ((compra.data || []) as Array<{ compra: { proveedor_id: string | null; created_at: string | null } | null }>)
        .map((c) => c.compra)
        .filter((c): c is { proveedor_id: string; created_at: string | null } => Boolean(c?.proveedor_id))
        .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
      setProveedorId(compras[0]?.proveedor_id || provs.data?.[0]?.id || '')
      setCargando(false)
    })()
    return () => {
      activo = false
    }
  }, [productoId, lote.lote])

  const unidadesCaja = Math.max(1, bpc) * Math.max(1, upb)
  const totalUnidades =
    (cantidades.cajas * Math.max(1, bpc) + cantidades.blisters) * Math.max(1, upb) + cantidades.unidades
  const costoCaja = lote.costo_caja && lote.costo_caja > 0 ? lote.costo_caja : Number(precioCaja) || 0
  const costo = Math.round((totalUnidades * costoCaja) / unidadesCaja)
  const cabe = useMemo(
    () =>
      canFulfillWithUnpacking(
        { cajas: lote.cajas, blisters: lote.blisters, unidades: lote.unidades },
        cantidades,
        bpc,
        upb
      ),
    [lote.cajas, lote.blisters, lote.unidades, cantidades, bpc, upb]
  )
  const valido =
    Boolean(proveedorId) && totalUnidades > 0 && cabe && (motivo !== 'otro' || detalle.trim().length >= 3)

  const registrar = async () => {
    if (!valido || guardando) return
    setGuardando(true)
    try {
      const { error } = await createClient().rpc('devolver_a_proveedor_tx', {
        p_lote_id: lote.id,
        p_proveedor_id: proveedorId,
        p_cajas: cantidades.cajas,
        p_blisters: cantidades.blisters,
        p_unidades: cantidades.unidades,
        p_motivo: motivo,
        p_detalle: detalle.trim() || undefined,
      })
      if (error) {
        toast.error(
          error.code ? mensajeErrorBD(error, 'No se pudo registrar la devolución.') : 'Sin conexión: no se registró la devolución.'
        )
        return
      }
      toast.success('Devolución registrada. Cuando llegue la nota crédito, regístrala en Proveedores.')
      onRegistrada()
    } catch {
      toast.error('Sin conexión: no se registró la devolución.')
    } finally {
      setGuardando(false)
    }
  }

  const campo = (clave: 'cajas' | 'blisters' | 'unidades', etiqueta: string, max: number) => (
    <label className="flex flex-col gap-1 text-sm font-bold text-slate-600">
      {etiqueta}
      <input
        type="number"
        min={0}
        inputMode="numeric"
        value={cantidades[clave]}
        onChange={(e) =>
          setCantidades((c) => ({ ...c, [clave]: Math.max(0, Math.floor(Number(e.target.value) || 0)) }))
        }
        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm font-black text-slate-900 outline-none focus:border-indigo-500"
      />
      <span className="text-xs font-semibold text-slate-500">En el lote: {max}</span>
    </label>
  )

  return (
    <div className="rounded-xl bg-white border border-indigo-200 p-4 space-y-3">
      <p className="text-sm font-black text-indigo-900 flex items-center gap-2">
        <Truck className="w-4 h-4" /> Devolver el lote {lote.lote} al proveedor
      </p>

      {cargando ? (
        <p className="text-sm text-slate-500 animate-pulse">Cargando proveedores...</p>
      ) : proveedores.length === 0 ? (
        <p className="text-sm font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3">
          No hay proveedores registrados. Créalo primero en Proveedores.
        </p>
      ) : (
        <label className="flex flex-col gap-1 text-sm font-bold text-slate-600">
          Proveedor
          <select
            value={proveedorId}
            onChange={(e) => setProveedorId(e.target.value)}
            className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm font-bold text-slate-900 outline-none focus:border-indigo-500"
          >
            {proveedores.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nombre}
              </option>
            ))}
          </select>
        </label>
      )}

      <div className="grid grid-cols-3 gap-2">
        {campo('cajas', 'Cajas', lote.cajas)}
        {campo('blisters', 'Blísteres', lote.blisters)}
        {campo('unidades', 'Unidades', lote.unidades)}
      </div>
      {!cabe && <p className="text-sm font-bold text-rose-600">El lote no tiene esa cantidad.</p>}

      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Motivo">
        {MOTIVOS.map((m) => (
          <button
            key={m.id}
            type="button"
            role="radio"
            aria-checked={motivo === m.id}
            onClick={() => setMotivo(m.id)}
            className={`px-3 py-1.5 rounded-lg text-sm font-bold border ${
              motivo === m.id ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-600 border-slate-200'
            }`}
          >
            {m.texto}
          </button>
        ))}
      </div>
      <input
        type="text"
        value={detalle}
        maxLength={300}
        onChange={(e) => setDetalle(e.target.value)}
        placeholder={motivo === 'otro' ? 'Describe el motivo (obligatorio)' : 'Detalle (opcional): número de guía, quién lo recibe...'}
        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm outline-none focus:border-indigo-500"
      />

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
        <p className="text-sm text-slate-600">
          Costo de lo devuelto: <strong className="text-slate-900">{formatCurrency(costo)}</strong>
        </p>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onCancelar}
            className="px-3 py-2 rounded-lg bg-slate-100 text-slate-700 text-sm font-bold"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={!valido || guardando}
            onClick={registrar}
            className="px-3 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-black disabled:opacity-50"
          >
            {guardando ? 'Registrando...' : 'Registrar devolución'}
          </button>
        </div>
      </div>
    </div>
  )
}

'use client'

import { useEffect, useMemo, useState } from 'react'
import { PackageX } from 'lucide-react'
import { toast } from '@/lib/toast'
import { createClient } from '@/lib/supabase/client'
import { mensajeErrorBD } from '@/lib/errors'
import { formatCurrency } from '@/lib/utils'

type Devolucion = {
  id: string
  proveedor_nombre: string
  producto_nombre: string
  lote: string
  fecha_vencimiento: string | null
  cajas: number
  blisters: number
  unidades: number
  costo_total: number
  motivo: string
  detalle: string | null
  estado: string
  nota_credito_numero: string | null
  nota_credito_valor: number | null
  resolucion_detalle: string | null
  created_at: string
}

const COLUMNAS =
  'id, proveedor_nombre, producto_nombre, lote, fecha_vencimiento, cajas, blisters, unidades, costo_total, motivo, detalle, estado, nota_credito_numero, nota_credito_valor, resolucion_detalle, created_at'

const ESTADO: Record<string, { texto: string; clase: string }> = {
  pendiente: { texto: 'Esperando nota crédito', clase: 'bg-amber-100 text-amber-800' },
  acreditada: { texto: 'Nota crédito recibida', clase: 'bg-emerald-100 text-emerald-800' },
  rechazada: { texto: 'Rechazada', clase: 'bg-rose-100 text-rose-700' },
}

const cantidad = (d: Devolucion) =>
  [d.cajas && `${d.cajas} C`, d.blisters && `${d.blisters} B`, d.unidades && `${d.unidades} U`].filter(Boolean).join(' · ')

/** Devoluciones a proveedores: se crean desde Inventario (lotes) y aquí se cierran. */
export function DevolucionesProveedor() {
  const [version, setVersion] = useState(0)
  const [resultado, setResultado] = useState<{ version: number; filas: Devolucion[]; error?: string } | null>(null)
  const [verTodas, setVerTodas] = useState(false)
  const [resolviendo, setResolviendo] = useState<{ id: string; estado: 'acreditada' | 'rechazada' } | null>(null)
  const [numero, setNumero] = useState('')
  const [valor, setValor] = useState('')
  const [detalle, setDetalle] = useState('')
  const [guardando, setGuardando] = useState(false)

  useEffect(() => {
    let activo = true
    createClient()
      .from('devoluciones_proveedor')
      .select(COLUMNAS)
      .order('created_at', { ascending: false })
      .limit(100)
      .then(({ data, error }) => {
        if (!activo) return
        setResultado({
          version,
          filas: (data || []) as Devolucion[],
          error: error ? (error.code ? 'No se pudieron cargar las devoluciones.' : 'Sin conexión.') : undefined,
        })
      })
    return () => {
      activo = false
    }
  }, [version])

  const filas = useMemo(() => resultado?.filas ?? [], [resultado])
  const pendientes = filas.filter((f) => f.estado === 'pendiente')
  const visibles = verTodas ? filas : pendientes
  const costoPendiente = pendientes.reduce((s, f) => s + Number(f.costo_total || 0), 0)
  const acreditado = filas.reduce((s, f) => s + (f.estado === 'acreditada' ? Number(f.nota_credito_valor || 0) : 0), 0)

  const abrir = (d: Devolucion, estado: 'acreditada' | 'rechazada') => {
    setResolviendo({ id: d.id, estado })
    setNumero('')
    setValor(String(Math.round(Number(d.costo_total) || 0)))
    setDetalle('')
  }

  const resolver = async () => {
    if (!resolviendo || guardando) return
    const valorNum = Number(valor.replace(/\D/g, ''))
    if (resolviendo.estado === 'acreditada' && (!numero.trim() || !Number.isFinite(valorNum))) {
      toast.error('Escribe el número y el valor de la nota crédito')
      return
    }
    setGuardando(true)
    try {
      const { error } = await createClient().rpc('resolver_devolucion_proveedor_tx', {
        p_id: resolviendo.id,
        p_estado: resolviendo.estado,
        p_nota_numero: resolviendo.estado === 'acreditada' ? numero.trim() : undefined,
        p_nota_valor: resolviendo.estado === 'acreditada' ? valorNum : undefined,
        p_detalle: detalle.trim() || undefined,
      })
      if (error) {
        toast.error(error.code ? mensajeErrorBD(error, 'No se pudo guardar.') : 'Sin conexión: no se guardó.')
        return
      }
      toast.success(resolviendo.estado === 'acreditada' ? 'Nota crédito registrada' : 'Devolución marcada como rechazada')
      setResolviendo(null)
      setVersion((v) => v + 1)
    } catch {
      toast.error('Sin conexión: no se guardó.')
    } finally {
      setGuardando(false)
    }
  }

  if (!resultado) return null

  return (
    <section className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="rounded-2xl bg-amber-50 p-2.5 text-amber-700 border border-amber-100">
            <PackageX className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-lg font-black text-slate-900">Devoluciones al proveedor</h2>
            <p className="text-sm text-slate-500">
              Se registran desde Inventario → Lotes. Aquí anotas la nota crédito cuando el proveedor la envía.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 text-sm font-bold">
          <span className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-1.5 text-amber-800">
            {pendientes.length} pendiente(s) · {formatCurrency(costoPendiente)}
          </span>
          <span className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-1.5 text-emerald-800">
            Notas crédito: {formatCurrency(acreditado)}
          </span>
        </div>
      </div>

      {resultado.error && <p className="text-sm font-bold text-rose-700">{resultado.error}</p>}

      {filas.length > 0 && (
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setVerTodas(false)}
            className={`px-3 py-1.5 rounded-lg text-sm font-bold ${!verTodas ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'}`}
          >
            Pendientes
          </button>
          <button
            type="button"
            onClick={() => setVerTodas(true)}
            className={`px-3 py-1.5 rounded-lg text-sm font-bold ${verTodas ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'}`}
          >
            Todas
          </button>
        </div>
      )}

      {visibles.length === 0 ? (
        <p className="rounded-2xl bg-slate-50 border border-dashed border-slate-200 p-5 text-center text-sm font-semibold text-slate-500">
          {filas.length === 0 ? 'Aún no hay devoluciones a proveedores.' : 'No hay devoluciones pendientes.'}
        </p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {visibles.map((d) => (
            <li key={d.id} className="py-3 space-y-2">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-black text-slate-900 truncate">
                    {d.producto_nombre} <span className="font-semibold text-slate-500">· lote {d.lote}</span>
                  </p>
                  <p className="text-sm text-slate-500">
                    {d.proveedor_nombre} · {cantidad(d)} · {d.motivo}
                    {d.detalle ? ` (${d.detalle})` : ''} · {new Date(d.created_at).toLocaleDateString('es-CO')} · costo{' '}
                    {formatCurrency(d.costo_total)}
                  </p>
                  {d.estado === 'acreditada' && (
                    <p className="text-sm font-semibold text-emerald-700">
                      Nota crédito {d.nota_credito_numero} por {formatCurrency(d.nota_credito_valor)}
                    </p>
                  )}
                  {d.estado === 'rechazada' && d.resolucion_detalle && (
                    <p className="text-sm font-semibold text-rose-700">{d.resolucion_detalle}</p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <span className={`rounded-lg px-2 py-1 text-xs font-black ${ESTADO[d.estado]?.clase ?? 'bg-slate-100 text-slate-600'}`}>
                    {ESTADO[d.estado]?.texto ?? d.estado}
                  </span>
                  {d.estado === 'pendiente' && (
                    <>
                      <button
                        type="button"
                        onClick={() => abrir(d, 'acreditada')}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-black"
                      >
                        Registrar nota crédito
                      </button>
                      <button
                        type="button"
                        onClick={() => abrir(d, 'rechazada')}
                        className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-bold"
                      >
                        Rechazada
                      </button>
                    </>
                  )}
                </div>
              </div>

              {resolviendo?.id === d.id && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2">
                  {resolviendo.estado === 'acreditada' ? (
                    <div className="grid gap-2 sm:grid-cols-2">
                      <input
                        type="text"
                        value={numero}
                        maxLength={60}
                        onChange={(e) => setNumero(e.target.value)}
                        placeholder="Número de la nota crédito"
                        className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm outline-none focus:border-emerald-500"
                      />
                      <input
                        type="text"
                        inputMode="numeric"
                        value={valor ? Number(valor.replace(/\D/g, '')).toLocaleString('es-CO') : ''}
                        onChange={(e) => setValor(e.target.value.replace(/\D/g, ''))}
                        placeholder="Valor de la nota crédito"
                        className="px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm font-black outline-none focus:border-emerald-500"
                      />
                    </div>
                  ) : (
                    <p className="text-sm text-slate-600">
                      El producto ya salió del inventario; si el proveedor no lo recibe, queda como pérdida.
                    </p>
                  )}
                  <input
                    type="text"
                    value={detalle}
                    maxLength={300}
                    onChange={(e) => setDetalle(e.target.value)}
                    placeholder={resolviendo.estado === 'acreditada' ? 'Nota (opcional)' : 'Motivo del rechazo (opcional)'}
                    className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg text-sm outline-none"
                  />
                  <div className="flex gap-2 justify-end">
                    <button
                      type="button"
                      onClick={() => setResolviendo(null)}
                      className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-sm font-bold text-slate-700"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      disabled={guardando}
                      onClick={resolver}
                      className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-sm font-black disabled:opacity-50"
                    >
                      {guardando ? 'Guardando...' : 'Guardar'}
                    </button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

'use client'

import { useSyncExternalStore } from 'react'
import Link from 'next/link'
import { CheckCircle2, Circle, Rocket, X } from 'lucide-react'

const PASOS = [
  { id: 'datosSede', titulo: 'Completa los datos de tu droguería', detalle: 'NIT y dirección: salen en el recibo.', href: '/configuracion' },
  { id: 'productos', titulo: 'Carga tus productos', detalle: 'Descarga la plantilla de Excel, llénala y súbela.', href: '/inventario' },
  { id: 'caja', titulo: 'Abre la caja', detalle: 'Con el dinero base del día.', href: '/facturas' },
  { id: 'venta', titulo: 'Haz tu primera venta', detalle: 'Busca el producto, Enter para agregarlo y F4 para cobrar.', href: '/facturas' },
  { id: 'planilla', titulo: 'Registra la temperatura de hoy', detalle: 'Mañana y tarde, como pide la Resolución 1403.', href: '/calidad' },
  { id: 'equipo', titulo: 'Crea los usuarios de tu equipo', detalle: 'Opcional: un usuario por vendedor.', href: '/usuarios', opcional: true },
] as const

const claveOculto = (drogueriaId: string | null) => `techpharmacy:primeros-pasos-oculto:${drogueriaId ?? 'sin-sede'}`

const suscribir = (aviso: () => void) => {
  window.addEventListener('storage', aviso)
  window.addEventListener('primeros-pasos', aviso)
  return () => {
    window.removeEventListener('storage', aviso)
    window.removeEventListener('primeros-pasos', aviso)
  }
}

/** Guía de arranque para el administrador; desaparece al completar los pasos o al cerrarla. */
export function PrimerosPasos({
  drogueriaId,
  pasos,
}: {
  drogueriaId: string | null
  pasos: Record<string, boolean>
}) {
  const clave = claveOculto(drogueriaId)
  const oculto = useSyncExternalStore(
    suscribir,
    () => window.localStorage.getItem(clave) === '1',
    () => true
  )
  const obligatorios = PASOS.filter((p) => !('opcional' in p))
  const hechos = obligatorios.filter((p) => pasos[p.id]).length
  if (oculto || hechos === obligatorios.length) return null

  const cerrar = () => {
    window.localStorage.setItem(clave, '1')
    window.dispatchEvent(new Event('primeros-pasos'))
  }
  const pct = Math.round((hechos / obligatorios.length) * 100)

  return (
    <section className="rounded-3xl border border-indigo-200 bg-gradient-to-br from-indigo-50 to-white p-6 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="rounded-2xl bg-indigo-600 p-2.5 text-white">
            <Rocket className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-lg font-black text-slate-900">Primeros pasos</h2>
            <p className="text-sm text-slate-600">
              {hechos} de {obligatorios.length} listos. Así dejas la droguería funcionando en pocos minutos.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={cerrar}
          aria-label="Ocultar primeros pasos"
          className="rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-slate-600"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-indigo-100">
        <div className="h-full rounded-full bg-indigo-600 transition-all" style={{ width: `${pct}%` }} />
      </div>

      <ol className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {PASOS.map((p) => {
          const listo = Boolean(pasos[p.id])
          return (
            <li key={p.id}>
              <Link
                prefetch={false}
                href={p.href}
                className={`flex h-full items-start gap-3 rounded-2xl border p-3 transition-colors ${
                  listo ? 'border-emerald-200 bg-emerald-50/60' : 'border-slate-200 bg-white hover:border-indigo-300'
                }`}
              >
                {listo ? (
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                ) : (
                  <Circle className="mt-0.5 h-5 w-5 shrink-0 text-slate-300" />
                )}
                <span>
                  <span className={`block text-sm font-black ${listo ? 'text-emerald-800 line-through' : 'text-slate-900'}`}>
                    {p.titulo}
                  </span>
                  <span className="block text-sm text-slate-500">{p.detalle}</span>
                </span>
              </Link>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { Thermometer } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { getBogotaDateString } from '@/lib/date/bogota'
import {
  horaBogota,
  lecturasPendientes,
  normalizarConfigPlanilla,
  textoPendientes,
  type ConfigPlanilla,
  type RegistroHoy,
} from '@/lib/calidad/planilla'

/**
 * Aviso de lectura de temperatura pendiente (mañana después de las 10:00, tarde
 * después de las 16:00). Con `datos` no consulta nada (el dashboard ya los trae);
 * sin ellos hace dos consultas pequeñas al montarse.
 */
export function AvisoPlanilla({
  datos,
  className = '',
}: {
  datos?: { config: unknown; registros: RegistroHoy[] } | null
  className?: string
}) {
  const [cargados, setCargados] = useState<{ config: ConfigPlanilla; registros: RegistroHoy[] } | null>(null)
  const [hora, setHora] = useState(() => horaBogota().hora)

  useEffect(() => {
    if (datos) return
    let activo = true
    const supabase = createClient()
    void Promise.all([
      supabase.from('droguerias').select('config_ambiental').maybeSingle(),
      supabase.from('registros_ambientales').select('jornada, area').eq('fecha', getBogotaDateString()),
    ]).then(([drog, regs]) => {
      if (!activo || drog.error || regs.error) return
      setCargados({ config: normalizarConfigPlanilla(drog.data?.config_ambiental), registros: regs.data || [] })
    })
    return () => {
      activo = false
    }
  }, [datos])

  // La hora avanza sin volver a consultar la base.
  useEffect(() => {
    const id = window.setInterval(() => setHora(horaBogota().hora), 5 * 60 * 1000)
    return () => window.clearInterval(id)
  }, [])

  const fuente = datos ? { config: normalizarConfigPlanilla(datos.config), registros: datos.registros } : cargados
  if (!fuente) return null
  const pendientes = lecturasPendientes({ hora, registros: fuente.registros, config: fuente.config })
  if (pendientes.length === 0) return null

  return (
    <div
      role="status"
      className={`rounded-2xl border-2 border-amber-300 bg-amber-50 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${className}`}
    >
      <div className="flex items-start gap-3 text-amber-900">
        <Thermometer className="w-5 h-5 shrink-0 mt-0.5" />
        <div>
          <p className="text-sm font-black">{textoPendientes(pendientes)}</p>
          <p className="text-sm font-semibold text-amber-800">
            La planilla de temperatura y humedad es obligatoria (Resolución 1403 de 2007).
          </p>
        </div>
      </div>
      <Link
        prefetch={false}
        href="/calidad"
        className="shrink-0 rounded-xl bg-amber-600 hover:bg-amber-700 px-4 py-2 text-sm font-black text-white text-center"
      >
        Registrar ahora
      </Link>
    </div>
  )
}

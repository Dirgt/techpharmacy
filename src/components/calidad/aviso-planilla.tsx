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

const AVISO_CACHE_TTL_MS = 5 * 60 * 1000

type DatosAviso = { config: ConfigPlanilla; registros: RegistroHoy[] }

type AvisoCachePayload = DatosAviso & {
  /** La copia es de una sola droguería: el superadmin cambia de sede sin recargar. */
  drogueriaId: string
  fecha: string
  expiresAt: number
}

let avisoCache: AvisoCachePayload | null = null
let avisoInFlight: { clave: string; promesa: Promise<DatosAviso | null> } | null = null

export function invalidarAvisoPlanillaCache(): void {
  avisoCache = null
  avisoInFlight = null
}

function leerAvisoCacheVigente(drogueriaId: string | null, fechaHoy: string): DatosAviso | null {
  if (!avisoCache || !drogueriaId) return null
  if (
    avisoCache.drogueriaId !== drogueriaId ||
    avisoCache.fecha !== fechaHoy ||
    avisoCache.expiresAt <= Date.now()
  ) {
    return null
  }
  return { config: avisoCache.config, registros: avisoCache.registros }
}

function guardarAvisoCache(
  drogueriaId: string,
  fechaHoy: string,
  config: ConfigPlanilla,
  registros: RegistroHoy[]
): void {
  avisoCache = {
    drogueriaId,
    fecha: fechaHoy,
    config,
    registros,
    expiresAt: Date.now() + AVISO_CACHE_TTL_MS,
  }
}

async function consultarAvisoPlanilla(drogueriaId: string, fechaHoy: string): Promise<DatosAviso | null> {
  const enCache = leerAvisoCacheVigente(drogueriaId, fechaHoy)
  if (enCache) return enCache
  const clave = `${drogueriaId}:${fechaHoy}`
  if (avisoInFlight?.clave === clave) return avisoInFlight.promesa

  const supabase = createClient()
  const promesa = Promise.all([
    supabase.from('droguerias').select('config_ambiental').maybeSingle(),
    supabase.from('registros_ambientales').select('jornada, area').eq('fecha', fechaHoy),
  ])
    .then(([drog, regs]) => {
      if (drog.error || regs.error) return null
      const resultado = {
        config: normalizarConfigPlanilla(drog.data?.config_ambiental),
        registros: regs.data || [],
      }
      guardarAvisoCache(drogueriaId, fechaHoy, resultado.config, resultado.registros)
      return resultado
    })
    .catch(() => null)
    .finally(() => {
      if (avisoInFlight?.promesa === promesa) avisoInFlight = null
    })

  avisoInFlight = { clave, promesa }
  return promesa
}

/**
 * Aviso de lectura de temperatura pendiente (mañana después de las 10:00, tarde
 * después de las 16:00). Con `datos` hidrata el caché en memoria sin consultar la red;
 * en otras pantallas reutiliza el caché durante 5 minutos.
 */
export function AvisoPlanilla({
  drogueriaId,
  datos,
  className = '',
}: {
  drogueriaId: string | null
  datos?: { config: unknown; registros: RegistroHoy[] } | null
  className?: string
}) {
  const [cargados, setCargados] = useState<(DatosAviso & { drogueriaId: string }) | null>(() => {
    if (datos || !drogueriaId) return null
    const enCache = leerAvisoCacheVigente(drogueriaId, getBogotaDateString())
    return enCache ? { ...enCache, drogueriaId } : null
  })
  const [hora, setHora] = useState(() => horaBogota().hora)

  useEffect(() => {
    if (!drogueriaId) return
    const hoy = getBogotaDateString()
    if (datos) {
      guardarAvisoCache(drogueriaId, hoy, normalizarConfigPlanilla(datos.config), datos.registros)
      return
    }

    let activo = true
    void consultarAvisoPlanilla(drogueriaId, hoy).then((res) => {
      if (activo && res) setCargados({ ...res, drogueriaId })
    })
    return () => {
      activo = false
    }
  }, [datos, drogueriaId])

  // La hora avanza sin volver a consultar la base.
  useEffect(() => {
    const id = window.setInterval(() => setHora(horaBogota().hora), 5 * 60 * 1000)
    return () => window.clearInterval(id)
  }, [])

  if (!drogueriaId) return null
  // Lo cargado de otra sede (cambio de sede sin recargar) no se muestra.
  const fuente = datos
    ? { config: normalizarConfigPlanilla(datos.config), registros: datos.registros }
    : cargados?.drogueriaId === drogueriaId
      ? cargados
      : null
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
        href="/calidad"
        className="shrink-0 rounded-xl bg-amber-600 hover:bg-amber-700 px-4 py-2 text-sm font-black text-white text-center"
      >
        Registrar ahora
      </Link>
    </div>
  )
}

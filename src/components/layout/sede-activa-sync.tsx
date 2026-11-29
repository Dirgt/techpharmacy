'use client'

import { useEffect, useRef } from 'react'
import { toast } from '@/lib/toast'
import { invalidarAvisoPlanillaCache } from '@/components/calidad/aviso-planilla'

const CLAVE_SEDE = 'techpharmacy:sede-activa'
const CLAVE_AVISO = 'techpharmacy:sede-cambiada'

type SedeActiva = { usuario: string; sede: string | null }

function leerSede(valor: string | null): SedeActiva | null {
  try {
    const dato = JSON.parse(valor ?? '') as Partial<SedeActiva> | null
    if (!dato || typeof dato.usuario !== 'string') return null
    return { usuario: dato.usuario, sede: typeof dato.sede === 'string' ? dato.sede : null }
  } catch {
    return null
  }
}

/**
 * El superadmin trabaja en una sola droguería a la vez (profiles.drogueria_id es la sede
 * activa de su cuenta, no de la pestaña). Si entra a otra droguería en otra pestaña, esta
 * se recarga: así nunca muestra una sede mientras sus acciones caen en otra.
 */
export function SedeActivaSync({
  usuarioId,
  drogueriaId,
}: {
  usuarioId: string
  drogueriaId: string | null
}) {
  const sedePrevia = useRef<string | null | undefined>(undefined)

  useEffect(() => {
    // Cambio de sede en esta pestaña: los cachés en memoria eran de la sede anterior.
    if (sedePrevia.current !== undefined && sedePrevia.current !== drogueriaId) {
      invalidarAvisoPlanillaCache()
    }
    sedePrevia.current = drogueriaId

    let timer: number | undefined
    try {
      window.localStorage.setItem(CLAVE_SEDE, JSON.stringify({ usuario: usuarioId, sede: drogueriaId }))
      if (window.sessionStorage.getItem(CLAVE_AVISO)) {
        window.sessionStorage.removeItem(CLAVE_AVISO)
        timer = window.setTimeout(() => {
          toast.warning('Cambiaste de droguería en otra pestaña. Esta pestaña ya muestra la droguería actual.')
        }, 300)
      }
    } catch {
      // Almacenamiento bloqueado: no hay forma de avisar a otras pestañas.
    }
    return () => window.clearTimeout(timer)
  }, [usuarioId, drogueriaId])

  useEffect(() => {
    function alCambiarSede(evento: StorageEvent) {
      if (evento.key !== CLAVE_SEDE) return
      const nueva = leerSede(evento.newValue)
      if (!nueva || nueva.usuario !== usuarioId || nueva.sede === drogueriaId) return
      try {
        window.sessionStorage.setItem(CLAVE_AVISO, '1')
      } catch {
        // Sin sessionStorage se recarga igual, solo sin el aviso.
      }
      window.location.reload()
    }
    window.addEventListener('storage', alCambiarSede)
    return () => window.removeEventListener('storage', alCambiarSede)
  }, [usuarioId, drogueriaId])

  return null
}

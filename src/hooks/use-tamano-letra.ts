'use client'

import { useSyncExternalStore } from 'react'
import {
  leerTamanoLetra,
  suscribirTamanoLetra,
  type TamanoLetra,
} from '@/lib/preferencias/tamano-letra'

/** Tamaño de letra guardado en este equipo (en el servidor se asume el normal). */
export function useTamanoLetra(): TamanoLetra {
  return useSyncExternalStore(suscribirTamanoLetra, leerTamanoLetra, () => 'normal')
}

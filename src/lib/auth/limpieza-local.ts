import { limpiarCatalogoLocal } from '@/lib/catalogo/store'
import { borrarTodasLasVentasEnEspera } from '@/lib/pos/ventas-en-espera'
import { invalidarAvisoPlanillaCache } from '@/components/calidad/aviso-planilla'

/**
 * Borra del equipo todo lo que pertenece a una droguería: el catálogo (con costos) de
 * IndexedDB, las ventas en espera (con datos de clientes) de localStorage y los cachés
 * en memoria. Se llama al cerrar sesión y al llegar al login sin sesión, que es lo que
 * pasa después de un cierre forzado (cuenta inactiva, dominio de otra sede) o vencido.
 */
export async function limpiarDatosLocalesDeSede(): Promise<void> {
  if (typeof window === 'undefined') return
  try {
    borrarTodasLasVentasEnEspera(window.localStorage)
  } catch {
    // Almacenamiento bloqueado por el navegador: no hay nada guardado que borrar.
  }
  invalidarAvisoPlanillaCache()
  await limpiarCatalogoLocal().catch(() => undefined)
}

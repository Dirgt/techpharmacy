/**
 * Tamaño de letra elegido en Mi Perfil. Se guarda en este equipo (localStorage),
 * no en la base, y cambia el tamaño base de la página: textos, márgenes y botones
 * (todo lo que usa rem) crecen en la misma proporción.
 */

export type TamanoLetra = 'normal' | 'grande' | 'muy-grande'

export const CLAVE_TAMANO_LETRA = 'tp-tamano-letra'
const EVENTO_CAMBIO = 'tp-tamano-letra-cambio'

const PORCENTAJES: Record<TamanoLetra, string> = {
  normal: '100%',
  grande: '112.5%',
  'muy-grande': '125%',
}

export const OPCIONES_TAMANO_LETRA: ReadonlyArray<{ valor: TamanoLetra; nombre: string }> = [
  { valor: 'normal', nombre: 'Normal' },
  { valor: 'grande', nombre: 'Grande' },
  { valor: 'muy-grande', nombre: 'Muy grande' },
]

export function tamanoLetraValido(valor: unknown): TamanoLetra {
  return valor === 'grande' || valor === 'muy-grande' ? valor : 'normal'
}

export function porcentajeTamanoLetra(tamano: TamanoLetra): string {
  return PORCENTAJES[tamano]
}

/**
 * Script en línea para <head>: aplica el tamaño guardado antes de pintar la
 * página, para que no se vea primero pequeña y luego grande.
 */
export const SCRIPT_TAMANO_LETRA = `(function(){try{var p=${JSON.stringify({
  grande: PORCENTAJES.grande,
  'muy-grande': PORCENTAJES['muy-grande'],
})}[localStorage.getItem(${JSON.stringify(CLAVE_TAMANO_LETRA)})];if(p)document.documentElement.style.fontSize=p}catch(e){}})()`

/** Tamaño guardado en este equipo (solo navegador). */
export function leerTamanoLetra(): TamanoLetra {
  try {
    return tamanoLetraValido(window.localStorage.getItem(CLAVE_TAMANO_LETRA))
  } catch {
    return 'normal'
  }
}

/** Guarda y aplica el tamaño (solo navegador). */
export function guardarTamanoLetra(tamano: TamanoLetra): void {
  try {
    if (tamano === 'normal') window.localStorage.removeItem(CLAVE_TAMANO_LETRA)
    else window.localStorage.setItem(CLAVE_TAMANO_LETRA, tamano)
  } catch {
    // Sin almacenamiento (modo privado estricto): se aplica solo en esta pestaña.
  }
  document.documentElement.style.fontSize = tamano === 'normal' ? '' : PORCENTAJES[tamano]
  window.dispatchEvent(new Event(EVENTO_CAMBIO))
}

/** Avisa cuando cambia el tamaño en esta pestaña o en otra del mismo equipo. */
export function suscribirTamanoLetra(alCambiar: () => void): () => void {
  const enOtraPestana = (e: StorageEvent) => {
    if (e.key !== CLAVE_TAMANO_LETRA) return
    const tamano = tamanoLetraValido(e.newValue)
    document.documentElement.style.fontSize = tamano === 'normal' ? '' : PORCENTAJES[tamano]
    alCambiar()
  }
  window.addEventListener(EVENTO_CAMBIO, alCambiar)
  window.addEventListener('storage', enOtraPestana)
  return () => {
    window.removeEventListener(EVENTO_CAMBIO, alCambiar)
    window.removeEventListener('storage', enOtraPestana)
  }
}

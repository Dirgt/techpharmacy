/**
 * Montos en pesos colombianos como se escriben en Colombia: punto para los miles
 * y coma para los decimales ("1.250.000" o "12.345,50").
 *
 * Un campo type="number" del navegador lee "200.000" como 200 y "12,5" como 125,
 * por eso los montos se digitan en un campo de texto (CampoPesos) que usa estas
 * funciones. Son puras: las usan el navegador y las pruebas de node:test.
 *
 * "Canónico" es el número como texto con punto decimal y sin miles
 * ("1250000", "12345.5", o "12." mientras se escribe la coma).
 */

/** NUMERIC(12,2) de la base admite hasta 9.999.999.999,99. */
const MAX_DIGITOS_ENTEROS = 10

/**
 * Texto digitado → canónico. Ignora puntos, espacios, "$" y letras, así que
 * "200.000" y "$ 200000" dan "200000". Solo con `decimales` la coma inicia los
 * centavos (máximo dos).
 */
export function limpiarPesos(texto: string, decimales = false): string {
  const limpio = String(texto ?? '').replace(/[^\d,]/g, '')
  const coma = decimales ? limpio.indexOf(',') : -1
  const enteroCrudo = (coma === -1 ? limpio : limpio.slice(0, coma)).replace(/,/g, '')
  let entero = enteroCrudo.replace(/^0+(?=\d)/, '').slice(0, MAX_DIGITOS_ENTEROS)
  if (coma === -1) return entero
  const centavos = limpio.slice(coma + 1).replace(/,/g, '').slice(0, 2)
  if (entero === '') entero = '0'
  return `${entero}.${centavos}`
}

/** Canónico → texto con puntos de miles y coma decimal ("1.250.000", "12.345,5", "12,"). */
export function formatearPesos(canonico: string): string {
  if (!canonico) return ''
  const [entero, centavos] = canonico.split('.')
  const conMiles = entero.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return centavos === undefined ? conMiles : `${conMiles},${centavos}`
}

/** Canónico → número; vacío → null. */
export function numeroDePesos(canonico: string): number | null {
  if (!canonico) return null
  const n = Number(canonico)
  return Number.isFinite(n) ? n : null
}

/**
 * Valor guardado (número, o texto con punto decimal como el de un campo numérico)
 * → canónico. Sin `decimales` redondea a peso entero. Vacío o negativo → ''.
 */
export function pesosDesdeValor(
  valor: number | string | null | undefined,
  decimales = false
): string {
  if (valor === null || valor === undefined || valor === '') return ''
  const n = typeof valor === 'number' ? valor : Number(valor)
  if (!Number.isFinite(n) || n < 0) return ''
  if (!decimales) return String(Math.round(n))
  return String(Math.round(n * 100) / 100)
}

/**
 * Posición del cursor después de formatear: queda tras el mismo número de
 * dígitos (y coma) que tenía antes, aunque se hayan agregado o quitado puntos.
 */
export function cursorTrasFormatear(formateado: string, digitosAntes: number): number {
  if (digitosAntes <= 0) return 0
  let vistos = 0
  for (let i = 0; i < formateado.length; i++) {
    if (/[\d,]/.test(formateado[i])) {
      vistos++
      if (vistos === digitosAntes) return i + 1
    }
  }
  return formateado.length
}

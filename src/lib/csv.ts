/**
 * Archivos CSV que Excel en español (Colombia) abre bien: columnas separadas por
 * ";" (con "," Excel deja todo en una sola columna), coma decimal y la marca
 * UTF-8 al inicio para que las tildes no salgan dañadas ("JosÃ©").
 */

/** Texto que Excel tomaría como fórmula (=, +, @ o un "-" que no es número). */
const PARECE_FORMULA = /^(?:[=+@\t\r]|-(?!\d+(?:[.,]\d+)?$))/

/** Una celda: números con coma decimal; textos entre comillas si hace falta. */
export function celdaCsv(valor: unknown): string {
  if (valor === null || valor === undefined) return ''
  if (typeof valor === 'number') {
    if (!Number.isFinite(valor)) return ''
    return Number.isInteger(valor) ? String(valor) : String(valor).replace('.', ',')
  }
  let texto = String(valor)
  // Evita que un nombre como "=HIPERVINCULO(...)" se ejecute como fórmula al abrirlo.
  if (PARECE_FORMULA.test(texto)) texto = `'${texto}`
  if (/[;"\r\n]/.test(texto) || texto !== texto.trim()) {
    return `"${texto.replace(/"/g, '""')}"`
  }
  return texto
}

/** Una fila: celdas separadas por ";". */
export function filaCsv(valores: readonly unknown[]): string {
  return valores.map(celdaCsv).join(';')
}

/** Contenido completo con la marca UTF-8 y saltos de línea de Windows. */
export function textoCsv(filas: ReadonlyArray<readonly unknown[]>): string {
  return '\uFEFF' + filas.map(filaCsv).join('\r\n')
}

/** Descarga el archivo en el navegador. */
export function descargarCsv(nombreArchivo: string, filas: ReadonlyArray<readonly unknown[]>): void {
  const blob = new Blob([textoCsv(filas)], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const enlace = document.createElement('a')
  enlace.href = url
  enlace.download = nombreArchivo
  document.body.appendChild(enlace)
  enlace.click()
  document.body.removeChild(enlace)
  URL.revokeObjectURL(url)
}

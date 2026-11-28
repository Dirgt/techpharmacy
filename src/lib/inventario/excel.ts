/**
 * Plantilla e importación de inventario en Excel (.xlsx), en el navegador. Las
 * librerías se cargan solo al usarlas, así no pesan en el resto de la app.
 */
import {
  COLUMNAS_PLANTILLA,
  parseInventarioCsv,
  parseInventarioRegistros,
  type CsvInventarioRow,
  type CsvParseError,
} from './csv-import.ts'

export const NOMBRE_PLANTILLA_EXCEL = 'plantilla_inventario_techpharmacy.xlsx'

export const INSTRUCCIONES_PLANTILLA: readonly string[] = [
  'Escribe un producto por fila en la hoja "Inventario". Borra las dos filas de ejemplo.',
  'Solo "codigo" y "nombre" son obligatorias; las demás columnas pueden quedar vacías.',
  'Si un código ya existe, se actualizan sus datos y el stock queda con las cantidades del archivo (no se suman).',
  'Precios sin puntos ni signo $ (12000). Fechas como 2027-08-30 o 30/08/2027.',
  'Máximo 2.000 productos por archivo.',
]

/** Encabezado y filas de ejemplo de la hoja "Inventario". */
export function filasPlantillaInventario(): Array<Array<string | number>> {
  return [
    COLUMNAS_PLANTILLA.map((c) => c.clave),
    COLUMNAS_PLANTILLA.map((c) => c.ejemplos[0]),
    COLUMNAS_PLANTILLA.map((c) => c.ejemplos[1]),
  ]
}

/** Genera y descarga la plantilla .xlsx con una hoja de instrucciones. */
export async function descargarPlantillaExcel(): Promise<void> {
  const { default: writeXlsxFile } = await import('write-excel-file/browser')
  const [encabezado, ...ejemplos] = filasPlantillaInventario()
  const celdaEncabezado = (valor: string | number) => ({
    value: String(valor),
    fontWeight: 'bold' as const,
    textColor: '#FFFFFF',
    backgroundColor: '#047857',
    align: 'center' as const,
  })
  const celdaDato = (valor: string | number, i: number) =>
    COLUMNAS_PLANTILLA[i].tipo === 'numero'
      ? { value: Number(valor), type: Number }
      : { value: String(valor), type: String }

  const instrucciones = [
    [{ value: 'Cómo llenar la plantilla', fontWeight: 'bold' as const, fontSize: 14 }],
    ...INSTRUCCIONES_PLANTILLA.map((t) => [{ value: t, type: String, wrap: true }]),
    [],
    [
      { value: 'Columna', fontWeight: 'bold' as const },
      { value: 'Qué escribir', fontWeight: 'bold' as const },
    ],
    ...COLUMNAS_PLANTILLA.map((c) => [
      { value: c.clave, type: String },
      { value: c.ayuda, type: String, wrap: true },
    ]),
  ]

  await writeXlsxFile([
    {
      sheet: 'Inventario',
      data: [encabezado.map(celdaEncabezado), ...ejemplos.map((fila) => fila.map(celdaDato))],
      columns: COLUMNAS_PLANTILLA.map((c) => ({ width: c.clave === 'nombre' ? 36 : Math.max(14, c.clave.length + 4) })),
      stickyRowsCount: 1,
    },
    { sheet: 'Instrucciones', data: instrucciones, columns: [{ width: 26 }, { width: 80 }] },
  ]).toFile(NOMBRE_PLANTILLA_EXCEL)
}

/** Lee un archivo .xlsx o .csv de inventario y valida sus filas. */
export async function leerArchivoInventario(
  archivo: File
): Promise<{ rows: CsvInventarioRow[]; errors: CsvParseError[] }> {
  const nombre = archivo.name.toLowerCase()
  if (nombre.endsWith('.csv') || archivo.type === 'text/csv') {
    return parseInventarioCsv(await archivo.text())
  }
  if (!nombre.endsWith('.xlsx')) {
    return { rows: [], errors: [{ line: 1, message: 'Usa un archivo .xlsx (Excel) o .csv.' }] }
  }
  const { readSheet } = await import('read-excel-file/browser')
  try {
    // La hoja "Inventario" de la plantilla; si el archivo no la tiene, la primera.
    const datos = await readSheet(archivo, 'Inventario').catch(() => readSheet(archivo))
    return parseInventarioRegistros(datos as unknown[][], 1)
  } catch {
    return {
      rows: [],
      errors: [{ line: 1, message: 'No se pudo leer el archivo. Guárdalo como "Libro de Excel (.xlsx)" e inténtalo de nuevo.' }],
    }
  }
}

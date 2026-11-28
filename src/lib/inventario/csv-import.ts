/**
 * Importación de inventario desde plantilla (CSV o Excel). Ambos formatos pasan por
 * el mismo lector de filas, así las reglas y los mensajes de error son idénticos.
 */
export interface CsvInventarioRow {
  codigo: string
  nombre: string
  principio_activo?: string
  laboratorio?: string
  cajas: number
  blisters: number
  unidades: number
  precio_caja: number
  porcentaje_ganancia: number
  margen_blister: number
  margen_unidad: number
  precio_blister: number
  precio_unidad: number
  stock_minimo: number
  lote?: string
  fecha_vencimiento?: string | null
  ubicacion?: string
  seccion?: string
  registro_invima?: string
  blisters_por_caja: number
  unidades_por_blister: number
  requiere_formula: boolean
  iva_porcentaje: 0 | 5 | 19
}

export interface CsvParseError {
  line: number
  message: string
}

export interface ColumnaPlantilla {
  clave: string
  ayuda: string
  tipo: 'texto' | 'numero' | 'fecha'
  ejemplos: [string | number, string | number]
}

/** Columnas de la plantilla, en orden. Solo codigo y nombre son obligatorias. */
export const COLUMNAS_PLANTILLA: readonly ColumnaPlantilla[] = [
  { clave: 'codigo', tipo: 'texto', ayuda: 'Código de barras o código interno. Obligatorio.', ejemplos: ['7702057070112', '7703153000123'] },
  { clave: 'nombre', tipo: 'texto', ayuda: 'Nombre del producto como se vende. Obligatorio.', ejemplos: ['Acetaminofen 500mg Caja x 100', 'Ibuprofeno 400mg Caja x 50'] },
  { clave: 'principio_activo', tipo: 'texto', ayuda: 'Molécula; sirve para ofrecer equivalentes.', ejemplos: ['Acetaminofen', 'Ibuprofeno'] },
  { clave: 'laboratorio', tipo: 'texto', ayuda: 'Si no existe, se crea.', ejemplos: ['GENFAR', 'MK'] },
  { clave: 'cajas', tipo: 'numero', ayuda: 'Cajas cerradas en existencia (número entero).', ejemplos: [10, 6] },
  { clave: 'blisters', tipo: 'numero', ayuda: 'Blísteres o sobres sueltos (número entero).', ejemplos: [0, 2] },
  { clave: 'unidades', tipo: 'numero', ayuda: 'Unidades sueltas (número entero).', ejemplos: [0, 0] },
  { clave: 'precio_caja', tipo: 'numero', ayuda: 'Costo de compra de una caja, sin puntos ni signo $.', ejemplos: [12000, 18500] },
  { clave: 'porcentaje_ganancia', tipo: 'numero', ayuda: 'Margen sobre el precio de venta de la caja (25 = 25%).', ejemplos: [25, 30] },
  { clave: 'stock_minimo', tipo: 'numero', ayuda: 'Cajas mínimas antes de avisar "pedir".', ejemplos: [3, 2] },
  { clave: 'lote', tipo: 'texto', ayuda: 'Lote del fabricante.', ejemplos: ['L-2026A', 'IB-992'] },
  { clave: 'fecha_vencimiento', tipo: 'fecha', ayuda: 'AAAA-MM-DD o DD/MM/AAAA.', ejemplos: ['2027-08-30', '2027-11-15'] },
  { clave: 'ubicacion', tipo: 'texto', ayuda: 'Dónde está en la droguería.', ejemplos: ['Estante A1', 'Estante B2'] },
  { clave: 'seccion', tipo: 'texto', ayuda: 'Grupo o sección.', ejemplos: ['Analgesicos', 'Antiinflamatorios'] },
  { clave: 'registro_invima', tipo: 'texto', ayuda: 'Registro sanitario.', ejemplos: ['INVIMA-2024M-001', 'INVIMA-2023M-045'] },
  { clave: 'blisters_por_caja', tipo: 'numero', ayuda: 'Cuántos blísteres trae una caja (1 si no se fracciona).', ejemplos: [10, 5] },
  { clave: 'unidades_por_blister', tipo: 'numero', ayuda: 'Cuántas unidades trae un blíster (1 si no se fracciona).', ejemplos: [10, 10] },
  { clave: 'requiere_formula', tipo: 'texto', ayuda: 'SI o NO: pide fórmula médica al vender.', ejemplos: ['NO', 'SI'] },
  { clave: 'iva_porcentaje', tipo: 'numero', ayuda: '0, 5 o 19. La mayoría de medicamentos es 0.', ejemplos: [0, 0] },
]

export function generateInventarioCsvTemplate(): string {
  const fila = (i: 0 | 1) => COLUMNAS_PLANTILLA.map((c) => String(c.ejemplos[i])).join(';')
  return '\uFEFF' + [COLUMNAS_PLANTILLA.map((c) => c.clave).join(';'), fila(0), fila(1)].join('\n')
}

/** Máximo de productos por archivo (cada fila es una llamada a la base). */
export const MAX_FILAS_IMPORTACION = 2000

function normalizeHeader(raw: unknown): string {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, '_')
}

const pad2 = (n: number) => String(n).padStart(2, '0')

function fechaValida(y: number, m: number, d: number): string | null {
  const f = new Date(Date.UTC(y, m - 1, d))
  if (f.getUTCFullYear() !== y || f.getUTCMonth() !== m - 1 || f.getUTCDate() !== d) return null
  return `${y}-${pad2(m)}-${pad2(d)}`
}

/** Texto de una celda; los números enteros salen sin notación científica. */
export function textoCelda(valor: unknown): string {
  if (valor === null || valor === undefined) return ''
  if (typeof valor === 'number') {
    if (!Number.isFinite(valor)) return ''
    return Number.isInteger(valor) ? BigInt(valor).toString() : String(valor)
  }
  if (valor instanceof Date) {
    return Number.isNaN(valor.getTime())
      ? ''
      : `${valor.getUTCFullYear()}-${pad2(valor.getUTCMonth() + 1)}-${pad2(valor.getUTCDate())}`
  }
  if (typeof valor === 'boolean') return valor ? 'SI' : 'NO'
  return String(valor).trim()
}

/**
 * Número de una celda: undefined si está vacía y null si no es un número. Acepta
 * 12000, "12.000", "12.000,50", "12,5" y "$ 12.000" (formato colombiano).
 */
export function numeroCelda(valor: unknown): number | null | undefined {
  if (valor === null || valor === undefined) return undefined
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : null
  if (typeof valor === 'boolean' || valor instanceof Date) return null
  let s = String(valor).replace(/[$\s\u00a0]/g, '')
  if (!s) return undefined
  const negativo = s.startsWith('-')
  if (negativo) s = s.slice(1)
  const conPunto = s.includes('.')
  const conComa = s.includes(',')
  if (conPunto && conComa) {
    // El último separador es el decimal: 12.000,50 o 12,000.50.
    s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '')
  } else if (conPunto) {
    if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '')
  } else if (conComa) {
    s = /^\d{1,3}(,\d{3}){2,}$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.')
  }
  if (!/^\d+(\.\d+)?$/.test(s)) return null
  const n = Number(s)
  return negativo ? -n : n
}

/** Fecha AAAA-MM-DD de una celda: undefined si está vacía y null si no es válida. */
export function fechaCelda(valor: unknown): string | null | undefined {
  if (valor === null || valor === undefined) return undefined
  if (valor instanceof Date) return textoCelda(valor) || null
  if (typeof valor === 'number') {
    // Número de serie de Excel (días desde 1899-12-30), entre los años 1954 y 2119.
    if (!(valor > 20000 && valor < 80000)) return null
    return textoCelda(new Date(Math.round((valor - 25569) * 86400000))) || null
  }
  const t = String(valor).trim()
  if (!t) return undefined
  const iso = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
  if (iso) return fechaValida(Number(iso[1]), Number(iso[2]), Number(iso[3]))
  const dmy = t.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/)
  if (dmy) return fechaValida(Number(dmy[3]), Number(dmy[2]), Number(dmy[1]))
  return null
}

const SI = ['si', 'sí', 'true', '1', 'x', 'yes']

/** Un margen o IVA con formato de porcentaje en Excel llega como fracción (0,25). */
const comoPorcentaje = (n: number) => (n > 0 && n < 1 ? Math.round(n * 10000) / 100 : n)

const filaVacia = (fila: unknown[] | undefined) => !fila || fila.every((c) => textoCelda(c) === '')

/**
 * Valida las filas de una hoja (CSV o Excel). La primera fila no vacía son los
 * encabezados. `primeraLinea` es el número de línea de filas[0] para los mensajes.
 */
export function parseInventarioRegistros(
  filas: unknown[][],
  primeraLinea = 1
): { rows: CsvInventarioRow[]; errors: CsvParseError[] } {
  const iEnc = filas.findIndex((f) => !filaVacia(f))
  if (iEnc < 0) return { rows: [], errors: [{ line: 1, message: 'El archivo está vacío.' }] }
  const headers = filas[iEnc].map(normalizeHeader)
  if (!headers.includes('codigo') || !headers.includes('nombre')) {
    return {
      rows: [],
      errors: [{ line: primeraLinea + iEnc, message: 'Faltan las columnas obligatorias "codigo" y "nombre" en el encabezado.' }],
    }
  }
  const datos = filas
    .map((fila, i) => ({ fila, linea: primeraLinea + i }))
    .slice(iEnc + 1)
    .filter((x) => !filaVacia(x.fila))
  if (datos.length === 0) {
    return { rows: [], errors: [{ line: primeraLinea + iEnc, message: 'El archivo debe tener encabezados y al menos una fila de datos.' }] }
  }
  if (datos.length > MAX_FILAS_IMPORTACION) {
    return {
      rows: [],
      errors: [{ line: primeraLinea + iEnc, message: `El archivo tiene ${datos.length} productos; el máximo por archivo es ${MAX_FILAS_IMPORTACION.toLocaleString('es-CO')}. Divídelo en partes.` }],
    }
  }

  const rows: CsvInventarioRow[] = []
  const errors: CsvParseError[] = []
  const codigosVistos = new Map<string, number>()

  for (const { fila, linea } of datos) {
    const rec: Record<string, unknown> = {}
    headers.forEach((h, col) => {
      if (h) rec[h] = fila[col] ?? null
    })
    const error = (message: string) => errors.push({ line: linea, message })

    const codigo = textoCelda(rec.codigo)
    const nombre = textoCelda(rec.nombre)
    if (!codigo || !nombre) {
      error('Falta código o nombre del producto.')
      continue
    }
    if (codigo.length > 80 || nombre.length > 180) {
      error('El código admite 80 caracteres y el nombre 180.')
      continue
    }
    // Mismo criterio que la base: el código es único por droguería, tal cual se escribe.
    const repetido = codigosVistos.get(codigo)
    if (repetido) {
      error(`El código ${codigo} está repetido en el archivo (línea ${repetido}).`)
      continue
    }

    let invalida = ''
    const num = (clave: string, defecto: number) => {
      const v = numeroCelda(rec[clave])
      if (v === null) {
        invalida ||= `La columna "${clave}" debe ser un número (escribiste "${textoCelda(rec[clave])}").`
        return defecto
      }
      return v === undefined ? defecto : v
    }

    const cajas = num('cajas', 0)
    const blisters = num('blisters', 0)
    const unidades = num('unidades', 0)
    const precio_caja = num('precio_caja', 0)
    const precio_blister = num('precio_blister', 0)
    const precio_unidad = num('precio_unidad', 0)
    const margenCaja = comoPorcentaje(num('porcentaje_ganancia', 20))
    const margenBlister = comoPorcentaje(num('margen_blister', margenCaja))
    const margenUnidad = comoPorcentaje(num('margen_unidad', Math.max(margenCaja, 30)))
    const stockMinimo = num('stock_minimo', 2)
    const bpc = num('blisters_por_caja', 1)
    const upb = num('unidades_por_blister', 1)
    const ivaRaw = comoPorcentaje(num('iva_porcentaje', 0))
    if (invalida) {
      error(invalida)
      continue
    }

    if ([cajas, blisters, unidades, precio_caja, precio_blister, precio_unidad, stockMinimo].some((v) => v < 0)) {
      error('No se permiten cantidades o precios negativos.')
      continue
    }
    if (![cajas, blisters, unidades].every(Number.isInteger)) {
      error('Las cantidades (cajas, blísteres y unidades) deben ser números enteros.')
      continue
    }
    if ([margenCaja, margenBlister, margenUnidad].some((m) => m < 0 || m >= 100)) {
      error('El margen de ganancia debe estar entre 0 y 99.')
      continue
    }
    if (![0, 5, 19].includes(ivaRaw)) {
      error('El IVA debe ser 0, 5 o 19.')
      continue
    }

    const fecha = fechaCelda(rec.fecha_vencimiento)
    if (fecha === null) {
      error(`Fecha de vencimiento inválida ("${textoCelda(rec.fecha_vencimiento)}"). Usa AAAA-MM-DD o DD/MM/AAAA.`)
      continue
    }

    codigosVistos.set(codigo, linea)
    rows.push({
      codigo,
      nombre,
      principio_activo: textoCelda(rec.principio_activo),
      laboratorio: textoCelda(rec.laboratorio),
      cajas,
      blisters,
      unidades,
      precio_caja,
      porcentaje_ganancia: margenCaja,
      margen_blister: margenBlister,
      margen_unidad: margenUnidad,
      precio_blister,
      precio_unidad,
      stock_minimo: Math.max(0, Math.floor(stockMinimo)),
      lote: textoCelda(rec.lote),
      fecha_vencimiento: fecha ?? null,
      ubicacion: textoCelda(rec.ubicacion),
      seccion: textoCelda(rec.seccion),
      registro_invima: textoCelda(rec.registro_invima),
      blisters_por_caja: Math.max(1, Math.floor(bpc)),
      unidades_por_blister: Math.max(1, Math.floor(upb)),
      requiere_formula: rec.requiere_formula === true || SI.includes(textoCelda(rec.requiere_formula).toLowerCase()),
      iva_porcentaje: ivaRaw as 0 | 5 | 19,
    })
  }

  return { rows, errors }
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const result: string[] = []
  let current = ''
  let inQuotes = false

  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"'
        i++
      } else {
        inQuotes = !inQuotes
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim())
      current = ''
    } else {
      current += ch
    }
  }
  result.push(current.trim())
  return result
}

export function parseInventarioCsv(csvText: string): {
  rows: CsvInventarioRow[]
  errors: CsvParseError[]
} {
  const cleanText = csvText.replace(/^\uFEFF/, '')
  if (!cleanText.trim()) {
    return { rows: [], errors: [{ line: 1, message: 'El archivo CSV está vacío.' }] }
  }
  const lines = cleanText.split(/\r?\n/)
  // Excel a veces agrega "sep=;" como primera línea.
  const inicio = /^sep=.$/i.test(lines[0]?.trim() ?? '') ? 1 : 0
  const firstLine = lines.slice(inicio).find((l) => l.trim().length > 0) ?? ''
  const semiCount = (firstLine.match(/;/g) || []).length
  const commaCount = (firstLine.match(/,/g) || []).length
  const delimiter = semiCount >= commaCount ? ';' : ','
  const filas = lines.slice(inicio).map((l) => (l.trim() ? splitCsvLine(l, delimiter) : []))
  return parseInventarioRegistros(filas, inicio + 1)
}

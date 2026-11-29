const BOGOTA_TIME_ZONE = 'America/Bogota'
const BOGOTA_OFFSET = '-05:00'

export function getBogotaDateString(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: BOGOTA_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date)
}

export function getBogotaMonthString(date: Date = new Date()): string {
  return getBogotaDateString(date).slice(0, 7)
}

export function addDaysToDateOnly(dateOnly: string, days: number): string {
  const [year, month, day] = dateOnly.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day + days, 12))
  return date.toISOString().slice(0, 10)
}

export function getBogotaDayRange(dateOnly = getBogotaDateString()) {
  return {
    start: `${dateOnly}T00:00:00${BOGOTA_OFFSET}`,
    endExclusive: `${addDaysToDateOnly(dateOnly, 1)}T00:00:00${BOGOTA_OFFSET}`,
  }
}

export function getBogotaMonthRange(month = getBogotaMonthString()) {
  if (!/^\d{4}-\d{2}$/.test(month)) throw new Error('Mes inválido')
  const [year, monthNumber] = month.split('-').map(Number)
  if (monthNumber < 1 || monthNumber > 12) throw new Error('Mes inválido')
  const nextYear = monthNumber === 12 ? year + 1 : year
  const nextMonth = monthNumber === 12 ? 1 : monthNumber + 1
  return {
    start: `${month}-01T00:00:00${BOGOTA_OFFSET}`,
    endExclusive: `${nextYear}-${String(nextMonth).padStart(2, '0')}-01T00:00:00${BOGOTA_OFFSET}`,
  }
}

export function formatBogotaDateTime(value: string | Date): string {
  return new Intl.DateTimeFormat('es-CO', {
    timeZone: BOGOTA_TIME_ZONE,
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(typeof value === 'string' ? new Date(value) : value)
}

export function formatDateOnlyEsCO(dateOnly: string): string {
  const [year, month, day] = dateOnly.split('-').map(Number)
  return new Intl.DateTimeFormat('es-CO', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(year, month - 1, day))
}

// Fechas sin hora ("2026-12-15", columnas DATE). No se pasan por new Date(texto):
// eso las toma como medianoche UTC y en Colombia (UTC-5) se muestran un día antes.

const FECHA_SOLO_DIA = /^(\d{4})-(\d{2})-(\d{2})/
const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

/** "2026-12-15" → "15 dic 2026". Vacío o inválido → ''. */
export function formatearFechaCorta(dateOnly: string | null | undefined): string {
  const m = FECHA_SOLO_DIA.exec(dateOnly || '')
  if (!m) return ''
  const mes = MESES_CORTOS[Number(m[2]) - 1]
  return mes ? `${m[3]} ${mes} ${m[1]}` : ''
}

/** Días de `desde` a `hasta` (fechas sin hora); negativo si `hasta` ya pasó. */
export function diasEntreFechas(desde: string, hasta: string): number {
  const utc = (fecha: string) => {
    const [y, mo, d] = fecha.slice(0, 10).split('-').map(Number)
    return Date.UTC(y, mo - 1, d)
  }
  return Math.round((utc(hasta) - utc(desde)) / 86_400_000)
}

/** Texto del plazo de un crédito según los días que faltan (negativo = vencido). */
export function textoPlazo(dias: number): string {
  if (dias < 0) {
    const n = Math.abs(dias)
    return `Venció hace ${n} ${n === 1 ? 'día' : 'días'}`
  }
  if (dias === 0) return 'Vence hoy'
  if (dias === 1) return 'Vence mañana'
  return `Vence en ${dias} días`
}

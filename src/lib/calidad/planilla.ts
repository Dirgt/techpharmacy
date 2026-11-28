/**
 * Planilla de temperatura y humedad relativa (Resolución 1403 de 2007): dos
 * lecturas al día del área de almacenamiento y, si la sede la usa, de la nevera.
 * Los rangos por defecto son de referencia: cada sede los confirma con su director
 * técnico o regente y los ajusta en la app.
 */
export type Jornada = 'manana' | 'tarde'
export type AreaPlanilla = 'ambiente' | 'nevera'

export interface ConfigPlanilla {
  temp_min: number
  temp_max: number
  hum_max: number
  nevera: boolean
  nevera_min: number
  nevera_max: number
}

export const CONFIG_PLANILLA_DEFECTO: ConfigPlanilla = {
  temp_min: 15,
  temp_max: 30,
  hum_max: 70,
  nevera: false,
  nevera_min: 2,
  nevera_max: 8,
}

export const JORNADAS: readonly Jornada[] = ['manana', 'tarde']
export const ETIQUETA_JORNADA: Record<Jornada, string> = { manana: 'Mañana', tarde: 'Tarde' }
export const ETIQUETA_AREA: Record<AreaPlanilla, string> = {
  ambiente: 'Área de almacenamiento',
  nevera: 'Nevera (cadena de frío)',
}
/** Hora de Bogotá desde la que se avisa que falta la lectura de cada jornada. */
export const HORA_LIMITE: Record<Jornada, number> = { manana: 10, tarde: 16 }

const numero = (v: unknown, defecto: number) => {
  const n = typeof v === 'string' ? Number(v.replace(',', '.')) : Number(v)
  return Number.isFinite(n) ? n : defecto
}

/** Mezcla la configuración guardada con los valores por defecto. */
export function normalizarConfigPlanilla(raw: unknown): ConfigPlanilla {
  const c = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const d = CONFIG_PLANILLA_DEFECTO
  return {
    temp_min: numero(c.temp_min, d.temp_min),
    temp_max: numero(c.temp_max, d.temp_max),
    hum_max: numero(c.hum_max, d.hum_max),
    nevera: c.nevera === true || c.nevera === 'true',
    nevera_min: numero(c.nevera_min, d.nevera_min),
    nevera_max: numero(c.nevera_max, d.nevera_max),
  }
}

export function areasActivas(config: ConfigPlanilla): AreaPlanilla[] {
  return config.nevera ? ['ambiente', 'nevera'] : ['ambiente']
}

/** Hora y minutos actuales en Bogotá (formato 24 horas). */
export function horaBogota(fecha: Date = new Date()): { hora: number; minutos: number } {
  const partes = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/Bogota',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(fecha)
  const valor = (tipo: string) => Number(partes.find((p) => p.type === tipo)?.value ?? 0)
  return { hora: valor('hour') % 24, minutos: valor('minute') }
}

/** Jornada que corresponde a la hora: antes del mediodía es la mañana. */
export function jornadaSugerida(hora: number): Jornada {
  return hora < 12 ? 'manana' : 'tarde'
}

export interface RegistroHoy {
  jornada: string
  area: string
}

/** Lecturas de hoy que ya debieron tomarse y aún faltan. */
export function lecturasPendientes(p: {
  hora: number
  registros: RegistroHoy[]
  config: ConfigPlanilla
}): Array<{ jornada: Jornada; area: AreaPlanilla }> {
  const hechas = new Set(p.registros.map((r) => `${r.jornada}:${r.area}`))
  const faltan: Array<{ jornada: Jornada; area: AreaPlanilla }> = []
  for (const jornada of JORNADAS) {
    if (p.hora < HORA_LIMITE[jornada]) continue
    for (const area of areasActivas(p.config)) {
      if (!hechas.has(`${jornada}:${area}`)) faltan.push({ jornada, area })
    }
  }
  return faltan
}

/** Texto corto para el aviso: "Falta la lectura de la mañana (nevera)". */
export function textoPendientes(pendientes: Array<{ jornada: Jornada; area: AreaPlanilla }>): string {
  if (pendientes.length === 0) return ''
  const jornadas = Array.from(new Set(pendientes.map((p) => p.jornada)))
  const deQue = jornadas.map((j) => (j === 'manana' ? 'la mañana' : 'la tarde')).join(' y de ')
  const soloNevera = pendientes.every((p) => p.area === 'nevera')
  return `Falta registrar la temperatura de ${deQue}${soloNevera ? ' (nevera)' : ''}`
}

/** Compara una lectura con los rangos de la sede. */
export function evaluarLectura(
  lectura: { area: string; temperatura: number | null; humedad: number | null },
  config: ConfigPlanilla
): { temperaturaFuera: boolean; humedadFuera: boolean; mensaje: string | null } {
  const t = lectura.temperatura
  const h = lectura.humedad
  const enNevera = lectura.area === 'nevera'
  const min = enNevera ? config.nevera_min : config.temp_min
  const max = enNevera ? config.nevera_max : config.temp_max
  const temperaturaFuera = t !== null && Number.isFinite(t) && (t < min || t > max)
  const humedadFuera = !enNevera && h !== null && Number.isFinite(h) && h > config.hum_max
  const partes: string[] = []
  if (temperaturaFuera) partes.push(`temperatura fuera del rango ${min}–${max} °C`)
  if (humedadFuera) partes.push(`humedad por encima de ${config.hum_max}%`)
  return {
    temperaturaFuera,
    humedadFuera,
    mensaje: partes.length > 0 ? `Atención: ${partes.join(' y ')}. Anota la acción tomada en observaciones.` : null,
  }
}

/** Días del mes (AAAA-MM) hasta hoy si es el mes en curso; vacío si es un mes futuro. */
export function diasDelMes(mes: string, hoy: string): string[] {
  const [y, m] = mes.split('-').map(Number)
  if (!y || !m) return []
  const ultimo = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const dias: string[] = []
  for (let d = 1; d <= ultimo; d++) {
    const fecha = `${mes}-${String(d).padStart(2, '0')}`
    if (fecha > hoy) break
    dias.push(fecha)
  }
  return dias
}

/** Rango de fechas del mes para consultar la base. */
export function rangoMes(mes: string): { desde: string; hasta: string } {
  const [y, m] = mes.split('-').map(Number)
  const ultimo = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return { desde: `${mes}-01`, hasta: `${mes}-${String(ultimo).padStart(2, '0')}` }
}

export const claveLectura = (fecha: string, jornada: string, area: string) => `${fecha}:${jornada}:${area}`

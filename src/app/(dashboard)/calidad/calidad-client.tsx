'use client'

import { useEffect, useMemo, useState } from 'react'
import {
  Activity,
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  Droplets,
  LineChart,
  Pencil,
  Printer,
  Settings2,
  ShieldCheck,
  Snowflake,
  Sun,
  Sunset,
  Thermometer,
} from 'lucide-react'
import { toast } from '@/lib/toast'
import { createClient } from '@/lib/supabase/client'
import { mensajeErrorBD } from '@/lib/errors'
import { descargarCsv } from '@/lib/csv'
import { getBogotaDateString, getBogotaMonthString } from '@/lib/date/bogota'
import { invalidarAvisoPlanillaCache } from '@/components/calidad/aviso-planilla'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  ETIQUETA_AREA,
  ETIQUETA_JORNADA,
  HORA_LIMITE,
  JORNADAS,
  areasActivas,
  claveLectura,
  diasDelMes,
  evaluarLectura,
  horaBogota,
  jornadaSugerida,
  normalizarConfigPlanilla,
  rangoMes,
  type AreaPlanilla,
  type ConfigPlanilla,
  type Jornada,
} from '@/lib/calidad/planilla'

type Registro = {
  id: string
  fecha: string
  jornada: string
  area: string
  temperatura: number
  humedad: number | null
  observaciones: string | null
  registrado_nombre: string
  registrado_por: string | null
  created_at: string
}

type FiltroPlanilla = 'todos' | 'completos' | 'incompletos' | 'alertas'
type MetricaGrafica = 'ambiente_temp' | 'ambiente_hum' | 'nevera_temp'

const num = (texto: string) => {
  const n = Number(texto.replace(',', '.'))
  return texto.trim() !== '' && Number.isFinite(n) ? n : null
}

function clampPct(valor: number, min: number, max: number): number {
  if (max <= min) return 50
  const raw = ((valor - min) / (max - min)) * 100
  return Math.max(4, Math.min(96, Math.round(raw)))
}

function formatearMesLargo(mesIso: string): string {
  const [y, m] = mesIso.split('-').map(Number)
  if (!y || !m) return mesIso
  const fecha = new Date(Date.UTC(y, m - 1, 15, 12, 0, 0))
  return new Intl.DateTimeFormat('es-CO', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(fecha)
}

function diaSemanaCorto(fechaIso: string): string {
  const [y, m, d] = fechaIso.split('-').map(Number)
  if (!y || !m || !d) return ''
  const fecha = new Date(Date.UTC(y, m - 1, d, 12, 0, 0))
  return new Intl.DateTimeFormat('es-CO', {
    weekday: 'short',
    timeZone: 'UTC',
  })
    .format(fecha)
    .replace('.', '')
}

function LecturaCard({
  jornada,
  area,
  registro,
  config,
  puedeCorregir,
  sugerida,
  onGuardada,
}: {
  jornada: Jornada
  area: AreaPlanilla
  registro: Registro | undefined
  config: ConfigPlanilla
  puedeCorregir: boolean
  sugerida: boolean
  onGuardada: () => void
}) {
  const [editando, setEditando] = useState(!registro)
  const [temperatura, setTemperatura] = useState(registro ? String(registro.temperatura) : '')
  const [humedad, setHumedad] = useState(registro?.humedad != null ? String(registro.humedad) : '')
  const [observaciones, setObservaciones] = useState(registro?.observaciones || '')
  const [guardando, setGuardando] = useState(false)

  const enNevera = area === 'nevera'
  const t = num(temperatura)
  const h = num(humedad)
  const minTemp = enNevera ? config.nevera_min : config.temp_min
  const maxTemp = enNevera ? config.nevera_max : config.temp_max
  const aviso = evaluarLectura({ area, temperatura: t, humedad: h }, config)
  const valido = t !== null && (enNevera || h !== null)

  const esManana = jornada === 'manana'
  const JornadaIcon = enNevera ? Snowflake : esManana ? Sun : Sunset
  const horaMetaTexto = esManana ? 'Antes de las 10:00 a. m.' : 'Antes de las 4:00 p. m.'

  const tempPresets = enNevera
    ? [3, 4, 5, 6]
    : [19, 21, 23, 25]
  const humPresets = [50, 55, 60, 65]

  const ajustarValor = (
    actual: string,
    delta: number,
    baseDefecto: number,
    setter: (val: string) => void
  ) => {
    const parsed = num(actual)
    const base = parsed !== null ? parsed : baseDefecto
    const siguiente = Math.round((base + delta) * 10) / 10
    setter(String(siguiente))
  }

  const guardar = async () => {
    if (!valido || guardando) return
    setGuardando(true)
    try {
      const { error } = await createClient().rpc('registrar_lectura_ambiental', {
        p_jornada: jornada,
        p_area: area,
        p_temperatura: t as number,
        p_humedad: enNevera ? undefined : (h as number),
        p_observaciones: observaciones.trim() || undefined,
      })
      if (error) {
        toast.error(
          error.code
            ? mensajeErrorBD(error, 'No se pudo guardar la lectura.')
            : 'Sin conexión: no se guardó la lectura.'
        )
        return
      }
      if (aviso.mensaje) toast.warning(aviso.mensaje)
      else toast.success(`Lectura de la ${esManana ? 'mañana' : 'tarde'} registrada correctamente`)
      setEditando(false)
      onGuardada()
    } catch {
      toast.error('Sin conexión: no se guardó la lectura.')
    } finally {
      setGuardando(false)
    }
  }

  const evaluacionGuardada = registro
    ? evaluarLectura({ area, temperatura: registro.temperatura, humedad: registro.humedad }, config)
    : null
  const fueraGuardada = Boolean(
    evaluacionGuardada?.temperaturaFuera || evaluacionGuardada?.humedadFuera
  )

  return (
    <div
      className={`group relative overflow-hidden rounded-3xl border transition-all duration-200 p-5 sm:p-6 flex flex-col justify-between gap-4 ${
        registro && !editando
          ? fueraGuardada
            ? 'border-rose-200 bg-gradient-to-br from-rose-50/70 via-white to-white shadow-sm'
            : 'border-emerald-200/90 bg-gradient-to-br from-emerald-50/50 via-white to-white shadow-sm'
          : sugerida
            ? 'border-emerald-400 bg-white ring-4 ring-emerald-500/10 shadow-md'
            : 'border-slate-200/90 bg-white shadow-sm hover:border-slate-300'
      }`}
    >
      {/* Cabecera de la estación */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`rounded-2xl p-2.5 border shrink-0 ${
              enNevera
                ? 'bg-sky-50 text-sky-600 border-sky-200/80'
                : esManana
                  ? 'bg-amber-50 text-amber-600 border-amber-200/80'
                  : 'bg-indigo-50 text-indigo-600 border-indigo-200/80'
            }`}
          >
            <JornadaIcon className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-black text-slate-900 tracking-tight">
                {ETIQUETA_JORNADA[jornada]} · {enNevera ? 'Nevera' : 'Almacenamiento'}
              </h3>
              {sugerida && !registro && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-black uppercase tracking-wider text-emerald-800">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  Turno actual
                </span>
              )}
            </div>
            <p className="text-xs font-semibold text-slate-500 flex items-center gap-1.5 mt-0.5">
              <Clock className="h-3 w-3 text-slate-400" />
              {horaMetaTexto} • Rango {minTemp}–{maxTemp} °C
              {!enNevera && ` · ≤ ${config.hum_max}% HR`}
            </p>
          </div>
        </div>

        {registro && !editando && (
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-black border shrink-0 ${
              fueraGuardada
                ? 'bg-rose-100 text-rose-800 border-rose-200'
                : 'bg-emerald-100 text-emerald-800 border-emerald-200'
            }`}
          >
            {fueraGuardada ? (
              <>
                <AlertTriangle className="h-3.5 w-3.5" />
                Fuera de rango
              </>
            ) : (
              <>
                <CheckCircle2 className="h-3.5 w-3.5" />
                Conforme
              </>
            )}
          </span>
        )}
      </div>

      {/* Cuerpo: Lectura guardada vs Formulario interactivo */}
      {registro && !editando ? (
        <div className="space-y-4">
          <div className={`grid gap-3 ${enNevera ? 'grid-cols-1' : 'grid-cols-2'}`}>
            {/* Tile Temperatura */}
            <div
              className={`rounded-2xl border p-3.5 ${
                evaluacionGuardada?.temperaturaFuera
                  ? 'bg-rose-50/80 border-rose-200'
                  : 'bg-slate-50/80 border-slate-200/70'
              }`}
            >
              <div className="flex items-center justify-between text-xs font-bold text-slate-500">
                <span className="flex items-center gap-1">
                  <Thermometer className="h-3.5 w-3.5 text-emerald-600" />
                  Temperatura
                </span>
                <span>
                  {minTemp}–{maxTemp} °C
                </span>
              </div>
              <p
                className={`mt-1 text-2xl sm:text-3xl font-black tracking-tight ${
                  evaluacionGuardada?.temperaturaFuera ? 'text-rose-700' : 'text-slate-900'
                }`}
              >
                {registro.temperatura} <span className="text-base font-bold text-slate-500">°C</span>
              </p>
              <div className="mt-2.5 h-1.5 w-full rounded-full bg-slate-200/80 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    evaluacionGuardada?.temperaturaFuera ? 'bg-rose-500' : 'bg-emerald-500'
                  }`}
                  style={{ width: `${clampPct(registro.temperatura, minTemp, maxTemp)}%` }}
                />
              </div>
            </div>

            {/* Tile Humedad */}
            {!enNevera && (
              <div
                className={`rounded-2xl border p-3.5 ${
                  evaluacionGuardada?.humedadFuera
                    ? 'bg-rose-50/80 border-rose-200'
                    : 'bg-slate-50/80 border-slate-200/70'
                }`}
              >
                <div className="flex items-center justify-between text-xs font-bold text-slate-500">
                  <span className="flex items-center gap-1">
                    <Droplets className="h-3.5 w-3.5 text-sky-600" />
                    Humedad Rel.
                  </span>
                  <span>Máx {config.hum_max}%</span>
                </div>
                <p
                  className={`mt-1 text-2xl sm:text-3xl font-black tracking-tight ${
                    evaluacionGuardada?.humedadFuera ? 'text-rose-700' : 'text-slate-900'
                  }`}
                >
                  {registro.humedad ?? '—'}{' '}
                  <span className="text-base font-bold text-slate-500">% HR</span>
                </p>
                <div className="mt-2.5 h-1.5 w-full rounded-full bg-slate-200/80 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      evaluacionGuardada?.humedadFuera ? 'bg-rose-500' : 'bg-sky-500'
                    }`}
                    style={{ width: `${clampPct(registro.humedad ?? 0, 20, config.hum_max)}%` }}
                  />
                </div>
              </div>
            )}
          </div>

          {evaluacionGuardada?.mensaje && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-bold text-rose-800 flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600" />
              <span>{evaluacionGuardada.mensaje}</span>
            </div>
          )}

          {registro.observaciones && (
            <p className="rounded-xl bg-slate-50 border border-slate-200/70 px-3.5 py-2 text-xs font-semibold text-slate-700">
              <strong className="text-slate-900">Observación / Acción:</strong>{' '}
              {registro.observaciones}
            </p>
          )}

          <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-[11px] font-black text-white">
                {(registro.registrado_nombre || 'U').charAt(0).toUpperCase()}
              </span>
              <span className="font-bold text-slate-700 truncate">
                {registro.registrado_nombre}
              </span>
              <span className="text-slate-400">•</span>
              <span className="font-semibold text-slate-500 shrink-0">
                {new Date(registro.created_at).toLocaleTimeString('es-CO', {
                  hour: '2-digit',
                  minute: '2-digit',
                  timeZone: 'America/Bogota',
                })}
              </span>
            </div>

            {puedeCorregir && (
              <button
                type="button"
                onClick={() => setEditando(true)}
                className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-black text-emerald-700 hover:bg-emerald-50 transition-colors cursor-pointer shrink-0"
              >
                <Pencil className="h-3 w-3" />
                Corregir
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-3.5">
          <div className={`grid gap-3.5 ${enNevera ? 'grid-cols-1' : 'sm:grid-cols-2'}`}>
            {/* Campo Temperatura */}
            <div className="rounded-2xl border border-slate-200/90 bg-slate-50/60 p-3.5 space-y-2 focus-within:border-emerald-500 focus-within:bg-white transition-colors">
              <div className="flex items-center justify-between">
                <label className="text-xs font-black uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                  <Thermometer className="h-3.5 w-3.5 text-emerald-600" />
                  Temperatura
                </label>
                <span className="text-[11px] font-bold text-slate-400">
                  {minTemp} a {maxTemp} °C
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    ajustarValor(
                      temperatura,
                      -0.5,
                      Math.round((minTemp + maxTemp) / 2),
                      setTemperatura
                    )
                  }
                  className="h-10 w-9 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-sm font-black text-slate-700 shrink-0 cursor-pointer"
                  aria-label="Disminuir temperatura"
                >
                  −
                </button>
                <div className="relative flex-1">
                  <input
                    type="text"
                    inputMode="decimal"
                    value={temperatura}
                    onChange={(e) => setTemperatura(e.target.value)}
                    placeholder={`${Math.round((minTemp + maxTemp) / 2)}.0`}
                    className="w-full h-10 pl-3 pr-9 bg-white border border-slate-200 rounded-xl text-lg font-black text-slate-900 outline-none focus:border-emerald-500 text-center"
                  />
                  <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs font-black text-slate-400">
                    °C
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    ajustarValor(
                      temperatura,
                      0.5,
                      Math.round((minTemp + maxTemp) / 2),
                      setTemperatura
                    )
                  }
                  className="h-10 w-9 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-sm font-black text-slate-700 shrink-0 cursor-pointer"
                  aria-label="Aumentar temperatura"
                >
                  +
                </button>
              </div>

              <div className="flex flex-wrap gap-1 pt-0.5">
                {tempPresets.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setTemperatura(String(preset))}
                    className={`flex-1 py-1 rounded-lg text-xs font-black border transition-colors cursor-pointer ${
                      t === preset
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-white text-slate-600 border-slate-200/80 hover:border-emerald-300 hover:bg-emerald-50/50'
                    }`}
                  >
                    {preset}°
                  </button>
                ))}
              </div>
            </div>

            {/* Campo Humedad Relativa */}
            {!enNevera && (
              <div className="rounded-2xl border border-slate-200/90 bg-slate-50/60 p-3.5 space-y-2 focus-within:border-emerald-500 focus-within:bg-white transition-colors">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-black uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                    <Droplets className="h-3.5 w-3.5 text-sky-600" />
                    Humedad Rel.
                  </label>
                  <span className="text-[11px] font-bold text-slate-400">
                    Máx {config.hum_max}%
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => ajustarValor(humedad, -1, 55, setHumedad)}
                    className="h-10 w-9 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-sm font-black text-slate-700 shrink-0 cursor-pointer"
                    aria-label="Disminuir humedad"
                  >
                    −
                  </button>
                  <div className="relative flex-1">
                    <input
                      type="text"
                      inputMode="decimal"
                      value={humedad}
                      onChange={(e) => setHumedad(e.target.value)}
                      placeholder="55"
                      className="w-full h-10 pl-3 pr-9 bg-white border border-slate-200 rounded-xl text-lg font-black text-slate-900 outline-none focus:border-emerald-500 text-center"
                    />
                    <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs font-black text-slate-400">
                      %
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => ajustarValor(humedad, 1, 55, setHumedad)}
                    className="h-10 w-9 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-sm font-black text-slate-700 shrink-0 cursor-pointer"
                    aria-label="Aumentar humedad"
                  >
                    +
                  </button>
                </div>

                <div className="flex flex-wrap gap-1 pt-0.5">
                  {humPresets.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setHumedad(String(preset))}
                      className={`flex-1 py-1 rounded-lg text-xs font-black border transition-colors cursor-pointer ${
                        h === preset
                          ? 'bg-sky-600 text-white border-sky-600'
                          : 'bg-white text-slate-600 border-slate-200/80 hover:border-sky-300 hover:bg-sky-50/50'
                      }`}
                    >
                      {preset}%
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Feedback en vivo de validación sanitaria */}
          {valido && (
            <div
              className={`rounded-xl px-3.5 py-2 text-xs font-bold flex items-center gap-2 border ${
                aviso.mensaje
                  ? 'bg-rose-50 text-rose-800 border-rose-200'
                  : 'bg-emerald-50/80 text-emerald-800 border-emerald-200'
              }`}
            >
              {aviso.mensaje ? (
                <>
                  <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
                  <span>{aviso.mensaje}</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                  <span>
                    Lectura dentro de parámetros normativos ({minTemp}–{maxTemp} °C
                    {!enNevera && ` · ≤ ${config.hum_max}% HR`}).
                  </span>
                </>
              )}
            </div>
          )}

          <input
            type="text"
            value={observaciones}
            maxLength={300}
            onChange={(e) => setObservaciones(e.target.value)}
            placeholder={
              aviso.mensaje
                ? 'Obligatorio recomendado: anota la acción correctiva aplicada...'
                : 'Observaciones o acción correctiva (opcional)'
            }
            className={`w-full px-3.5 py-2.5 border rounded-xl text-sm font-medium outline-none transition-colors ${
              aviso.mensaje
                ? 'bg-rose-50/40 border-rose-300 focus:border-rose-500'
                : 'bg-slate-50/70 border-slate-200 focus:bg-white focus:border-emerald-500'
            }`}
          />

          <div className="flex gap-2.5 pt-0.5">
            {registro && (
              <button
                type="button"
                onClick={() => setEditando(false)}
                className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-bold cursor-pointer"
              >
                Cancelar
              </button>
            )}
            <button
              type="button"
              disabled={!valido || guardando}
              onClick={guardar}
              className="flex-1 py-2.5 px-4 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-sm font-black shadow-md shadow-emerald-600/15 transition-all disabled:opacity-45 disabled:shadow-none cursor-pointer disabled:cursor-not-allowed"
            >
              {guardando ? 'Guardando registro...' : 'Guardar lectura oficial'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

function CurvaTermohigrometrica({
  dias,
  porClave,
  config,
  metrica,
  onChangeMetrica,
}: {
  dias: string[]
  porClave: Map<string, Registro>
  config: ConfigPlanilla
  metrica: MetricaGrafica
  onChangeMetrica: (m: MetricaGrafica) => void
}) {
  const esHumedad = metrica === 'ambiente_hum'
  const esNevera = metrica === 'nevera_temp'
  const areaTarget: AreaPlanilla = esNevera ? 'nevera' : 'ambiente'

  const limiteMin = esHumedad ? 0 : esNevera ? config.nevera_min : config.temp_min
  const limiteMax = esHumedad
    ? config.hum_max
    : esNevera
      ? config.nevera_max
      : config.temp_max
  const unidad = esHumedad ? '%' : '°C'

  const puntos = useMemo(() => {
    return dias.map((fecha) => {
      const rm = porClave.get(claveLectura(fecha, 'manana', areaTarget))
      const rt = porClave.get(claveLectura(fecha, 'tarde', areaTarget))
      const vm = rm ? (esHumedad ? rm.humedad : rm.temperatura) : null
      const vt = rt ? (esHumedad ? rt.humedad : rt.temperatura) : null
      return {
        fecha,
        dia: fecha.slice(8),
        manana: vm !== null && Number.isFinite(vm) ? vm : null,
        tarde: vt !== null && Number.isFinite(vt) ? vt : null,
      }
    })
  }, [dias, porClave, areaTarget, esHumedad])

  const todosValores = puntos.flatMap((p) =>
    [p.manana, p.tarde].filter((v): v is number => v !== null)
  )

  const domainMin = esHumedad
    ? Math.max(0, Math.min(25, ...todosValores) - 5)
    : Math.min(limiteMin - 3, ...todosValores) - 1
  const domainMax = esHumedad
    ? Math.max(limiteMax + 10, ...todosValores) + 3
    : Math.max(limiteMax + 3, ...todosValores) + 1

  const width = 860
  const height = 230
  const padLeft = 44
  const padRight = 18
  const padTop = 18
  const padBottom = 30
  const plotW = width - padLeft - padRight
  const plotH = height - padTop - padBottom

  const xFor = (idx: number) =>
    puntos.length <= 1 ? padLeft + plotW / 2 : padLeft + (idx / (puntos.length - 1)) * plotW
  const yFor = (val: number) => {
    const span = Math.max(1, domainMax - domainMin)
    return padTop + plotH - ((val - domainMin) / span) * plotH
  }

  const buildPath = (key: 'manana' | 'tarde') => {
    const coords = puntos
      .map((p, idx) => (p[key] !== null ? { x: xFor(idx), y: yFor(p[key] as number) } : null))
      .filter((c): c is { x: number; y: number } => c !== null)
    if (coords.length === 0) return ''
    return coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ')
  }

  const yMaxLine = yFor(limiteMax)
  const yMinLine = yFor(limiteMin)
  const safeTop = Math.max(padTop, Math.min(yMaxLine, yMinLine))
  const safeBottom = Math.min(padTop + plotH, Math.max(yMaxLine, yMinLine))

  return (
    <section className="rounded-3xl border border-slate-200/80 bg-white p-5 sm:p-6 shadow-sm print:hidden">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-100">
        <div>
          <h2 className="text-lg font-black tracking-tight text-slate-900 flex items-center gap-2">
            <LineChart className="h-5 w-5 text-emerald-600" />
            Curva Termohigrométrica Mensual
          </h2>
          <p className="text-xs font-medium text-slate-500 mt-0.5">
            Trazabilidad gráfica de jornadas mañana vs tarde frente a los límites sanitarios permitidos
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => onChangeMetrica('ambiente_temp')}
              className={`rounded-lg px-3 py-1.5 text-xs font-black transition-all cursor-pointer ${
                metrica === 'ambiente_temp'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              Área (°C)
            </button>
            <button
              type="button"
              onClick={() => onChangeMetrica('ambiente_hum')}
              className={`rounded-lg px-3 py-1.5 text-xs font-black transition-all cursor-pointer ${
                metrica === 'ambiente_hum'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              Humedad (% HR)
            </button>
            {config.nevera && (
              <button
                type="button"
                onClick={() => onChangeMetrica('nevera_temp')}
                className={`rounded-lg px-3 py-1.5 text-xs font-black transition-all cursor-pointer ${
                  metrica === 'nevera_temp'
                    ? 'bg-white text-sky-700 shadow-sm'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Nevera (°C)
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Leyenda rápida */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-3 pb-2 text-xs font-bold text-slate-600">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
            Jornada Mañana
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-indigo-500" />
            Jornada Tarde
          </span>
          <span className="inline-flex items-center gap-1.5 text-rose-600">
            <span className="h-2.5 w-2.5 rounded-full bg-rose-500" />
            Fuera de rango
          </span>
        </div>
        <span className="text-slate-500">
          Franja normativa:{' '}
          <strong className="text-emerald-700">
            {esHumedad ? `Hasta ${limiteMax}% HR` : `${limiteMin} °C a ${limiteMax} °C`}
          </strong>
        </span>
      </div>

      {todosValores.length === 0 ? (
        <div className="py-10 flex flex-col items-center justify-center text-center rounded-2xl bg-slate-50/70 border border-dashed border-slate-200 mt-2">
          <div className="rounded-2xl bg-emerald-50 p-3 text-emerald-600 mb-2">
            <Activity className="h-6 w-6" />
          </div>
          <p className="text-sm font-black text-slate-800">Sin lecturas graficadas en este periodo</p>
          <p className="text-xs text-slate-500 mt-0.5 max-w-sm">
            Al guardar la temperatura y humedad del día se dibuja automáticamente la curva de control sanitario.
          </p>
        </div>
      ) : (
        <div className="w-full overflow-x-auto pt-1">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="w-full min-w-[600px] h-[220px]"
            role="img"
            aria-label="Curva termohigrométrica mensual"
          >
            {/* Franja verde normativa */}
            <rect
              x={padLeft}
              y={safeTop}
              width={plotW}
              height={Math.max(2, safeBottom - safeTop)}
              fill="#10b981"
              fillOpacity="0.07"
            />

            {/* Límite superior */}
            <line
              x1={padLeft}
              y1={yMaxLine}
              x2={padLeft + plotW}
              y2={yMaxLine}
              stroke="#f43f5e"
              strokeWidth="1.2"
              strokeDasharray="5 4"
            />
            <text
              x={padLeft - 6}
              y={yMaxLine + 4}
              textAnchor="end"
              className="fill-rose-600 text-[10px] font-bold"
            >
              {limiteMax}
              {unidad}
            </text>

            {/* Límite inferior (cuando aplica a temperatura) */}
            {!esHumedad && (
              <>
                <line
                  x1={padLeft}
                  y1={yMinLine}
                  x2={padLeft + plotW}
                  y2={yMinLine}
                  stroke="#0ea5e9"
                  strokeWidth="1.2"
                  strokeDasharray="5 4"
                />
                <text
                  x={padLeft - 6}
                  y={yMinLine + 4}
                  textAnchor="end"
                  className="fill-sky-600 text-[10px] font-bold"
                >
                  {limiteMin}
                  {unidad}
                </text>
              </>
            )}

            {/* Línea media guía */}
            <line
              x1={padLeft}
              y1={yFor((limiteMin + limiteMax) / 2)}
              x2={padLeft + plotW}
              y2={yFor((limiteMin + limiteMax) / 2)}
              stroke="#cbd5e1"
              strokeWidth="0.8"
              strokeDasharray="2 3"
            />

            {/* Curvas Mañana y Tarde */}
            <path
              d={buildPath('manana')}
              fill="none"
              stroke="#10b981"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d={buildPath('tarde')}
              fill="none"
              stroke="#6366f1"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Nodos y etiquetas de eje X */}
            {puntos.map((p, idx) => {
              const cx = xFor(idx)
              const mostrarDia =
                puntos.length <= 16 || idx === 0 || idx === puntos.length - 1 || (idx + 1) % 2 === 1
              const fueraM =
                p.manana !== null &&
                (esHumedad ? p.manana > limiteMax : p.manana < limiteMin || p.manana > limiteMax)
              const fueraT =
                p.tarde !== null &&
                (esHumedad ? p.tarde > limiteMax : p.tarde < limiteMin || p.tarde > limiteMax)

              return (
                <g key={p.fecha}>
                  {mostrarDia && (
                    <text
                      x={cx}
                      y={height - 8}
                      textAnchor="middle"
                      className="fill-slate-400 text-[10px] font-bold"
                    >
                      {p.dia}
                    </text>
                  )}
                  {p.manana !== null && (
                    <circle
                      cx={cx}
                      cy={yFor(p.manana)}
                      r={fueraM ? 4.5 : 3.5}
                      fill={fueraM ? '#e11d48' : '#10b981'}
                      stroke="#ffffff"
                      strokeWidth="1.5"
                    >
                      <title>{`Día ${p.dia} Mañana: ${p.manana} ${unidad}`}</title>
                    </circle>
                  )}
                  {p.tarde !== null && (
                    <circle
                      cx={cx}
                      cy={yFor(p.tarde)}
                      r={fueraT ? 4.5 : 3.5}
                      fill={fueraT ? '#e11d48' : '#6366f1'}
                      stroke="#ffffff"
                      strokeWidth="1.5"
                    >
                      <title>{`Día ${p.dia} Tarde: ${p.tarde} ${unidad}`}</title>
                    </circle>
                  )}
                </g>
              )
            })}
          </svg>
        </div>
      )}
    </section>
  )
}

export function CalidadClient({
  usuarioId,
  esAdmin,
  drogueriaNombre,
  nit,
}: {
  usuarioId: string | null
  esAdmin: boolean
  drogueriaNombre: string
  nit: string | null
}) {
  const hoy = getBogotaDateString()
  const [mes, setMes] = useState(() => getBogotaMonthString())
  const [version, setVersion] = useState(0)
  const [resultado, setResultado] = useState<{
    clave: string
    config: ConfigPlanilla
    registros: Registro[]
    error?: string
  } | null>(null)
  const [modalConfigAbierto, setModalConfigAbierto] = useState(false)
  const [filtroTabla, setFiltroTabla] = useState<FiltroPlanilla>('todos')
  const [metricaGrafica, setMetricaGrafica] = useState<MetricaGrafica>('ambiente_temp')

  const clave = `${mes}|${version}`
  const cargando = resultado?.clave !== clave

  // Lecturas del mes y rangos de la sede: dos consultas pequeñas.
  useEffect(() => {
    let activo = true
    const supabase = createClient()
    const { desde, hasta } = rangoMes(mes)
    void Promise.all([
      supabase.from('droguerias').select('config_ambiental').maybeSingle(),
      supabase
        .from('registros_ambientales')
        .select(
          'id, fecha, jornada, area, temperatura, humedad, observaciones, registrado_nombre, registrado_por, created_at'
        )
        .gte('fecha', desde)
        .lte('fecha', hasta)
        .order('fecha', { ascending: true })
        .limit(200),
    ]).then(([drog, regs]) => {
      if (!activo) return
      const error = drog.error || regs.error
      setResultado({
        clave,
        config: normalizarConfigPlanilla(drog.data?.config_ambiental),
        registros: (regs.data || []) as Registro[],
        error: error
          ? error.code
            ? 'No se pudo cargar la planilla.'
            : 'Sin conexión: no se pudo cargar la planilla.'
          : undefined,
      })
    })
    return () => {
      activo = false
    }
  }, [clave, mes])

  const config = resultado?.config ?? normalizarConfigPlanilla(null)
  const porClave = useMemo(() => {
    const mapa = new Map<string, Registro>()
    for (const r of resultado?.registros ?? []) {
      mapa.set(claveLectura(r.fecha, r.jornada, r.area), r)
    }
    return mapa
  }, [resultado])

  const areas = areasActivas(config)
  const horaActual = horaBogota().hora
  const jornadaActual = jornadaSugerida(horaActual)

  const recargar = () => {
    invalidarAvisoPlanillaCache()
    setVersion((v) => v + 1)
  }

  const esMesActual = mes === hoy.slice(0, 7)
  const dias = useMemo(() => diasDelMes(mes, hoy), [mes, hoy])

  // KPIs ejecutivos y clasificación diaria
  const resumenMes = useMemo(() => {
    const esperadasPorDia = JORNADAS.length * areas.length
    const totalEsperadas = dias.length * esperadasPorDia
    let totalRegistradas = 0
    let alertasCount = 0

    let sumTempAmb = 0
    let countTempAmb = 0
    let minTempAmb = Infinity
    let maxTempAmb = -Infinity

    let sumHumAmb = 0
    let countHumAmb = 0

    let sumTempNev = 0
    let countTempNev = 0

    let diasCompletos = 0
    let diasIncompletos = 0
    let diasConAlerta = 0

    const estadoPorDia = new Map<
      string,
      { completo: boolean; incompleto: boolean; tieneAlerta: boolean }
    >()

    for (const fecha of dias) {
      let hechasDia = 0
      let alertaDia = false

      for (const j of JORNADAS) {
        for (const a of areas) {
          const reg = porClave.get(claveLectura(fecha, j, a))
          if (reg) {
            hechasDia += 1
            totalRegistradas += 1
            const ev = evaluarLectura(
              { area: a, temperatura: reg.temperatura, humedad: reg.humedad },
              config
            )
            if (ev.temperaturaFuera || ev.humedadFuera) {
              alertasCount += 1
              alertaDia = true
            }
            if (a === 'ambiente') {
              sumTempAmb += reg.temperatura
              countTempAmb += 1
              if (reg.temperatura < minTempAmb) minTempAmb = reg.temperatura
              if (reg.temperatura > maxTempAmb) maxTempAmb = reg.temperatura
              if (reg.humedad !== null && Number.isFinite(reg.humedad)) {
                sumHumAmb += reg.humedad
                countHumAmb += 1
              }
            } else if (a === 'nevera') {
              sumTempNev += reg.temperatura
              countTempNev += 1
            }
          }
        }
      }

      const completo = hechasDia === esperadasPorDia
      const incompleto = !completo
      if (completo) diasCompletos += 1
      else diasIncompletos += 1
      if (alertaDia) diasConAlerta += 1

      estadoPorDia.set(fecha, { completo, incompleto, tieneAlerta: alertaDia })
    }

    const cumplimientoPct =
      totalEsperadas > 0 ? Math.min(100, Math.round((totalRegistradas / totalEsperadas) * 100)) : 100

    let hechasHoy = 0
    let mananaLista = true
    let tardeLista = true
    for (const a of areas) {
      if (porClave.get(claveLectura(hoy, 'manana', a))) hechasHoy += 1
      else mananaLista = false
      if (porClave.get(claveLectura(hoy, 'tarde', a))) hechasHoy += 1
      else tardeLista = false
    }

    return {
      esperadasPorDia,
      totalEsperadas,
      totalRegistradas,
      cumplimientoPct,
      alertasCount,
      promTempAmb: countTempAmb > 0 ? Math.round((sumTempAmb / countTempAmb) * 10) / 10 : null,
      minTempAmb: countTempAmb > 0 ? minTempAmb : null,
      maxTempAmb: countTempAmb > 0 ? maxTempAmb : null,
      promHumAmb: countHumAmb > 0 ? Math.round(sumHumAmb / countHumAmb) : null,
      promTempNev: countTempNev > 0 ? Math.round((sumTempNev / countTempNev) * 10) / 10 : null,
      hechasHoy,
      mananaLista,
      tardeLista,
      diasCompletos,
      diasIncompletos,
      diasConAlerta,
      estadoPorDia,
    }
  }, [dias, areas, porClave, config, hoy])

  const diasFiltrados = useMemo(() => {
    if (filtroTabla === 'todos') return dias
    return dias.filter((f) => {
      const st = resumenMes.estadoPorDia.get(f)
      if (!st) return true
      if (filtroTabla === 'completos') return st.completo
      if (filtroTabla === 'incompletos') return st.incompleto
      if (filtroTabla === 'alertas') return st.tieneAlerta
      return true
    })
  }, [dias, filtroTabla, resumenMes.estadoPorDia])

  const exportarPlanillaExcel = () => {
    const encabezados: string[] = [
      'Fecha',
      'Mañana Temp (°C)',
      'Mañana Humedad (% HR)',
      'Tarde Temp (°C)',
      'Tarde Humedad (% HR)',
    ]
    if (config.nevera) {
      encabezados.push('Nevera Mañana (°C)', 'Nevera Tarde (°C)')
    }
    encabezados.push('Estado Sanitario', 'Observaciones / Acciones', 'Responsable(s)')

    const filas: Array<readonly unknown[]> = [encabezados]

    for (const fecha of dias) {
      const ambM = porClave.get(claveLectura(fecha, 'manana', 'ambiente'))
      const ambT = porClave.get(claveLectura(fecha, 'tarde', 'ambiente'))
      const nevM = porClave.get(claveLectura(fecha, 'manana', 'nevera'))
      const nevT = porClave.get(claveLectura(fecha, 'tarde', 'nevera'))

      const presentes = [ambM, ambT, ...(config.nevera ? [nevM, nevT] : [])].filter(
        (r): r is Registro => Boolean(r)
      )
      const responsables = Array.from(new Set(presentes.map((r) => r.registrado_nombre))).join(', ')
      const obs = presentes
        .map((r) => r.observaciones)
        .filter(Boolean)
        .join(' | ')
      const st = resumenMes.estadoPorDia.get(fecha)
      const estadoTexto = st?.tieneAlerta
        ? 'FUERA DE RANGO'
        : st?.completo
          ? 'CONFORME'
          : 'PENDIENTE / INCOMPLETO'

      const fila: unknown[] = [
        fecha,
        ambM?.temperatura ?? '',
        ambM?.humedad ?? '',
        ambT?.temperatura ?? '',
        ambT?.humedad ?? '',
      ]
      if (config.nevera) {
        fila.push(nevM?.temperatura ?? '', nevT?.temperatura ?? '')
      }
      fila.push(estadoTexto, obs, responsables)
      filas.push(fila)
    }

    descargarCsv(`planilla_temperatura_${mes}.csv`, filas)
    toast.success('Planilla ambiental exportada a Excel (CSV)')
  }

  const metricaSegura: MetricaGrafica =
    metricaGrafica === 'nevera_temp' && !config.nevera ? 'ambiente_temp' : metricaGrafica

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      {/* 1. HERO EJECUTIVO DE CONTROL AMBIENTAL & CADENA DE FRÍO */}
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-slate-900 via-emerald-950 to-teal-950 p-6 sm:p-7 text-white shadow-xl shadow-slate-900/10 border border-emerald-500/20 print:hidden">
        <div className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full bg-emerald-500/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 left-1/3 h-64 w-64 rounded-full bg-teal-400/15 blur-3xl" />

        <div className="relative z-10 flex flex-col xl:flex-row xl:items-center justify-between gap-5">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 border border-emerald-400/30 px-3 py-1 text-xs font-bold text-emerald-200">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                Resolución 1403 de 2007 • INVIMA
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 border border-white/15 px-3 py-1 text-xs font-semibold text-slate-200">
                <Thermometer className="h-3.5 w-3.5 text-teal-300" />
                Área: {config.temp_min}–{config.temp_max} °C · ≤ {config.hum_max}% HR
              </span>
              {config.nevera && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-500/20 border border-sky-400/30 px-3 py-1 text-xs font-bold text-sky-200">
                  <Snowflake className="h-3.5 w-3.5 text-sky-300" />
                  Nevera: {config.nevera_min}–{config.nevera_max} °C
                </span>
              )}
            </div>

            <div>
              <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white">
                Temperatura, Humedad y Cadena de Frío
              </h1>
              <p className="mt-0.5 text-sm text-emerald-100/80">
                Registro diario por jornada, curva termohigrométrica y planilla oficial auditable para{' '}
                <strong className="text-white">{drogueriaNombre}</strong>.
              </p>
            </div>
          </div>

          {/* Botonera ejecutiva */}
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <div className="relative inline-flex items-center rounded-xl border border-white/20 bg-white/10 px-3 py-2 backdrop-blur-sm">
              <Calendar className="h-4 w-4 text-teal-300 mr-2 shrink-0" />
              <input
                type="month"
                value={mes}
                max={hoy.slice(0, 7)}
                onChange={(e) => e.target.value && setMes(e.target.value)}
                aria-label="Mes de la planilla"
                className="bg-transparent text-xs sm:text-sm font-black text-white outline-none cursor-pointer [&::-webkit-calendar-picker-indicator]:invert"
              />
            </div>

            {dias.length > 0 && (
              <button
                type="button"
                onClick={exportarPlanillaExcel}
                className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-2.5 text-xs sm:text-sm font-bold text-white backdrop-blur-sm transition-all hover:bg-white/20 cursor-pointer"
              >
                <Download className="h-4 w-4 text-emerald-300" />
                Exportar Excel
              </button>
            )}

            {esAdmin && (
              <button
                type="button"
                onClick={() => setModalConfigAbierto(true)}
                className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-2.5 text-xs sm:text-sm font-bold text-white backdrop-blur-sm transition-all hover:bg-white/20 cursor-pointer"
              >
                <Settings2 className="h-4 w-4 text-sky-300" />
                Rangos y Nevera
              </button>
            )}

            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-400 to-teal-400 px-5 py-2.5 text-xs sm:text-sm font-black text-slate-950 shadow-lg shadow-emerald-500/30 transition-all hover:from-emerald-300 hover:to-teal-300 hover:scale-[1.02] cursor-pointer"
            >
              <Printer className="h-4 w-4" />
              Imprimir Planilla
            </button>
          </div>
        </div>
      </section>

      {resultado?.error && !cargando && (
        <div className="rounded-2xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm font-bold text-rose-700 flex items-center gap-2 print:hidden">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{resultado.error}</span>
        </div>
      )}

      {/* 2. KPI CARDS DE INTELIGENCIA SANITARIA */}
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4 print:hidden">
        {/* KPI 1: Cumplimiento Mensual */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm transition-all hover:border-emerald-300 hover:shadow-md">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-black uppercase tracking-wider text-slate-500">
                Cumplimiento ({formatearMesLargo(mes)})
              </p>
              <p className="mt-1.5 text-2xl sm:text-3xl font-black tracking-tight text-slate-900">
                {resumenMes.cumplimientoPct}%
              </p>
            </div>
            <div className="rounded-2xl bg-emerald-50 p-3 text-emerald-600 border border-emerald-100">
              <ClipboardCheck className="h-5 w-5" />
            </div>
          </div>
          <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className={`h-full rounded-full transition-all duration-500 ${
                resumenMes.cumplimientoPct >= 90
                  ? 'bg-emerald-500'
                  : resumenMes.cumplimientoPct >= 60
                    ? 'bg-amber-500'
                    : 'bg-rose-500'
              }`}
              style={{ width: `${resumenMes.cumplimientoPct}%` }}
            />
          </div>
          <p className="mt-2.5 text-xs font-semibold text-slate-500">
            <strong className="text-slate-800">{resumenMes.totalRegistradas}</strong> de{' '}
            <strong className="text-slate-800">{resumenMes.totalEsperadas}</strong> lecturas esperadas
          </p>
        </div>

        {/* KPI 2: Estado de Hoy */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm transition-all hover:border-indigo-300 hover:shadow-md">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-black uppercase tracking-wider text-slate-500">
                Jornadas de Hoy
              </p>
              <p className="mt-1.5 text-2xl sm:text-3xl font-black tracking-tight text-slate-900">
                {resumenMes.hechasHoy}/{resumenMes.esperadasPorDia}{' '}
                <span className="text-sm font-bold text-slate-500">listas</span>
              </p>
            </div>
            <div className="rounded-2xl bg-indigo-50 p-3 text-indigo-600 border border-indigo-100">
              <Clock className="h-5 w-5" />
            </div>
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5 text-xs font-black">
            <span
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 border ${
                resumenMes.mananaLista
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : horaActual >= HORA_LIMITE.manana
                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                    : 'bg-slate-50 text-slate-600 border-slate-200'
              }`}
            >
              <Sun className="h-3.5 w-3.5" />
              Mañana: {resumenMes.mananaLista ? 'OK' : 'Pendiente'}
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 border ${
                resumenMes.tardeLista
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : horaActual >= HORA_LIMITE.tarde
                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                    : 'bg-slate-50 text-slate-600 border-slate-200'
              }`}
            >
              <Sunset className="h-3.5 w-3.5" />
              Tarde: {resumenMes.tardeLista ? 'OK' : 'Pendiente'}
            </span>
          </div>
        </div>

        {/* KPI 3: Promedio Termohigrométrico */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm transition-all hover:border-sky-300 hover:shadow-md">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-black uppercase tracking-wider text-slate-500">
                Promedio Almacenamiento
              </p>
              <p className="mt-1.5 text-2xl sm:text-3xl font-black tracking-tight text-slate-900">
                {resumenMes.promTempAmb !== null ? `${resumenMes.promTempAmb} °C` : '—'}
                {resumenMes.promHumAmb !== null && (
                  <span className="text-base font-bold text-sky-600">
                    {' '}
                    · {resumenMes.promHumAmb}% HR
                  </span>
                )}
              </p>
            </div>
            <div className="rounded-2xl bg-sky-50 p-3 text-sky-600 border border-sky-100">
              <Thermometer className="h-5 w-5" />
            </div>
          </div>
          <p className="mt-3.5 pt-2.5 border-t border-slate-100 text-xs font-semibold text-slate-500">
            {resumenMes.minTempAmb !== null && resumenMes.maxTempAmb !== null ? (
              <>
                Oscilación del mes: <strong className="text-slate-800">{resumenMes.minTempAmb} °C</strong> a{' '}
                <strong className="text-slate-800">{resumenMes.maxTempAmb} °C</strong>
              </>
            ) : (
              'Aún sin mediciones registradas en el mes'
            )}
          </p>
        </div>

        {/* KPI 4: Alertas y Cadena de Frío */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm transition-all hover:border-amber-300 hover:shadow-md">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-black uppercase tracking-wider text-slate-500">
                Control de Excursiones
              </p>
              <p className="mt-1.5 text-2xl sm:text-3xl font-black tracking-tight text-slate-900">
                {resumenMes.alertasCount === 0 ? (
                  <span className="text-emerald-700">0 Alertas</span>
                ) : (
                  <span className="text-rose-600">{resumenMes.alertasCount} Fuera</span>
                )}
              </p>
            </div>
            <div
              className={`rounded-2xl p-3 border ${
                resumenMes.alertasCount > 0
                  ? 'bg-rose-50 text-rose-600 border-rose-100'
                  : 'bg-emerald-50 text-emerald-600 border-emerald-100'
              }`}
            >
              {resumenMes.alertasCount > 0 ? (
                <AlertTriangle className="h-5 w-5" />
              ) : (
                <ShieldCheck className="h-5 w-5" />
              )}
            </div>
          </div>
          <div className="mt-3.5 pt-2.5 border-t border-slate-100 flex items-center justify-between text-xs">
            {config.nevera ? (
              <>
                <span className="font-semibold text-slate-500 flex items-center gap-1">
                  <Snowflake className="h-3.5 w-3.5 text-sky-500" />
                  Nevera prom.:
                </span>
                <span className="font-black text-sky-700">
                  {resumenMes.promTempNev !== null ? `${resumenMes.promTempNev} °C` : 'Sin datos'}
                </span>
              </>
            ) : (
              <>
                <span className="font-semibold text-slate-500">Cadena de frío: No activa</span>
                {esAdmin && (
                  <button
                    type="button"
                    onClick={() => setModalConfigAbierto(true)}
                    className="font-black text-emerald-700 hover:underline cursor-pointer"
                  >
                    Activar →
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </section>

      {/* 3. ESTACIÓN INTERACTIVA DE LECTURAS DE HOY */}
      {esMesActual && resultado && (
        <section className="space-y-3.5 print:hidden">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="text-lg font-black text-slate-900 tracking-tight">
                Estación de Registro de Hoy
              </h2>
              <p className="text-xs font-semibold text-slate-500">
                Usa los botones rápidos o escribe el valor del termohigrómetro digital de tu sede.
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 self-start sm:self-auto rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-700">
              <Clock className="h-3.5 w-3.5 text-emerald-600" />
              Jornada activa sugerida:{' '}
              <strong className="text-slate-900">{ETIQUETA_JORNADA[jornadaActual]}</strong>
            </span>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            {JORNADAS.flatMap((jornada) =>
              areas.map((area) => {
                const registro = porClave.get(claveLectura(hoy, jornada, area))
                return (
                  <LecturaCard
                    key={`${jornada}-${area}-${registro?.id ?? 'nuevo'}-${version}`}
                    jornada={jornada}
                    area={area}
                    registro={registro}
                    config={config}
                    sugerida={jornada === jornadaActual}
                    puedeCorregir={
                      esAdmin || (registro?.registrado_por === usuarioId && registro?.fecha === hoy)
                    }
                    onGuardada={recargar}
                  />
                )
              })
            )}
          </div>
        </section>
      )}

      {/* 4. CURVA TERMOHIGROMÉTRICA MENSUAL */}
      {!cargando && resultado && (
        <CurvaTermohigrometrica
          dias={dias}
          porClave={porClave}
          config={config}
          metrica={metricaSegura}
          onChangeMetrica={setMetricaGrafica}
        />
      )}

      {/* 5. PLANILLA OFICIAL MENSUAL (PANTALLA + IMPRESIÓN RESOLUCIÓN 1403) */}
      <section className="rounded-3xl border border-slate-200/80 bg-white shadow-sm overflow-hidden print:border-0 print:shadow-none print:rounded-none">
        {/* Cabecera exclusiva para impresión física / PDF */}
        <div className="hidden print:block px-2 pb-4 border-b border-black mb-3">
          <h1 className="text-xl font-black text-black uppercase">
            Planilla de Control de Temperatura y Humedad Relativa
          </h1>
          <p className="text-sm font-bold text-black mt-0.5">
            {drogueriaNombre}
            {nit ? ` · NIT ${nit}` : ''} · Periodo: {mes} · Resolución 1403 de 2007
          </p>
          <p className="text-xs text-black mt-0.5">
            Rangos normativos de la sede: Área de almacenamiento {config.temp_min}–{config.temp_max} °C,
            humedad relativa hasta {config.hum_max}%
            {config.nevera
              ? `; Nevera (cadena de frío) ${config.nevera_min}–${config.nevera_max} °C`
              : ''}
            .
          </p>
        </div>

        {/* Barra de control y filtros en pantalla */}
        <div className="p-5 sm:p-6 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-4 print:hidden">
          <div>
            <h2 className="text-lg font-black text-slate-900 tracking-tight">
              Bitácora Oficial del Mes ({formatearMesLargo(mes)})
            </h2>
            <p className="text-xs font-medium text-slate-500 mt-0.5">
              En rojo se resaltan lecturas fuera del rango permitido; el botón Imprimir genera el formato oficial para firma.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'todos', label: `Todos (${dias.length})` },
                { id: 'completos', label: `Al día (${resumenMes.diasCompletos})` },
                { id: 'incompletos', label: `Pendientes (${resumenMes.diasIncompletos})` },
                { id: 'alertas', label: `Fuera de rango (${resumenMes.diasConAlerta})` },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFiltroTabla(f.id)}
                className={`rounded-xl px-3 py-1.5 text-xs font-black transition-colors cursor-pointer ${
                  filtroTabla === f.id
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {cargando ? (
          <div className="p-8 space-y-3 animate-pulse print:hidden">
            <div className="h-10 w-full rounded-xl bg-slate-100" />
            <div className="h-10 w-full rounded-xl bg-slate-50" />
            <div className="h-10 w-full rounded-xl bg-slate-100" />
          </div>
        ) : (
          <>
            {/* Tabla interactiva en pantalla (aplica filtro visual) */}
            <div className="overflow-x-auto print:hidden">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50/90 text-xs font-black uppercase tracking-wider text-slate-500 border-b border-slate-200/80">
                  <tr>
                    <th className="px-4 py-3">Día</th>
                    {JORNADAS.map((j) => (
                      <th key={j} className="px-4 py-3">
                        {ETIQUETA_JORNADA[j]} (°C / HR)
                      </th>
                    ))}
                    {config.nevera &&
                      JORNADAS.map((j) => (
                        <th key={`n-${j}`} className="px-4 py-3">
                          Nevera {ETIQUETA_JORNADA[j]}
                        </th>
                      ))}
                    <th className="px-4 py-3">Estado</th>
                    <th className="px-4 py-3">Observaciones</th>
                    <th className="px-4 py-3">Responsable</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {diasFiltrados.map((fecha) => (
                    <FilaPlanillaPantalla
                      key={fecha}
                      fecha={fecha}
                      hoy={hoy}
                      config={config}
                      porClave={porClave}
                      estadoDia={resumenMes.estadoPorDia.get(fecha)}
                    />
                  ))}
                  {diasFiltrados.length === 0 && (
                    <tr>
                      <td colSpan={9} className="px-4 py-10 text-center text-sm font-bold text-slate-500">
                        No hay días que coincidan con el filtro seleccionado.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Tabla oficial completa exclusiva para impresión (siempre incluye todos los días del mes) */}
            <div className="hidden print:block">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="border-b-2 border-black font-black text-black">
                    <th className="py-1.5 px-2 border border-slate-400">Día</th>
                    {JORNADAS.map((j) => (
                      <th key={j} className="py-1.5 px-2 border border-slate-400">
                        {ETIQUETA_JORNADA[j]} °C / HR %
                      </th>
                    ))}
                    {config.nevera &&
                      JORNADAS.map((j) => (
                        <th key={`np-${j}`} className="py-1.5 px-2 border border-slate-400">
                          Nevera {ETIQUETA_JORNADA[j].toLowerCase()} °C
                        </th>
                      ))}
                    <th className="py-1.5 px-2 border border-slate-400">Observaciones</th>
                    <th className="py-1.5 px-2 border border-slate-400">Responsable</th>
                  </tr>
                </thead>
                <tbody>
                  {dias.map((fecha) => (
                    <FilaPlanillaImpresion
                      key={`print-${fecha}`}
                      fecha={fecha}
                      config={config}
                      porClave={porClave}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        <div className="hidden print:grid grid-cols-2 gap-8 px-2 pt-10 text-sm text-black">
          <p>Firma del director técnico o regente: ______________________</p>
          <p>Fecha de revisión: ______________________</p>
        </div>
      </section>

      {/* MODAL DE CONFIGURACIÓN DE RANGOS Y CADENA DE FRÍO */}
      {esAdmin && modalConfigAbierto && (
        <ConfigPlanillaModal
          open={modalConfigAbierto}
          onOpenChange={setModalConfigAbierto}
          config={config}
          onGuardada={() => {
            setModalConfigAbierto(false)
            recargar()
          }}
        />
      )}
    </div>
  )
}

function FilaPlanillaPantalla({
  fecha,
  hoy,
  config,
  porClave,
  estadoDia,
}: {
  fecha: string
  hoy: string
  config: ConfigPlanilla
  porClave: Map<string, Registro>
  estadoDia?: { completo: boolean; incompleto: boolean; tieneAlerta: boolean }
}) {
  const lecturas = JORNADAS.flatMap((j) =>
    areasActivas(config).map((a) => porClave.get(claveLectura(fecha, j, a)))
  )
  const presentes = lecturas.filter((r): r is Registro => Boolean(r))
  const responsables = Array.from(new Set(presentes.map((r) => r.registrado_nombre))).join(', ')
  const observaciones = presentes
    .map((r) => r.observaciones)
    .filter(Boolean)
    .join(' · ')
  const esHoy = fecha === hoy
  const vencida = fecha < hoy

  const celda = (jornada: Jornada, area: AreaPlanilla) => {
    const r = porClave.get(claveLectura(fecha, jornada, area))
    if (!r) {
      return (
        <span
          className={`inline-flex rounded-md px-2 py-0.5 text-xs font-bold ${
            vencida ? 'bg-amber-50 text-amber-700 border border-amber-200/80' : 'text-slate-400'
          }`}
        >
          {vencida ? 'Sin registro' : '—'}
        </span>
      )
    }
    const e = evaluarLectura({ area, temperatura: r.temperatura, humedad: r.humedad }, config)
    const alerta = e.temperaturaFuera || e.humedadFuera
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-black border ${
          alerta
            ? 'bg-rose-50 text-rose-700 border-rose-200'
            : 'bg-slate-50 text-slate-800 border-slate-200/70'
        }`}
      >
        <span className={e.temperaturaFuera ? 'text-rose-700 underline' : ''}>
          {r.temperatura} °C
        </span>
        {area === 'ambiente' && (
          <>
            <span className="text-slate-300">·</span>
            <span className={e.humedadFuera ? 'text-rose-700 underline' : 'text-sky-700'}>
              {r.humedad ?? '—'}%
            </span>
          </>
        )}
      </span>
    )
  }

  return (
    <tr className={esHoy ? 'bg-emerald-50/40' : 'hover:bg-slate-50/60 transition-colors'}>
      <td className="px-4 py-3 whitespace-nowrap">
        <div className="flex items-center gap-2">
          <span className="font-black text-slate-900">{fecha.slice(8)}</span>
          <span className="text-xs font-semibold uppercase text-slate-400">
            {diaSemanaCorto(fecha)}
          </span>
          {esHoy && (
            <span className="rounded-md bg-emerald-600 px-1.5 py-0.5 text-[10px] font-black uppercase text-white">
              Hoy
            </span>
          )}
        </div>
      </td>
      {JORNADAS.map((j) => (
        <td key={j} className="px-4 py-3 whitespace-nowrap">
          {celda(j, 'ambiente')}
        </td>
      ))}
      {config.nevera &&
        JORNADAS.map((j) => (
          <td key={`n-${j}`} className="px-4 py-3 whitespace-nowrap">
            {celda(j, 'nevera')}
          </td>
        ))}
      <td className="px-4 py-3 whitespace-nowrap">
        {estadoDia?.tieneAlerta ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-black text-rose-800">
            <AlertTriangle className="h-3 w-3" />
            Alerta
          </span>
        ) : estadoDia?.completo ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-black text-emerald-800">
            <CheckCircle2 className="h-3 w-3" />
            Completo
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-xs font-bold text-amber-800">
            Incompleto
          </span>
        )}
      </td>
      <td className="px-4 py-3 text-xs font-medium text-slate-600 max-w-[260px]">
        {observaciones || <span className="text-slate-300">—</span>}
      </td>
      <td className="px-4 py-3 text-xs font-bold text-slate-700">
        {responsables || <span className="text-slate-300">—</span>}
      </td>
    </tr>
  )
}

function FilaPlanillaImpresion({
  fecha,
  config,
  porClave,
}: {
  fecha: string
  config: ConfigPlanilla
  porClave: Map<string, Registro>
}) {
  const lecturas = JORNADAS.flatMap((j) =>
    areasActivas(config).map((a) => porClave.get(claveLectura(fecha, j, a)))
  )
  const presentes = lecturas.filter((r): r is Registro => Boolean(r))
  const responsables = Array.from(new Set(presentes.map((r) => r.registrado_nombre))).join(', ')
  const observaciones = presentes
    .map((r) => r.observaciones)
    .filter(Boolean)
    .join(' · ')

  const celda = (jornada: Jornada, area: AreaPlanilla) => {
    const r = porClave.get(claveLectura(fecha, jornada, area))
    if (!r) return '—'
    const e = evaluarLectura({ area, temperatura: r.temperatura, humedad: r.humedad }, config)
    const marca = e.temperaturaFuera || e.humedadFuera ? ' (!)' : ''
    return area === 'ambiente'
      ? `${r.temperatura} °C / ${r.humedad ?? '—'}%${marca}`
      : `${r.temperatura} °C${marca}`
  }

  return (
    <tr>
      <td className="py-1 px-2 border border-slate-300 font-bold text-black">{fecha.slice(8)}</td>
      {JORNADAS.map((j) => (
        <td key={j} className="py-1 px-2 border border-slate-300 text-black">
          {celda(j, 'ambiente')}
        </td>
      ))}
      {config.nevera &&
        JORNADAS.map((j) => (
          <td key={`np-${j}`} className="py-1 px-2 border border-slate-300 text-black">
            {celda(j, 'nevera')}
          </td>
        ))}
      <td className="py-1 px-2 border border-slate-300 text-black">{observaciones}</td>
      <td className="py-1 px-2 border border-slate-300 text-black">{responsables}</td>
    </tr>
  )
}

function ConfigPlanillaModal({
  open,
  onOpenChange,
  config,
  onGuardada,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  config: ConfigPlanilla
  onGuardada: () => void
}) {
  const [valores, setValores] = useState({
    temp_min: String(config.temp_min),
    temp_max: String(config.temp_max),
    hum_max: String(config.hum_max),
    nevera_min: String(config.nevera_min),
    nevera_max: String(config.nevera_max),
  })
  const [nevera, setNevera] = useState(config.nevera)
  const [guardando, setGuardando] = useState(false)

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault()
    const numeros = Object.fromEntries(Object.entries(valores).map(([k, v]) => [k, num(v)]))
    if (Object.values(numeros).some((v) => v === null)) {
      toast.error('Escribe todos los rangos como números válidos')
      return
    }
    setGuardando(true)
    try {
      const { error } = await createClient().rpc('actualizar_config_ambiental', {
        p_config: { ...numeros, nevera },
      })
      if (error) {
        toast.error(
          error.code
            ? mensajeErrorBD(error, 'No se pudieron guardar los rangos.')
            : 'Sin conexión: no se guardaron los rangos.'
        )
        return
      }
      toast.success('Rangos normativos de la sede actualizados')
      onGuardada()
    } catch {
      toast.error('Sin conexión: no se guardaron los rangos.')
    } finally {
      setGuardando(false)
    }
  }

  const campo = (clave: keyof typeof valores, etiqueta: string, sufijo: string) => (
    <label className="flex flex-col gap-1">
      <span className="text-xs font-black uppercase tracking-wider text-slate-600">
        {etiqueta}
      </span>
      <div className="relative">
        <input
          type="text"
          inputMode="decimal"
          value={valores[clave]}
          onChange={(e) => setValores((v) => ({ ...v, [clave]: e.target.value }))}
          className="w-full h-10 pl-3.5 pr-10 bg-slate-50/80 focus:bg-white border border-slate-200 rounded-xl text-sm font-black text-slate-900 outline-none focus:border-emerald-500"
        />
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">
          {sufijo}
        </span>
      </div>
    </label>
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl w-[calc(100vw-1.5rem)] max-h-[92vh] overflow-y-auto p-0 sm:p-0 gap-0 rounded-3xl border-0 shadow-2xl [&>button]:text-white [&>button]:opacity-80 [&>button]:hover:opacity-100">
        <div className="bg-gradient-to-r from-slate-900 via-emerald-950 to-teal-950 px-6 py-4 rounded-t-3xl text-white">
          <DialogHeader>
            <DialogTitle className="text-lg sm:text-xl font-black text-white flex items-center gap-2.5 pr-6">
              <div className="rounded-xl bg-emerald-500/20 border border-emerald-400/30 p-2 text-emerald-300 shrink-0">
                <Settings2 className="h-4 w-4 sm:h-5 sm:w-5" />
              </div>
              Parámetros Sanitarios y Cadena de Frío
            </DialogTitle>
            <DialogDescription className="text-emerald-100/80 text-xs">
              Confirma estos límites con el director técnico o regente farmacéutico de la sede ({ETIQUETA_AREA.ambiente}).
            </DialogDescription>
          </DialogHeader>
        </div>

        <form onSubmit={guardar} className="p-5 sm:p-6 space-y-4 bg-white rounded-b-3xl">
          <div className="space-y-2.5">
            <p className="text-xs font-black uppercase tracking-wider text-emerald-700 flex items-center gap-1.5">
              <Thermometer className="h-3.5 w-3.5" />
              Área de Almacenamiento General
            </p>
            <div className="grid gap-3 sm:grid-cols-3">
              {campo('temp_min', 'Temp. Mínima', '°C')}
              {campo('temp_max', 'Temp. Máxima', '°C')}
              {campo('hum_max', 'Humedad Máx.', '%')}
            </div>
          </div>

          <div
            className={`rounded-2xl border p-4 transition-colors space-y-3 ${
              nevera ? 'border-sky-200 bg-sky-50/50' : 'border-slate-200 bg-slate-50/60'
            }`}
          >
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={nevera}
                onChange={(e) => setNevera(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-emerald-600 rounded cursor-pointer"
              />
              <div>
                <span className="block text-sm font-black text-slate-900 flex items-center gap-1.5">
                  <Snowflake className="h-4 w-4 text-sky-600" />
                  Habilitar Nevera (Cadena de Frío)
                </span>
                <span className="block text-xs font-medium text-slate-500 mt-0.5">
                  Actívalo si almacenas medicamentos termolábiles (insulinas, vacunas, biológicos entre 2 °C y 8 °C).
                </span>
              </div>
            </label>

            {nevera && (
              <div className="grid gap-3 sm:grid-cols-2 pt-2 border-t border-sky-200/70">
                {campo('nevera_min', 'Nevera Mínima', '°C')}
                {campo('nevera_max', 'Nevera Máxima', '°C')}
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs sm:text-sm font-bold text-slate-700 cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={guardando}
              className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs sm:text-sm font-black shadow-md shadow-emerald-600/20 disabled:opacity-50 cursor-pointer"
            >
              {guardando ? 'Guardando...' : 'Guardar Parámetros'}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

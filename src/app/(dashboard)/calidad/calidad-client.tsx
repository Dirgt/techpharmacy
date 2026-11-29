'use client'

import { useEffect, useMemo, useState } from 'react'
import { CheckCircle2, Printer, Settings2, Snowflake, Thermometer } from 'lucide-react'
import { toast } from '@/lib/toast'
import { createClient } from '@/lib/supabase/client'
import { mensajeErrorBD } from '@/lib/errors'
import { getBogotaDateString, getBogotaMonthString } from '@/lib/date/bogota'
import { invalidarAvisoPlanillaCache } from '@/components/calidad/aviso-planilla'
import {
  ETIQUETA_AREA,
  ETIQUETA_JORNADA,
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

const num = (texto: string) => {
  const n = Number(texto.replace(',', '.'))
  return texto.trim() !== '' && Number.isFinite(n) ? n : null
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
  const aviso = evaluarLectura({ area, temperatura: t, humedad: h }, config)
  const valido = t !== null && (enNevera || h !== null)
  const Icono = enNevera ? Snowflake : Thermometer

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
        toast.error(error.code ? mensajeErrorBD(error, 'No se pudo guardar la lectura.') : 'Sin conexión: no se guardó la lectura.')
        return
      }
      if (aviso.mensaje) toast.warning(aviso.mensaje)
      else toast.success(`Lectura de la ${jornada === 'manana' ? 'mañana' : 'tarde'} guardada`)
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
  const fuera = Boolean(evaluacionGuardada?.temperaturaFuera || evaluacionGuardada?.humedadFuera)

  return (
    <div
      className={`rounded-2xl border p-5 space-y-3 ${
        registro ? (fuera ? 'border-rose-200 bg-rose-50/50' : 'border-emerald-200 bg-emerald-50/40') : sugerida ? 'border-amber-300 bg-white' : 'border-slate-200 bg-white'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm font-black text-slate-800">
          <Icono className="h-4 w-4 text-slate-500" />
          {ETIQUETA_JORNADA[jornada]} · {ETIQUETA_AREA[area]}
        </p>
        {registro && !editando && <CheckCircle2 className={`h-5 w-5 ${fuera ? 'text-rose-500' : 'text-emerald-600'}`} />}
      </div>

      {registro && !editando ? (
        <>
          <p className="text-2xl font-black text-slate-900">
            {registro.temperatura} °C
            {!enNevera && registro.humedad != null && <span className="text-slate-500"> · {registro.humedad}% HR</span>}
          </p>
          {evaluacionGuardada?.mensaje && <p className="text-sm font-bold text-rose-700">{evaluacionGuardada.mensaje}</p>}
          {registro.observaciones && <p className="text-sm text-slate-600">Observación: {registro.observaciones}</p>}
          <div className="flex items-center justify-between gap-2 text-sm text-slate-500">
            <span>
              {registro.registrado_nombre} ·{' '}
              {new Date(registro.created_at).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Bogota' })}
            </span>
            {puedeCorregir && (
              <button type="button" onClick={() => setEditando(true)} className="font-bold text-indigo-600 hover:underline">
                Corregir
              </button>
            )}
          </div>
        </>
      ) : (
        <>
          <div className={`grid gap-3 ${enNevera ? 'grid-cols-1' : 'grid-cols-2'}`}>
            <label className="flex flex-col gap-1 text-sm font-bold text-slate-600">
              Temperatura (°C)
              <input
                type="text"
                inputMode="decimal"
                value={temperatura}
                onChange={(e) => setTemperatura(e.target.value)}
                placeholder={enNevera ? `${config.nevera_min} a ${config.nevera_max}` : `${config.temp_min} a ${config.temp_max}`}
                className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-lg font-black text-slate-900 outline-none focus:border-emerald-500"
              />
            </label>
            {!enNevera && (
              <label className="flex flex-col gap-1 text-sm font-bold text-slate-600">
                Humedad relativa (%)
                <input
                  type="text"
                  inputMode="decimal"
                  value={humedad}
                  onChange={(e) => setHumedad(e.target.value)}
                  placeholder={`Hasta ${config.hum_max}`}
                  className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-lg font-black text-slate-900 outline-none focus:border-emerald-500"
                />
              </label>
            )}
          </div>
          {aviso.mensaje && <p className="text-sm font-bold text-rose-700">{aviso.mensaje}</p>}
          <input
            type="text"
            value={observaciones}
            maxLength={300}
            onChange={(e) => setObservaciones(e.target.value)}
            placeholder="Observaciones o acción tomada (opcional)"
            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm outline-none focus:border-emerald-500"
          />
          <div className="flex gap-2">
            {registro && (
              <button
                type="button"
                onClick={() => setEditando(false)}
                className="flex-1 py-2.5 rounded-xl bg-slate-100 text-slate-700 text-sm font-bold"
              >
                Cancelar
              </button>
            )}
            <button
              type="button"
              disabled={!valido || guardando}
              onClick={guardar}
              className="flex-1 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-black disabled:opacity-50"
            >
              {guardando ? 'Guardando...' : 'Guardar lectura'}
            </button>
          </div>
        </>
      )}
    </div>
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
  const [editandoConfig, setEditandoConfig] = useState(false)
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
        .select('id, fecha, jornada, area, temperatura, humedad, observaciones, registrado_nombre, registrado_por, created_at')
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
        error: error ? (error.code ? 'No se pudo cargar la planilla.' : 'Sin conexión: no se pudo cargar la planilla.') : undefined,
      })
    })
    return () => {
      activo = false
    }
  }, [clave, mes])

  const config = resultado?.config ?? normalizarConfigPlanilla(null)
  const porClave = useMemo(() => {
    const mapa = new Map<string, Registro>()
    for (const r of resultado?.registros ?? []) mapa.set(claveLectura(r.fecha, r.jornada, r.area), r)
    return mapa
  }, [resultado])
  const areas = areasActivas(config)
  const jornadaActual = jornadaSugerida(horaBogota().hora)
  const recargar = () => {
    invalidarAvisoPlanillaCache()
    setVersion((v) => v + 1)
  }
  const esMesActual = mes === hoy.slice(0, 7)
  const dias = diasDelMes(mes, hoy)

  return (
    <div className="space-y-6">
      {resultado?.error && !cargando && (
        <p className="rounded-2xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm font-bold text-rose-700 print:hidden">
          {resultado.error}
        </p>
      )}

      {esMesActual && resultado && (
        <section className="space-y-3 print:hidden">
          <h2 className="text-lg font-black text-slate-900">Lecturas de hoy</h2>
          <div className="grid gap-4 md:grid-cols-2">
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
                    puedeCorregir={esAdmin || (registro?.registrado_por === usuarioId && registro?.fecha === hoy)}
                    onGuardada={recargar}
                  />
                )
              })
            )}
          </div>
        </section>
      )}

      {esAdmin && resultado && (
        <section className="rounded-2xl border border-slate-200 bg-white p-5 print:hidden">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-black text-slate-800 flex items-center gap-2">
                <Settings2 className="h-4 w-4" /> Rangos permitidos
              </p>
              <p className="text-sm text-slate-500">
                Área: {config.temp_min}–{config.temp_max} °C y humedad hasta {config.hum_max}%.
                {config.nevera ? ` Nevera: ${config.nevera_min}–${config.nevera_max} °C.` : ' Sin nevera.'} Confírmalos
                con tu director técnico o regente.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setEditandoConfig((v) => !v)}
              className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-sm font-bold text-slate-700 shrink-0"
            >
              {editandoConfig ? 'Cerrar' : 'Cambiar'}
            </button>
          </div>
          {editandoConfig && (
            <ConfigPlanillaForm
              config={config}
              onGuardada={() => {
                setEditandoConfig(false)
                recargar()
              }}
            />
          )}
        </section>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white overflow-hidden print:border-0">
        <div className="hidden print:block px-2 pb-3">
          <h1 className="text-xl font-black text-black">Planilla de control de temperatura y humedad relativa</h1>
          <p className="text-sm text-black">
            {drogueriaNombre}
            {nit ? ` · NIT ${nit}` : ''} · Mes {mes} · Resolución 1403 de 2007
          </p>
          <p className="text-sm text-black">
            Rangos: área {config.temp_min}–{config.temp_max} °C, humedad hasta {config.hum_max}%
            {config.nevera ? `; nevera ${config.nevera_min}–${config.nevera_max} °C` : ''}.
          </p>
        </div>

        <div className="p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 print:hidden">
          <div>
            <h2 className="text-lg font-black text-slate-900">Planilla del mes</h2>
            <p className="text-sm text-slate-500">En rojo: fuera de rango. Guión: lectura que no se registró.</p>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="month"
              value={mes}
              max={hoy.slice(0, 7)}
              onChange={(e) => e.target.value && setMes(e.target.value)}
              className="px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm font-bold text-slate-700"
              aria-label="Mes de la planilla"
            />
            <button
              type="button"
              onClick={() => window.print()}
              className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-black inline-flex items-center gap-2"
            >
              <Printer className="h-4 w-4" /> Imprimir
            </button>
          </div>
        </div>

        {cargando ? (
          <p className="p-6 text-sm font-bold text-slate-500 animate-pulse">Cargando planilla...</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left print:text-xs">
              <thead className="bg-slate-50 text-xs font-black text-slate-500 print:bg-white print:text-black">
                <tr>
                  <th className="px-3 py-2 border-b border-slate-200">Día</th>
                  {JORNADAS.map((j) => (
                    <th key={j} className="px-3 py-2 border-b border-slate-200">
                      {ETIQUETA_JORNADA[j]} °C / HR %
                    </th>
                  ))}
                  {config.nevera &&
                    JORNADAS.map((j) => (
                      <th key={`n-${j}`} className="px-3 py-2 border-b border-slate-200">
                        Nevera {ETIQUETA_JORNADA[j].toLowerCase()} °C
                      </th>
                    ))}
                  <th className="px-3 py-2 border-b border-slate-200">Observaciones</th>
                  <th className="px-3 py-2 border-b border-slate-200">Responsable</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {dias.map((fecha) => (
                  <FilaPlanilla key={fecha} fecha={fecha} hoy={hoy} config={config} porClave={porClave} />
                ))}
                {dias.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-3 py-8 text-center font-bold text-slate-500">
                      Este mes aún no empieza.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        <div className="hidden print:grid grid-cols-2 gap-8 px-2 pt-10 text-sm text-black">
          <p>Firma del director técnico o regente: ______________________</p>
          <p>Fecha de revisión: ______________________</p>
        </div>
      </section>
    </div>
  )
}

function FilaPlanilla({
  fecha,
  hoy,
  config,
  porClave,
}: {
  fecha: string
  hoy: string
  config: ConfigPlanilla
  porClave: Map<string, Registro>
}) {
  const lecturas = JORNADAS.flatMap((j) => areasActivas(config).map((a) => porClave.get(claveLectura(fecha, j, a))))
  const presentes = lecturas.filter((r): r is Registro => Boolean(r))
  const responsables = Array.from(new Set(presentes.map((r) => r.registrado_nombre))).join(', ')
  const observaciones = presentes.map((r) => r.observaciones).filter(Boolean).join(' · ')

  const celda = (jornada: Jornada, area: AreaPlanilla) => {
    const r = porClave.get(claveLectura(fecha, jornada, area))
    if (!r) {
      const vencida = fecha < hoy
      return <span className={vencida ? 'font-black text-amber-600' : 'text-slate-500'}>—</span>
    }
    const e = evaluarLectura({ area, temperatura: r.temperatura, humedad: r.humedad }, config)
    return (
      <span className="font-bold text-slate-800">
        <span className={e.temperaturaFuera ? 'font-black text-rose-700' : ''}>{r.temperatura}</span>
        {area === 'ambiente' && (
          <>
            {' / '}
            <span className={e.humedadFuera ? 'font-black text-rose-700' : ''}>{r.humedad ?? '—'}</span>
          </>
        )}
      </span>
    )
  }

  return (
    <tr className={fecha === hoy ? 'bg-emerald-50/40 print:bg-white' : ''}>
      <td className="px-3 py-2 font-black text-slate-700">{fecha.slice(8)}</td>
      {JORNADAS.map((j) => (
        <td key={j} className="px-3 py-2">
          {celda(j, 'ambiente')}
        </td>
      ))}
      {config.nevera &&
        JORNADAS.map((j) => (
          <td key={`n-${j}`} className="px-3 py-2">
            {celda(j, 'nevera')}
          </td>
        ))}
      <td className="px-3 py-2 text-slate-600">{observaciones}</td>
      <td className="px-3 py-2 text-slate-600">{responsables}</td>
    </tr>
  )
}

function ConfigPlanillaForm({ config, onGuardada }: { config: ConfigPlanilla; onGuardada: () => void }) {
  const [valores, setValores] = useState({
    temp_min: String(config.temp_min),
    temp_max: String(config.temp_max),
    hum_max: String(config.hum_max),
    nevera_min: String(config.nevera_min),
    nevera_max: String(config.nevera_max),
  })
  const [nevera, setNevera] = useState(config.nevera)
  const [guardando, setGuardando] = useState(false)

  const guardar = async () => {
    const numeros = Object.fromEntries(Object.entries(valores).map(([k, v]) => [k, num(v)]))
    if (Object.values(numeros).some((v) => v === null)) {
      toast.error('Escribe todos los rangos como números')
      return
    }
    setGuardando(true)
    try {
      const { error } = await createClient().rpc('actualizar_config_ambiental', {
        p_config: { ...numeros, nevera },
      })
      if (error) {
        toast.error(error.code ? mensajeErrorBD(error, 'No se pudieron guardar los rangos.') : 'Sin conexión: no se guardaron los rangos.')
        return
      }
      toast.success('Rangos de la planilla actualizados')
      onGuardada()
    } catch {
      toast.error('Sin conexión: no se guardaron los rangos.')
    } finally {
      setGuardando(false)
    }
  }

  const campo = (clave: keyof typeof valores, etiqueta: string) => (
    <label className="flex flex-col gap-1 text-sm font-bold text-slate-600">
      {etiqueta}
      <input
        type="text"
        inputMode="decimal"
        value={valores[clave]}
        onChange={(e) => setValores((v) => ({ ...v, [clave]: e.target.value }))}
        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-black text-slate-900 outline-none focus:border-emerald-500"
      />
    </label>
  )

  return (
    <div className="mt-4 space-y-4 border-t border-slate-100 pt-4">
      <div className="grid gap-3 sm:grid-cols-3">
        {campo('temp_min', 'Temperatura mínima (°C)')}
        {campo('temp_max', 'Temperatura máxima (°C)')}
        {campo('hum_max', 'Humedad máxima (%)')}
      </div>
      <label className="flex items-center gap-3 text-sm font-bold text-slate-700">
        <input type="checkbox" checked={nevera} onChange={(e) => setNevera(e.target.checked)} className="h-4 w-4 accent-emerald-600" />
        La droguería tiene nevera (cadena de frío: insulinas, vacunas)
      </label>
      {nevera && (
        <div className="grid gap-3 sm:grid-cols-3">
          {campo('nevera_min', 'Nevera mínima (°C)')}
          {campo('nevera_max', 'Nevera máxima (°C)')}
        </div>
      )}
      <button
        type="button"
        onClick={guardar}
        disabled={guardando}
        className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-black disabled:opacity-50"
      >
        {guardando ? 'Guardando...' : 'Guardar rangos'}
      </button>
    </div>
  )
}

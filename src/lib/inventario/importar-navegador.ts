/**
 * Importación de inventario desde el navegador directo a Supabase: no usa
 * funciones de Vercel. Cada fila es una llamada a upsert_inventario_v2_tx (que
 * valida rol y droguería); se envían 4 a la vez y se informa el avance.
 */
import { createClient } from '@/lib/supabase/client'
import { mensajeErrorBD } from '@/lib/errors'
import { fetchAllPages } from '@/lib/supabase/fetch-all'
import type { CsvInventarioRow } from './csv-import'
import { ejecutarEnParalelo, prepararFilaImportacion } from './importacion'

export interface ResultadoImportacion {
  importados: number
  fallidos: number
  /** Filas que no se intentaron porque se perdió la conexión. */
  omitidos: number
  errores: string[]
  sinConexion: boolean
}

const CONCURRENCIA = 4

/** Busca los laboratorios por nombre y crea en una sola llamada los que faltan. */
async function resolverLaboratorios(
  nombres: string[],
  drogueriaId: string | null
): Promise<Map<string, string>> {
  const supabase = createClient()
  const mapa = new Map<string, string>()
  if (nombres.length === 0) return mapa
  const { data } = await fetchAllPages((from, to) =>
    supabase.from('laboratorios').select('id, nombre').order('id', { ascending: true }).range(from, to)
  )
  for (const lab of data) mapa.set(lab.nombre.trim().toUpperCase(), lab.id)
  const faltan = nombres.filter((n) => !mapa.has(n))
  if (faltan.length > 0) {
    const { data: creados } = await supabase
      .from('laboratorios')
      .upsert(
        faltan.map((nombre) => (drogueriaId ? { nombre, drogueria_id: drogueriaId } : { nombre })),
        { onConflict: 'drogueria_id,nombre' }
      )
      .select('id, nombre')
    for (const lab of creados ?? []) mapa.set(lab.nombre.trim().toUpperCase(), lab.id)
  }
  return mapa
}

export async function importarInventarioNavegador(
  rows: CsvInventarioRow[],
  opciones: { drogueriaId: string | null; alAvanzar?: (hechos: number, total: number) => void }
): Promise<ResultadoImportacion> {
  const supabase = createClient()
  const resultado: ResultadoImportacion = { importados: 0, fallidos: 0, omitidos: 0, errores: [], sinConexion: false }
  const anotarError = (texto: string) => {
    if (resultado.errores.length < 50) resultado.errores.push(texto)
  }

  let labs: Map<string, string>
  try {
    const nombres = Array.from(
      new Set(rows.map((r) => (r.laboratorio || '').trim().toUpperCase()).filter((n) => n && n.length <= 120))
    )
    labs = await resolverLaboratorios(nombres, opciones.drogueriaId)
  } catch {
    return { ...resultado, omitidos: rows.length, sinConexion: true }
  }

  const salidas = await ejecutarEnParalelo(
    rows,
    CONCURRENCIA,
    async (row) => {
      const etiqueta = row.codigo || row.nombre || 'Fila sin código'
      const preparada = prepararFilaImportacion(row, labs.get((row.laboratorio || '').trim().toUpperCase()))
      if (!preparada.ok) {
        resultado.fallidos++
        anotarError(`${etiqueta}: ${preparada.error}`)
        return 'fallo' as const
      }
      try {
        const { error } = await supabase.rpc('upsert_inventario_v2_tx', preparada.args)
        if (!error) {
          resultado.importados++
          return 'ok' as const
        }
        if (!error.code) {
          resultado.sinConexion = true
          return 'omitido' as const
        }
        resultado.fallidos++
        anotarError(`${etiqueta}: ${mensajeErrorBD(error, 'no se pudo guardar.')}`)
        return 'fallo' as const
      } catch {
        resultado.sinConexion = true
        return 'omitido' as const
      }
    },
    { alAvanzar: opciones.alAvanzar, detener: () => resultado.sinConexion }
  )

  resultado.omitidos = salidas.filter((s) => s === undefined || s === 'omitido').length
  return resultado
}

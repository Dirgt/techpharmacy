'use server'

import '@/lib/validations/zod-es'

import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { UpsertInventarioSchema, UpsertInventarioInput } from '@/lib/validations/inventario.schema'
import { requireActiveUser, requireAdmin } from '@/lib/auth/session'
import { argsRpcInventario } from '@/lib/inventario/importacion'
import { fetchAllPages } from '@/lib/supabase/fetch-all'
import { mensajeErrorBD } from '@/lib/errors'

// Las mutaciones de inventario no llaman revalidatePath: las pantallas leen el
// catálogo local del navegador y lo sincronizan al terminar (ver src/lib/catalogo).
// Revalidar re-renderizaba la página completa en cada edición.

export async function darBajaLote(loteId: string, motivo: string) {
  const auth = await requireAdmin()
  if (!auth.ok) return { success: false, error: auth.error }

  const parsed = z
    .object({ loteId: z.string().uuid(), motivo: z.string().trim().max(300) })
    .safeParse({ loteId, motivo: motivo || '' })
  if (!parsed.success) return { success: false, error: 'Lote o motivo inválido.' }

  const supabase = await createClient()
  const { data, error } = await supabase.rpc('dar_baja_lote_tx', {
    p_lote_id: parsed.data.loteId,
    p_motivo: parsed.data.motivo || 'Baja por vencimiento o deterioro',
  })

  if (error) {
    console.error('Error dando de baja el lote:', error)
    return { success: false, error: mensajeErrorBD(error, 'No se pudo dar de baja el lote.') }
  }

  return { success: true, data }
}

/**
 * Historial de un producto: auditoría de inventario más las ventas V2, que no
 * escriben una fila de auditoría por producto (se reconstruyen desde el detalle).
 */
export async function getAuditoria(inventarioId: string) {
  const auth = await requireAdmin()
  if (!auth.ok) return []
  if (!z.string().uuid().safeParse(inventarioId).success) return []

  const supabase = await createClient()
  const { data, error } = await supabase.rpc('bitacora_inventario', {
    p_inventario_id: inventarioId,
    p_limite: 500,
  })

  if (error) {
    console.error('Error consultando auditoría:', error)
    return []
  }
  return data || []
}

/**
 * Obtiene la lista de laboratorios para el formulario
 */
export async function getLaboratorios() {
  const supabase = await createClient()
  const [auth, { data, error }] = await Promise.all([
    requireActiveUser(),
    fetchAllPages((from, to) =>
      supabase
        .from('laboratorios')
        .select('*')
        .order('nombre', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to)
    ),
  ])

  if (!auth.ok) return []

  if (error) {
    console.error('Error consultando laboratorios:', error)
    return []
  }
  return data
}

/**
 * Busca un producto por su código de barras
 */
export async function buscarProductoPorCodigo(codigo: string) {
  const auth = await requireActiveUser()
  if (!auth.ok) return null

  const clean = codigo.trim()
  if (!clean || clean.length > 80) return null

  const supabase = await createClient()
  const { data, error } = await supabase
    .from('vista_inventario_completo')
    .select('*')
    .eq('codigo', clean)
    .maybeSingle()

  if (error) return null
  return data
}

/**
 * Crea un nuevo laboratorio (o devuelve el existente con el mismo nombre en la sede)
 */
export async function createLaboratorio(nombre: string) {
  const auth = await requireAdmin()
  if (!auth.ok) return { success: false, error: auth.error }
  if (!auth.profile.drogueria_id) return { success: false, error: 'No hay una droguería activa.' }

  const cleanNombre = nombre.trim().toUpperCase()
  if (!cleanNombre || cleanNombre.length > 120) {
    return { success: false, error: 'El nombre del laboratorio no es válido.' }
  }

  const supabase = await createClient()
  // Una sola operación: crea el laboratorio o reutiliza el existente de la misma sede.
  const { data, error } = await supabase
    .from('laboratorios')
    .upsert(
      { nombre: cleanNombre, drogueria_id: auth.profile.drogueria_id },
      { onConflict: 'drogueria_id,nombre' }
    )
    .select()
    .single()

  if (error) {
    console.error('Error creando laboratorio:', error)
    return { success: false, error: mensajeErrorBD(error, 'No se pudo crear el laboratorio.') }
  }
  return { success: true, data }
}

/**
 * Procesa la carga o actualización de inventario con auditoría usando una transacción (RPC)
 */
export async function upsertInventario(rawData: UpsertInventarioInput) {
  const auth = await requireAdmin()
  if (!auth.ok) return { success: false, error: auth.error }

  const validation = UpsertInventarioSchema.safeParse(rawData)
  if (!validation.success) {
    return {
      success: false,
      error: 'Datos inválidos: ' + validation.error.issues.map((e) => e.message).join(', '),
    }
  }
  const data = validation.data

  const supabase = await createClient()
  const { data: upserted, error } = await supabase.rpc(
    'upsert_inventario_v2_tx',
    argsRpcInventario(data, { inventarioId: data.id, productoId: data.producto_id })
  )

  if (error) {
    console.error('Error guardando inventario:', error)
    return { success: false, error: mensajeErrorBD(error, 'No se pudo guardar el inventario.') }
  }

  return { success: true, data: upserted }
}

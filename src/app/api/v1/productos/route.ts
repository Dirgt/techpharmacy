import { NextRequest } from 'next/server'
import { apiJson, authenticateApiKey, parsePagination } from '@/lib/api/v1-auth'
import { limpiarBusqueda } from '@/lib/api/busqueda'

export async function GET(request: NextRequest) {
  const guard = await authenticateApiKey(request, 'read:productos')
  if (!guard.ok) return guard.response

  const { auth } = guard
  const { page, limit, from, to } = parsePagination(request)
  const search = limpiarBusqueda(request.nextUrl.searchParams.get('search'))

  let query = auth.adminClient
    .from('productos')
    .select(
      'id, codigo, nombre, principio_activo, descripcion, laboratorio_id, created_at, updated_at, laboratorio:laboratorios ( id, nombre )',
      { count: 'exact' }
    )
    .eq('drogueria_id', auth.drogueriaId)
    .order('nombre', { ascending: true })

  if (search) {
    query = query.or(
      `nombre.ilike.%${search}%,codigo.ilike.%${search}%,principio_activo.ilike.%${search}%`
    )
  }

  const { data, count, error } = await query.range(from, to)
  if (error) {
    console.error('API v1 productos:', error)
    return apiJson({ success: false, error: 'No se pudo consultar los productos.' }, 500, auth.rateLimit)
  }

  return apiJson(
    {
      success: true,
      drogueria: auth.drogueria,
      data: data || [],
      meta: { page, limit, total: count ?? 0 },
    },
    200,
    auth.rateLimit
  )
}

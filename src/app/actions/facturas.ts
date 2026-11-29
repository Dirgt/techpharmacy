'use server'

import { createClient } from '@/lib/supabase/server'
import { requireActiveUser } from '@/lib/auth/session'

// La venta, la cartera, los abonos y la anulación van directo del navegador a
// Supabase (src/lib/pos/ventas-navegador.ts): las RPC validan todo en la base y
// así no se consume una función de Vercel ni se re-renderiza el POS por venta.

export async function getFacturas() {
  const supabase = await createClient()
  const [auth, { data, error }] = await Promise.all([
    requireActiveUser(),
    supabase
      .from('facturas')
      .select(`
        *,
        profiles:vendedor_id (full_name)
      `)
      .order('created_at', { ascending: false })
      .limit(100),
  ])

  if (!auth.ok) return []

  if (error) {
    console.error('Error consultando facturas:', error)
    return []
  }
  return data
}

export async function getVendedores() {
  const supabase = await createClient()
  const [auth, { data, error }] = await Promise.all([
    requireActiveUser(),
    supabase
      .from('profiles')
      .select('id, full_name, role')
      .in('role', ['vendedor', 'admin'])
      .eq('status', 'activo')
      .order('full_name', { ascending: true }),
  ])

  if (!auth.ok) return []

  if (error) {
    console.error('Error consultando vendedores:', error)
    return []
  }
  return data
}

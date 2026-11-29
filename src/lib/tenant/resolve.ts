import type { SupabaseClient } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/server'
import type { Database } from '@/lib/supabase/database.types'
import { extractSubdomainFromHost, normalizeHost } from './domain'

export interface PublicTenantInfo {
  id: string
  nombre: string
  subdominio: string
  estado: string
  fecha_vencimiento: string | null
  motivo_suspension: string | null
}

// Corto para que un cambio de dominio o estado de la sede llegue rápido a todas las
// instancias de Vercel (cada una tiene su propia memoria).
const TENANT_HOST_CACHE_TTL_MS = 60_000

interface TenantHostStore {
  cache: Map<string, { tenant: PublicTenantInfo | null; expiresAt: number }>
  inFlight: Map<string, Promise<PublicTenantInfo | null>>
}

const GLOBAL_TENANT_HOST_KEY = '__techpharmacyTenantHostStore'

function getTenantHostStore(): TenantHostStore {
  const g = globalThis as unknown as Record<string, TenantHostStore | undefined>
  if (!g[GLOBAL_TENANT_HOST_KEY]) {
    g[GLOBAL_TENANT_HOST_KEY] = {
      cache: new Map(),
      inFlight: new Map(),
    }
  }
  return g[GLOBAL_TENANT_HOST_KEY]
}

export function invalidateTenantHostCache() {
  const store = getTenantHostStore()
  store.cache.clear()
  store.inFlight.clear()
}

export async function resolveTenantWithSupabase(
  supabase: SupabaseClient<Database>,
  rawHost: string | null | undefined
): Promise<PublicTenantInfo | null> {
  const normalizedHost = normalizeHost(rawHost)
  if (!normalizedHost) return null
  if (normalizedHost === 'localhost' || normalizedHost === '127.0.0.1') return null
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(normalizedHost)) return null

  const store = getTenantHostStore()
  const cached = store.cache.get(normalizedHost)
  if (cached && cached.expiresAt > Date.now()) {
    return cached.tenant
  }

  const pending = store.inFlight.get(normalizedHost)
  if (pending) return pending

  const lookupPromise = (async (): Promise<PublicTenantInfo | null> => {
    try {
      const subdominio = extractSubdomainFromHost(normalizedHost)

      const { data, error } = await supabase.rpc('get_public_tenant_by_host', {
        p_subdominio: subdominio ?? undefined,
        p_host: normalizedHost,
      })

      if (error) {
        return null
      }

      const row = Array.isArray(data) ? data[0] : data
      const tenant: PublicTenantInfo | null = row
        ? {
            id: row.id,
            nombre: row.nombre,
            subdominio: row.subdominio,
            estado: row.estado,
            fecha_vencimiento: row.fecha_vencimiento ?? null,
            motivo_suspension: row.motivo_suspension ?? null,
          }
        : null

      store.cache.set(normalizedHost, {
        tenant,
        expiresAt: Date.now() + TENANT_HOST_CACHE_TTL_MS,
      })

      return tenant
    } finally {
      store.inFlight.delete(normalizedHost)
    }
  })()

  store.inFlight.set(normalizedHost, lookupPromise)
  return lookupPromise
}

export async function resolveTenantFromHost(
  rawHost: string | null | undefined
): Promise<PublicTenantInfo | null> {
  const supabase = await createClient()
  return resolveTenantWithSupabase(supabase, rawHost)
}

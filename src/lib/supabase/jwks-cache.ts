import type { JWK } from '@supabase/supabase-js'

const JWKS_TTL_MS = 60 * 60 * 1000
const JWKS_FETCH_TIMEOUT_MS = 3_000

interface JwksCacheEntry {
  keys: JWK[]
  expiresAt: number
}

interface JwksGlobalStore {
  entries: Map<string, JwksCacheEntry>
  inFlight: Map<string, Promise<{ keys: JWK[] } | null>>
}

const GLOBAL_JWKS_KEY = '__techpharmacyJwksStore'

function getStore(): JwksGlobalStore {
  const g = globalThis as unknown as Record<string, JwksGlobalStore | undefined>
  if (!g[GLOBAL_JWKS_KEY]) {
    g[GLOBAL_JWKS_KEY] = {
      entries: new Map(),
      inFlight: new Map(),
    }
  }
  return g[GLOBAL_JWKS_KEY]
}

function normalizeBaseUrl(rawUrl?: string): string {
  return (rawUrl ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').trim().replace(/\/+$/, '')
}

function extractJwtKid(token: string): string | null {
  const dotIdx = token.indexOf('.')
  if (dotIdx <= 0) return null
  try {
    const headerJson = Buffer.from(token.slice(0, dotIdx), 'base64url').toString('utf8')
    const parsed = JSON.parse(headerJson) as { kid?: unknown }
    return typeof parsed.kid === 'string' && parsed.kid.length > 0 ? parsed.kid : null
  } catch {
    return null
  }
}

export function clearJwksCache(): void {
  const store = getStore()
  store.entries.clear()
  store.inFlight.clear()
}

export async function getCachedJwks(
  supabaseUrl?: string,
  fetchImpl: typeof fetch = fetch,
  now: number = Date.now(),
  forceRefresh = false
): Promise<{ keys: JWK[] } | null> {
  const baseUrl = normalizeBaseUrl(supabaseUrl)
  if (!baseUrl) return null

  const store = getStore()

  if (!forceRefresh) {
    const cached = store.entries.get(baseUrl)
    if (cached && cached.expiresAt > now && cached.keys.length > 0) {
      return { keys: cached.keys }
    }
  }

  const pending = store.inFlight.get(baseUrl)
  if (pending) return pending

  const requestPromise = (async (): Promise<{ keys: JWK[] } | null> => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), JWKS_FETCH_TIMEOUT_MS)
    try {
      const response = await fetchImpl(`${baseUrl}/auth/v1/.well-known/jwks.json`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
        cache: 'no-store',
      })
      if (!response.ok) return null

      const payload = (await response.json()) as { keys?: unknown }
      if (!Array.isArray(payload?.keys) || payload.keys.length === 0) return null

      const keys = payload.keys as JWK[]
      store.entries.set(baseUrl, {
        keys,
        expiresAt: Date.now() + JWKS_TTL_MS,
      })
      return { keys }
    } catch {
      return null
    } finally {
      clearTimeout(timer)
      store.inFlight.delete(baseUrl)
    }
  })()

  store.inFlight.set(baseUrl, requestPromise)
  return requestPromise
}

type AuthClientLike = {
  auth: {
    getSession: () => Promise<{
      data: { session: { access_token: string } | null }
      error: unknown
    }>
    getClaims: (
      jwt?: string,
      options?: { jwks?: { keys: JWK[] } }
    ) => Promise<{
      data: { claims: Record<string, unknown> } | null
      error: unknown
    }>
  }
}

/**
 * Verifica criptográficamente el JWT de la sesión usando el JWKS cacheado en
 * memoria del proceso (0 peticiones de red tras el primer calentamiento).
 * Si no existe cookie de sesión, retorna de inmediato en 0ms sin consultar JWKS.
 */
export async function getVerifiedClaims(
  supabase: AuthClientLike,
  supabaseUrl?: string
): Promise<{ data: { claims: Record<string, unknown> } | null; error: unknown }> {
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
  const token = sessionData?.session?.access_token
  if (sessionError || !token) {
    return { data: null, error: sessionError ?? null }
  }

  let jwks = await getCachedJwks(supabaseUrl)
  const kid = extractJwtKid(token)
  if (kid && jwks && !jwks.keys.some((k) => k.kid === kid)) {
    jwks = await getCachedJwks(supabaseUrl, fetch, Date.now(), true)
  }

  return supabase.auth.getClaims(token, jwks ? { jwks } : undefined)
}

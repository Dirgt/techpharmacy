import test from 'node:test'
import assert from 'node:assert/strict'
import {
  clearJwksCache,
  getCachedJwks,
  getVerifiedClaims,
} from '../src/lib/supabase/jwks-cache.ts'

function fakeJwtWithKid(kid: string): string {
  const header = Buffer.from(JSON.stringify({ alg: 'ES256', typ: 'JWT', kid })).toString('base64url')
  const payload = Buffer.from(JSON.stringify({ sub: 'user-123', email: 'test@farmacia.co' })).toString(
    'base64url'
  )
  return `${header}.${payload}.sig`
}

test('getCachedJwks cachea llaves en memoria y deduplica peticiones concurrentes', async () => {
  clearJwksCache()
  let calls = 0

  const mockFetch: typeof fetch = async () => {
    calls += 1
    await new Promise((r) => setTimeout(r, 15))
    return new Response(
      JSON.stringify({
        keys: [{ kty: 'EC', crv: 'P-256', x: 'abc', y: 'def', kid: 'key-1', alg: 'ES256' }],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    )
  }

  const batch = await Promise.all(
    Array.from({ length: 8 }, () => getCachedJwks('https://ejemplo.supabase.co/', mockFetch))
  )

  assert.equal(calls, 1)
  for (const res of batch) {
    assert.equal(res?.keys.length, 1)
    assert.equal(res?.keys[0]?.kid, 'key-1')
  }

  // Llamada subsecuente dentro del TTL no toca la red
  const warm = await getCachedJwks('https://ejemplo.supabase.co', mockFetch)
  assert.equal(calls, 1)
  assert.equal(warm?.keys[0]?.kid, 'key-1')
})

test('getCachedJwks degrada con null ante fallo de red sin envenenar reintentos', async () => {
  clearJwksCache()
  let fail = true

  const mockFetch: typeof fetch = async () => {
    if (fail) throw new Error('network down')
    return new Response(
      JSON.stringify({
        keys: [{ kty: 'EC', crv: 'P-256', x: 'abc', y: 'def', kid: 'key-ok', alg: 'ES256' }],
      }),
      { status: 200 }
    )
  }

  const first = await getCachedJwks('https://fallo.supabase.co', mockFetch)
  assert.equal(first, null)

  fail = false
  const second = await getCachedJwks('https://fallo.supabase.co', mockFetch)
  assert.equal(second?.keys[0]?.kid, 'key-ok')
})

test('getVerifiedClaims evita consultar JWKS cuando no hay sesión activa', async () => {
  clearJwksCache()
  let claimsCalled = false

  const res = await getVerifiedClaims(
    {
      auth: {
        getSession: async () => ({ data: { session: null }, error: null }),
        getClaims: async () => {
          claimsCalled = true
          return { data: null, error: null }
        },
      },
    },
    'https://sin-sesion.supabase.co'
  )

  assert.equal(res.data, null)
  assert.equal(claimsCalled, false)
})

test('getVerifiedClaims inyecta JWKS cacheado y refresca si rota el kid del token', async () => {
  clearJwksCache()
  const originalFetch = globalThis.fetch
  let currentServerKid = 'kid-inicial'
  let fetchCount = 0

  globalThis.fetch = async () => {
    fetchCount += 1
    return new Response(
      JSON.stringify({
        keys: [{ kty: 'EC', crv: 'P-256', x: '1', y: '2', kid: currentServerKid, alg: 'ES256' }],
      }),
      { status: 200 }
    )
  }

  try {
    let receivedJwksKids: string[] = []
    const makeClient = (tokenKid: string) => ({
      auth: {
        getSession: async () => ({
          data: { session: { access_token: fakeJwtWithKid(tokenKid) } },
          error: null,
        }),
        getClaims: async (_jwt?: string, options?: { jwks?: { keys: Array<{ kid?: string }> } }) => {
          receivedJwksKids = (options?.jwks?.keys || []).map((k) => k.kid || '')
          return { data: { claims: { sub: 'user-123' } }, error: null }
        },
      },
    })

    // 1. Primera llamada calienta el caché
    await getVerifiedClaims(makeClient('kid-inicial'), 'https://rotacion.supabase.co')
    assert.equal(fetchCount, 1)
    assert.deepEqual(receivedJwksKids, ['kid-inicial'])

    // 2. Segunda llamada con mismo kid usa RAM (0 fetches adicionales)
    await getVerifiedClaims(makeClient('kid-inicial'), 'https://rotacion.supabase.co')
    assert.equal(fetchCount, 1)

    // 3. Si el servidor rota a kid-nuevo, detecta el cambio y refresca 1 sola vez
    currentServerKid = 'kid-nuevo'
    await getVerifiedClaims(makeClient('kid-nuevo'), 'https://rotacion.supabase.co')
    assert.equal(fetchCount, 2)
    assert.deepEqual(receivedJwksKids, ['kid-nuevo'])
  } finally {
    globalThis.fetch = originalFetch
    clearJwksCache()
  }
})

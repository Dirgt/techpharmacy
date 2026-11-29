import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { extractSubdomainFromHost, normalizeRootDomain } from '../src/lib/tenant/domain.ts'
import { limpiarBusqueda } from '../src/lib/api/busqueda.ts'
import { contrasenaFiltrada } from '../src/lib/auth/contrasena-filtrada.ts'

test('con dominio raíz solo cuenta un hijo directo: un dominio propio no se toma por subdominio', () => {
  const raiz = 'techpharmacy.co'
  assert.equal(extractSubdomainFromHost('drogx.techpharmacy.co', raiz), 'drogx')
  assert.equal(extractSubdomainFromHost('DrogX.TechPharmacy.co:443', raiz), 'drogx')
  assert.equal(extractSubdomainFromHost('pos.drogueriay.com', raiz), null)
  assert.equal(extractSubdomainFromHost('midrogueria.com.co', raiz), null)
  assert.equal(extractSubdomainFromHost('a.b.techpharmacy.co', raiz), null)
  assert.equal(extractSubdomainFromHost('www.techpharmacy.co', raiz), null)
  assert.equal(extractSubdomainFromHost('techpharmacy.co', raiz), null)
  assert.equal(extractSubdomainFromHost('otratechpharmacy.co', raiz), null)
  assert.equal(extractSubdomainFromHost('localhost:3000', raiz), null)
})

test('dominio raíz colombiano de 3 partes (.com.co)', () => {
  const raiz = 'techpharmacy.com.co'
  assert.equal(extractSubdomainFromHost('sede1.techpharmacy.com.co', raiz), 'sede1')
  assert.equal(extractSubdomainFromHost('techpharmacy.com.co', raiz), null)
  assert.equal(extractSubdomainFromHost('pos.otra.com.co', raiz), null)
})

test('normalizeRootDomain acepta la URL completa y descarta valores sin dominio', () => {
  assert.equal(normalizeRootDomain('https://TechPharmacy.co/'), 'techpharmacy.co')
  assert.equal(normalizeRootDomain('.techpharmacy.co.'), 'techpharmacy.co')
  assert.equal(normalizeRootDomain('techpharmacy.co:443'), 'techpharmacy.co')
  assert.equal(normalizeRootDomain('localhost'), null)
  assert.equal(normalizeRootDomain(''), null)
  assert.equal(normalizeRootDomain(undefined), null)
})

test('sin dominio raíz configurado se conserva la regla anterior', () => {
  assert.equal(extractSubdomainFromHost('farmaliados.vercel.app', null), 'farmaliados')
  assert.equal(extractSubdomainFromHost('www.techpharmacy.co', null), null)
  assert.equal(extractSubdomainFromHost('techpharmacy.co', null), null)
})

test('limpiarBusqueda quita lo que cambia un filtro PostgREST y deja el texto útil', () => {
  assert.equal(limpiarBusqueda('Acetaminofén 500mg/5ml'), 'Acetaminofén 500mg/5ml')
  assert.equal(limpiarBusqueda('  Pérez,   Juan  '), 'Pérez Juan')
  assert.equal(limpiarBusqueda('900.123.456-7'), '900.123.456-7')
  assert.equal(limpiarBusqueda('ana.perez@correo.com'), 'ana.perez@correo.com')
  assert.equal(limpiarBusqueda('%_*'), '')
  assert.equal(limpiarBusqueda(null), '')
  assert.equal(limpiarBusqueda('x'.repeat(100)).length, 60)

  const intento = limpiarBusqueda('a%,drogueria_id.neq.00000000-0000-0000-0000-000000000000),or(id.not.is.null')
  assert.doesNotMatch(intento, /[,()%_*"'\\]/)
})

const sha1 = (texto: string) => createHash('sha1').update(texto).digest('hex').toUpperCase()

test('contrasenaFiltrada envía solo el prefijo del hash y detecta una contraseña filtrada', async () => {
  const clave = 'Droguer1a2026!'
  const hash = sha1(clave)
  let url = ''
  const fetchFalso: typeof fetch = async (entrada) => {
    url = String(entrada)
    return new Response(`0018A45C4D1DEF81644B54AB7F969B88D65:0\r\n${hash.slice(5)}:42\r\n`, { status: 200 })
  }

  assert.equal(await contrasenaFiltrada(clave, fetchFalso), true)
  assert.ok(url.endsWith(`/range/${hash.slice(0, 5)}`))
  assert.equal(url.includes(clave), false)
  assert.equal(url.includes(hash.slice(5)), false)
})

test('contrasenaFiltrada ignora el relleno con 0 apariciones', async () => {
  const clave = 'OtraClaveSegura#77'
  const hash = sha1(clave)
  const fetchFalso: typeof fetch = async () =>
    new Response(`${hash.slice(5)}:0\r\nAAAAABBBBBCCCCCDDDDDEEEEEFFFFF00000:3\r\n`, { status: 200 })
  assert.equal(await contrasenaFiltrada(clave, fetchFalso), false)
})

test('contrasenaFiltrada devuelve null sin red o con error del servicio (no bloquea)', async () => {
  const sinRed: typeof fetch = async () => {
    throw new Error('sin conexión')
  }
  const errorServicio: typeof fetch = async () => new Response('', { status: 503 })
  assert.equal(await contrasenaFiltrada('cualquiera123', sinRed), null)
  assert.equal(await contrasenaFiltrada('cualquiera123', errorServicio), null)
})

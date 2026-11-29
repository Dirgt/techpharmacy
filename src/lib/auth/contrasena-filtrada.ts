import { createHash } from 'node:crypto'

const HIBP_RANGO_URL = 'https://api.pwnedpasswords.com/range/'
const TIEMPO_MAXIMO_MS = 2500

export const MENSAJE_CONTRASENA_FILTRADA =
  'Esa contraseña aparece en filtraciones de datos públicas. Elige otra que no uses en otros sitios.'

/**
 * Revisa si la contraseña aparece en Have I Been Pwned con k-anonimato: solo viajan los
 * 5 primeros caracteres de su SHA-1, nunca la contraseña. Supabase solo trae esta
 * protección en el plan Pro, así que la app la aplica a toda contraseña que asigna.
 *
 * Devuelve true si está filtrada, false si no, y null si no se pudo consultar. Con null
 * no se bloquea el cambio: la longitud mínima ya la valida Zod.
 */
export async function contrasenaFiltrada(
  contrasena: string,
  fetchImpl: typeof fetch = fetch
): Promise<boolean | null> {
  const sha1 = createHash('sha1').update(contrasena, 'utf8').digest('hex').toUpperCase()
  const prefijo = sha1.slice(0, 5)
  const sufijo = sha1.slice(5)

  try {
    const respuesta = await fetchImpl(`${HIBP_RANGO_URL}${prefijo}`, {
      // Relleno: todas las respuestas pesan parecido, así no se deduce el prefijo.
      headers: { 'Add-Padding': 'true', 'User-Agent': 'TechPharmacy' },
      signal: AbortSignal.timeout(TIEMPO_MAXIMO_MS),
      cache: 'no-store',
    })
    if (!respuesta.ok) return null

    const cuerpo = await respuesta.text()
    for (const linea of cuerpo.split('\n')) {
      const [hash, veces] = linea.trim().split(':')
      if (hash === sufijo && Number(veces) > 0) return true
    }
    return false
  } catch {
    return null
  }
}

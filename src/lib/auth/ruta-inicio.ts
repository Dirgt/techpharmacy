/**
 * Pantalla a la que llega cada usuario al entrar: el vendedor va directo a
 * vender (o a abrir la caja); el administrador, al inicio con las alertas.
 */
export function rutaInicio(role: string | null | undefined): '/dashboard' | '/facturas' {
  return role === 'admin' || role === 'superadmin' ? '/dashboard' : '/facturas'
}

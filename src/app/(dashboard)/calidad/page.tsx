import { getCurrentUserWithProfile } from '@/lib/auth/session'
import { CalidadClient } from './calidad-client'

export const metadata = {
  title: 'Temperatura y humedad | TechPharmacy',
  description: 'Control diario de temperatura, humedad relativa y cadena de frío (Resolución 1403 de 2007)',
}

export default async function CalidadPage() {
  // Las lecturas se consultan desde el navegador (pocas filas por mes).
  const session = await getCurrentUserWithProfile()
  const profile = session?.profile
  return (
    <CalidadClient
      usuarioId={profile?.id ?? null}
      esAdmin={profile?.role === 'admin' || profile?.role === 'superadmin'}
      drogueriaNombre={profile?.drogueria?.nombre || 'Droguería'}
      nit={profile?.drogueria?.nit ?? null}
    />
  )
}

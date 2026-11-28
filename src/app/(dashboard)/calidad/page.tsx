import { getCurrentUserWithProfile } from '@/lib/auth/session'
import { CalidadClient } from './calidad-client'

export const metadata = {
  title: 'Temperatura y humedad | TechPharmacy',
  description: 'Planilla diaria de temperatura y humedad relativa (Resolución 1403 de 2007)',
}

export default async function CalidadPage() {
  // Las lecturas se consultan desde el navegador (pocas filas por mes).
  const session = await getCurrentUserWithProfile()
  const profile = session?.profile
  return (
    <div className="space-y-6">
      <div className="print:hidden">
        <h1 className="text-3xl font-black text-slate-900 tracking-tight">Temperatura y humedad</h1>
        <p className="text-slate-500 font-medium mt-1">
          Planilla diaria del área de almacenamiento y la nevera, como pide la Resolución 1403 de 2007.
        </p>
      </div>
      <CalidadClient
        usuarioId={profile?.id ?? null}
        esAdmin={profile?.role === 'admin' || profile?.role === 'superadmin'}
        drogueriaNombre={profile?.drogueria?.nombre || 'Droguería'}
        nit={profile?.drogueria?.nit ?? null}
      />
    </div>
  )
}

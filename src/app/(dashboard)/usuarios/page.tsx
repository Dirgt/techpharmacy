import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { requireAdmin } from '@/lib/auth/session'
import { PLAN_CONFIG, type TenantPlan } from '@/lib/tenant/domain'
import { UserClient } from './user-client'

export const dynamic = 'force-dynamic'

export default async function UsuariosPage() {
  const supabase = await createClient()
  const [auth, { data: usuarios }] = await Promise.all([
    requireAdmin(),
    supabase
      .from('profiles')
      .select('id, username, full_name, role, status, created_at, updated_at, drogueria_id')
      .neq('role', 'superadmin')
      .order('created_at', { ascending: false }),
  ])
  if (!auth.ok) redirect('/dashboard')

  const drogueria = auth.profile.drogueria
  const planKey = (drogueria?.plan as TenantPlan) || 'basico'
  const planLabel = PLAN_CONFIG[planKey]?.label || drogueria?.plan || 'Básico'

  return (
    <UserClient
      initialUsers={usuarios || []}
      currentUserId={auth.user.id}
      drogueriaNombre={drogueria?.nombre || 'Mi Droguería'}
      maxUsuarios={drogueria?.max_usuarios ?? 5}
      planLabel={planLabel}
    />
  )
}

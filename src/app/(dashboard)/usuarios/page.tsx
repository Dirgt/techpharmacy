import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { requireAdmin } from '@/lib/auth/session'
import { UserClient } from './user-client'

export const dynamic = 'force-dynamic'

export default async function UsuariosPage() {
  const supabase = await createClient()
  const [auth, { data: usuarios }] = await Promise.all([
    requireAdmin(),
    supabase.from('profiles').select('*').order('created_at', { ascending: false }),
  ])
  if (!auth.ok) redirect('/dashboard')

  return (
    <div className="p-6 lg:p-8 space-y-8 animate-in fade-in duration-700">
      <UserClient initialUsers={usuarios || []} />
    </div>
  )
}

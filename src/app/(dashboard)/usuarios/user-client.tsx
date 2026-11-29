'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  EyeOff,
  HelpCircle,
  KeyRound,
  LayoutGrid,
  List,
  Lock,
  Mail,
  PauseCircle,
  Pencil,
  PlayCircle,
  Search,
  Shield,
  ShieldCheck,
  Sparkles,
  Trash2,
  User,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { ConfirmarDialogo, type ConfirmacionPendiente } from '@/components/ui/confirmar-dialogo'
import { toast } from '@/lib/toast'
import { descargarCsv } from '@/lib/csv'
import {
  createTestUser,
  deleteUser,
  resetAdminUserPassword,
  updateUser,
} from '@/app/actions/usuarios'

export interface MiembroEquipo {
  id: string
  username: string
  full_name: string | null
  role: string | null
  status: string | null
  created_at: string | null
  updated_at: string | null
  drogueria_id: string | null
}

type FiltroEquipo = 'todos' | 'activos' | 'vendedores' | 'admins' | 'pausados'

function sugerirUsernameDesdeTexto(fuente: string): string {
  const base = fuente
    .split('@')[0]
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '.')
    .replace(/^\.+|\.+$/g, '')
    .slice(0, 28)
  return base
}

function generarClaveSugerida(): string {
  const palabras = ['Farma', 'Salud', 'Vida', 'Turno', 'Caja', 'Exito']
  const palabra = palabras[Math.floor(Math.random() * palabras.length)]
  const num = Math.floor(1000 + Math.random() * 9000)
  return `${palabra}${num}*`
}

function evaluarFortalezaClave(clave: string): {
  puntos: number
  etiqueta: string
  colorBarra: string
  colorTexto: string
} {
  let puntos = 0
  if (clave.length >= 8) puntos += 2
  if (/[A-Z]/.test(clave) && /[a-z]/.test(clave)) puntos += 1
  if (/[0-9]/.test(clave)) puntos += 1
  if (/[^A-Za-z0-9]/.test(clave) || clave.length >= 12) puntos += 1

  if (clave.length < 8) {
    return {
      puntos: 1,
      etiqueta: `Faltan ${8 - clave.length} carácter(es) (mínimo 8)`,
      colorBarra: 'bg-rose-500',
      colorTexto: 'text-rose-600',
    }
  }
  if (puntos <= 2) {
    return {
      puntos: 2,
      etiqueta: 'Válida (puedes agregar números o mayúsculas)',
      colorBarra: 'bg-amber-500',
      colorTexto: 'text-amber-700',
    }
  }
  if (puntos === 3) {
    return {
      puntos: 3,
      etiqueta: 'Buena contraseña',
      colorBarra: 'bg-sky-500',
      colorTexto: 'text-sky-700',
    }
  }
  return {
    puntos: 4,
    etiqueta: 'Muy segura',
    colorBarra: 'bg-emerald-500',
    colorTexto: 'text-emerald-700',
  }
}

function avatarColor(nombre: string): string {
  const paleta = [
    'bg-emerald-100 text-emerald-800 border-emerald-200',
    'bg-sky-100 text-sky-800 border-sky-200',
    'bg-indigo-100 text-indigo-800 border-indigo-200',
    'bg-violet-100 text-violet-800 border-violet-200',
    'bg-teal-100 text-teal-800 border-teal-200',
    'bg-amber-100 text-amber-800 border-amber-200',
  ]
  let hash = 0
  for (let i = 0; i < nombre.length; i++) {
    hash = nombre.charCodeAt(i) + ((hash << 5) - hash)
  }
  return paleta[Math.abs(hash) % paleta.length]
}

export function UserClient({
  initialUsers,
  currentUserId,
  drogueriaNombre = 'Mi Droguería',
  maxUsuarios = 5,
  planLabel = 'Básico',
}: {
  initialUsers: MiembroEquipo[]
  currentUserId: string
  drogueriaNombre?: string
  maxUsuarios?: number
  planLabel?: string
}) {
  const router = useRouter()

  const [busqueda, setBusqueda] = useState('')
  const [filtro, setFiltro] = useState<FiltroEquipo>('todos')
  const [vista, setVista] = useState<'tabla' | 'tarjetas'>('tabla')
  const [mostrarGuiaPermisos, setMostrarGuiaPermisos] = useState(false)

  // Modal Crear Persona
  const [modalCrearAbierto, setModalCrearAbierto] = useState(false)
  const [creando, setCreando] = useState(false)
  const [nuevoNombre, setNuevoNombre] = useState('')
  const [nuevoEmail, setNuevoEmail] = useState('')
  const [nuevoUsername, setNuevoUsername] = useState('')
  const [usernameEditadoManual, setUsernameEditadoManual] = useState(false)
  const [nuevoRol, setNuevoRol] = useState<'vendedor' | 'admin'>('vendedor')
  const [nuevaClave, setNuevaClave] = useState('')
  const [verClaveCrear, setVerClaveCrear] = useState(false)

  // Modal Editar Datos / Rol
  const [usuarioEditar, setUsuarioEditar] = useState<MiembroEquipo | null>(null)
  const [editNombre, setEditNombre] = useState('')
  const [editUsername, setEditUsername] = useState('')
  const [editRol, setEditRol] = useState<'vendedor' | 'admin'>('vendedor')
  const [editEstado, setEditEstado] = useState<'activo' | 'inactivo'>('activo')
  const [guardandoEdicion, setGuardandoEdicion] = useState(false)

  // Modal Cambiar Contraseña
  const [usuarioClave, setUsuarioClave] = useState<MiembroEquipo | null>(null)
  const [claveCambio, setClaveCambio] = useState('')
  const [verClaveCambio, setVerClaveCambio] = useState(false)
  const [guardandoClave, setGuardandoClave] = useState(false)

  // Confirmación para Pausar / Reactivar / Eliminar
  const [confirmacion, setConfirmacion] = useState<ConfirmacionPendiente | null>(null)
  const [procesandoAccionId, setProcesandoAccionId] = useState<string | null>(null)

  const kpis = useMemo(() => {
    let activos = 0
    let pausados = 0
    let vendedoresActivos = 0
    let adminsActivos = 0

    for (const u of initialUsers) {
      if (u.status === 'activo') {
        activos += 1
        if (u.role === 'admin') adminsActivos += 1
        else vendedoresActivos += 1
      } else {
        pausados += 1
      }
    }

    const cuposLibres = Math.max(0, maxUsuarios - activos)
    const ocupacionPct =
      maxUsuarios > 0 ? Math.min(100, Math.round((activos / maxUsuarios) * 100)) : 100

    return {
      total: initialUsers.length,
      activos,
      pausados,
      vendedoresActivos,
      adminsActivos,
      cuposLibres,
      ocupacionPct,
      cupoLleno: activos >= maxUsuarios,
    }
  }, [initialUsers, maxUsuarios])

  const usuariosFiltrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase()
    return initialUsers.filter((u) => {
      if (filtro === 'activos' && u.status !== 'activo') return false
      if (filtro === 'pausados' && u.status === 'activo') return false
      if (filtro === 'vendedores' && u.role !== 'vendedor') return false
      if (filtro === 'admins' && u.role !== 'admin') return false

      if (!q) return true
      return (
        (u.full_name || '').toLowerCase().includes(q) ||
        (u.username || '').toLowerCase().includes(q)
      )
    })
  }, [initialUsers, filtro, busqueda])

  const abrirModalCrear = () => {
    setNuevoNombre('')
    setNuevoEmail('')
    setNuevoUsername('')
    setUsernameEditadoManual(false)
    setNuevoRol('vendedor')
    setNuevaClave('')
    setVerClaveCrear(false)
    setModalCrearAbierto(true)
  }

  const abrirModalEditar = (u: MiembroEquipo) => {
    setUsuarioEditar(u)
    setEditNombre(u.full_name || '')
    setEditUsername(u.username || '')
    setEditRol(u.role === 'admin' ? 'admin' : 'vendedor')
    setEditEstado(u.status === 'activo' ? 'activo' : 'inactivo')
  }

  const abrirModalClave = (u: MiembroEquipo) => {
    setUsuarioClave(u)
    setClaveCambio('')
    setVerClaveCambio(false)
  }

  const copiarCredenciales = async (correoOUsuario: string, clave: string, nombre: string) => {
    const texto = `Hola ${nombre || ''}, estos son tus datos para entrar a ${drogueriaNombre}:\n• Correo / Usuario: ${correoOUsuario}\n• Contraseña: ${clave}`
    try {
      await navigator.clipboard.writeText(texto)
      toast.success('Datos de acceso copiados listos para pegar en WhatsApp')
    } catch {
      toast.error('No se pudo copiar automáticamente')
    }
  }

  const handleCrearUsuario = async (e: React.FormEvent) => {
    e.preventDefault()
    if (nuevaClave.length < 8) {
      toast.error('La contraseña debe tener al menos 8 caracteres')
      return
    }
    const usernameFinal =
      nuevoUsername.trim() ||
      sugerirUsernameDesdeTexto(nuevoEmail) ||
      sugerirUsernameDesdeTexto(nuevoNombre)
    if (usernameFinal.length < 2) {
      toast.error('Escribe un identificador corto válido (letras o números sin espacios)')
      return
    }

    setCreando(true)
    const fd = new FormData()
    fd.set('full_name', nuevoNombre.trim())
    fd.set('email', nuevoEmail.trim())
    fd.set('username', usernameFinal)
    fd.set('role', nuevoRol)
    fd.set('password', nuevaClave)

    const result = await createTestUser(fd)
    setCreando(false)

    if (result.success) {
      toast.success(`${nuevoNombre.trim()} ya tiene acceso al sistema`)
      setModalCrearAbierto(false)
      router.refresh()
    } else {
      toast.error(result.error || 'No se pudo crear la cuenta')
    }
  }

  const handleGuardarEdicion = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!usuarioEditar) return
    setGuardandoEdicion(true)

    const fd = new FormData()
    fd.set('full_name', editNombre.trim())
    fd.set('username', editUsername.trim())
    fd.set('role', editRol)
    fd.set('status', editEstado)

    const result = await updateUser(usuarioEditar.id, fd)
    setGuardandoEdicion(false)

    if (result.success) {
      toast.success('Datos de la persona actualizados')
      setUsuarioEditar(null)
      router.refresh()
    } else {
      toast.error(result.error || 'No se pudieron guardar los cambios')
    }
  }

  const handleGuardarClave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!usuarioClave) return
    if (claveCambio.length < 8) {
      toast.error('La nueva contraseña debe tener mínimo 8 caracteres')
      return
    }
    setGuardandoClave(true)
    const result = await resetAdminUserPassword(usuarioClave.id, claveCambio)
    setGuardandoClave(false)

    if (result.success) {
      toast.success(`Contraseña actualizada para ${usuarioClave.full_name || usuarioClave.username}`)
      setUsuarioClave(null)
      setClaveCambio('')
    } else {
      toast.error(result.error || 'No se pudo cambiar la contraseña')
    }
  }

  const confirmarCambioEstado = (u: MiembroEquipo) => {
    const estaActivo = u.status === 'activo'
    const nuevoEstado = estaActivo ? 'inactivo' : 'activo'
    const nombre = u.full_name || u.username

    setConfirmacion({
      titulo: estaActivo ? `¿Pausar el acceso de ${nombre}?` : `¿Reactivar el acceso de ${nombre}?`,
      descripcion: estaActivo
        ? 'Ya no podrá entrar al sistema y liberarás 1 cupo de tu plan. Todas sus ventas, turnos y cierres anteriores se conservan intactos.'
        : 'Volverá a entrar con su correo y contraseña actuales (usa 1 cupo disponible de tu plan).',
      textoConfirmar: estaActivo ? 'Sí, pausar acceso' : 'Sí, reactivar acceso',
      peligro: estaActivo,
      onConfirmar: async () => {
        setProcesandoAccionId(u.id)
        const fd = new FormData()
        fd.set('status', nuevoEstado)
        const res = await updateUser(u.id, fd)
        setProcesandoAccionId(null)
        setConfirmacion(null)
        if (res.success) {
          toast.success(
            estaActivo
              ? `Acceso pausado para ${nombre}`
              : `Acceso reactivado para ${nombre}`
          )
          router.refresh()
        } else {
          toast.error(res.error || 'No se pudo cambiar el estado')
        }
      },
    })
  }

  const confirmarEliminar = (u: MiembroEquipo) => {
    const nombre = u.full_name || u.username
    setConfirmacion({
      titulo: `¿Eliminar definitivamente a ${nombre}?`,
      descripcion:
        'Solo se recomienda si creaste la cuenta por error. Si esta persona ya registró ventas o cajas, usa mejor "Pausar acceso" para no perder su historial.',
      textoConfirmar: 'Eliminar cuenta',
      peligro: true,
      onConfirmar: async () => {
        setProcesandoAccionId(u.id)
        const res = await deleteUser(u.id)
        setProcesandoAccionId(null)
        setConfirmacion(null)
        if (res.success) {
          toast.success('Cuenta eliminada correctamente')
          router.refresh()
        } else {
          toast.error(res.error || 'No se pudo eliminar la cuenta')
        }
      },
    })
  }

  const exportarEquipoExcel = () => {
    if (initialUsers.length === 0) {
      toast.error('No hay personas registradas para exportar')
      return
    }
    const filas: Array<readonly unknown[]> = [
      ['Nombre Completo', 'Usuario', 'Perfil / Permisos', 'Estado de Acceso', 'Fecha de Registro'],
      ...initialUsers.map((u) => [
        u.full_name || '',
        u.username || '',
        u.role === 'admin' ? 'Administrador (Control total)' : 'Vendedor / Cajero (Mostrador)',
        u.status === 'activo' ? 'Con acceso activo' : 'Acceso pausado',
        u.created_at ? new Date(u.created_at).toLocaleDateString('es-CO') : '',
      ]),
    ]
    descargarCsv(`equipo_${new Date().toISOString().slice(0, 10)}.csv`, filas)
    toast.success('Listado del equipo descargado para Excel')
  }

  const fortalezaCrear = evaluarFortalezaClave(nuevaClave)
  const fortalezaCambio = evaluarFortalezaClave(claveCambio)

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      {/* 1. HERO EJECUTIVO DE EQUIPO Y PERMISOS */}
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-slate-900 via-emerald-950 to-teal-950 p-6 sm:p-7 text-white shadow-xl shadow-slate-900/10 border border-emerald-500/20">
        <div className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full bg-emerald-500/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 left-1/3 h-64 w-64 rounded-full bg-teal-400/15 blur-3xl" />

        <div className="relative z-10 flex flex-col xl:flex-row xl:items-center justify-between gap-5">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 border border-emerald-400/30 px-3 py-1 text-xs font-bold text-emerald-200">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                Equipo y Accesos • {drogueriaNombre}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 border border-white/15 px-3 py-1 text-xs font-semibold text-slate-200">
                <Users className="h-3.5 w-3.5 text-teal-300" />
                Plan {planLabel}: {kpis.activos} de {maxUsuarios} cupos en uso
              </span>
            </div>

            <div>
              <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white">
                Equipo de Trabajo y Permisos
              </h1>
              <p className="mt-0.5 text-sm text-emerald-100/80 max-w-2xl">
                Crea una cuenta para cada persona de tu droguería, decide qué información puede ver y cambia contraseñas o pausa accesos en un clic.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setMostrarGuiaPermisos((v) => !v)}
              className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-2.5 text-xs sm:text-sm font-bold text-white backdrop-blur-sm transition-all hover:bg-white/20 cursor-pointer"
            >
              <HelpCircle className="h-4 w-4 text-teal-300" />
              {mostrarGuiaPermisos ? 'Ocultar guía de roles' : '¿Qué ve cada rol?'}
            </button>

            <Link
              href="/cronograma"
              className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-2.5 text-xs sm:text-sm font-bold text-white backdrop-blur-sm transition-all hover:bg-white/20"
            >
              <Calendar className="h-4 w-4 text-emerald-300" />
              Turnos y Horarios
            </Link>

            {initialUsers.length > 0 && (
              <button
                type="button"
                onClick={exportarEquipoExcel}
                className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-2.5 text-xs sm:text-sm font-bold text-white backdrop-blur-sm transition-all hover:bg-white/20 cursor-pointer"
              >
                <Download className="h-4 w-4 text-sky-300" />
                Excel
              </button>
            )}

            <button
              type="button"
              onClick={abrirModalCrear}
              disabled={kpis.cupoLleno}
              title={
                kpis.cupoLleno
                  ? `Alcanzaste los ${maxUsuarios} cupos activos de tu plan. Pausa una cuenta que no uses para liberar cupo.`
                  : 'Crear nueva cuenta de acceso'
              }
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-400 to-teal-400 px-5 py-2.5 text-xs sm:text-sm font-black text-slate-950 shadow-lg shadow-emerald-500/30 transition-all hover:from-emerald-300 hover:to-teal-300 hover:scale-[1.02] disabled:opacity-50 disabled:hover:scale-100 cursor-pointer disabled:cursor-not-allowed"
            >
              <UserPlus className="h-4 w-4 stroke-[2.5]" />
              Agregar Persona
            </button>
          </div>
        </div>
      </section>

      {/* Aviso amigable si alcanzó el límite de cupos del plan */}
      {kpis.cupoLleno && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50/90 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs sm:text-sm font-bold text-amber-950">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
            <span>
              Estás usando los <strong>{maxUsuarios} cupos activos</strong> incluidos en tu Plan {planLabel}. Si alguien ya no trabaja en la droguería, toca <strong>&quot;Pausar acceso&quot;</strong> en su fila para liberar un cupo sin borrar sus ventas.
            </span>
          </div>
        </div>
      )}

      {/* 2. GUÍA VISUAL CLARA DE ROLES (COLAPSABLE) */}
      {mostrarGuiaPermisos && (
        <section className="rounded-3xl border border-emerald-200/80 bg-gradient-to-br from-emerald-50/60 via-white to-sky-50/40 p-5 sm:p-6 shadow-sm space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base sm:text-lg font-black text-slate-900">
                Guía rápida: ¿Qué puede hacer cada tipo de cuenta?
              </h2>
              <p className="text-xs font-medium text-slate-500">
                Así eliges con tranquilidad el permiso adecuado para cada empleado.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setMostrarGuiaPermisos(false)}
              className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              aria-label="Cerrar guía"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {/* Tarjeta Vendedor */}
            <div className="rounded-2xl border border-sky-200/80 bg-white p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-xl bg-sky-50 border border-sky-200 px-3 py-1 text-xs font-black text-sky-800">
                  <UserCheck className="h-3.5 w-3.5" />
                  Vendedor / Cajero de Mostrador
                </span>
                <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md">
                  Recomendado para empleados
                </span>
              </div>
              <ul className="space-y-1.5 text-xs font-semibold text-slate-700">
                <li className="flex items-start gap-2">
                  <Check className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                  Facturar ventas, recibir abonos, hacer devoluciones e imprimir tirillas.
                </li>
                <li className="flex items-start gap-2">
                  <Check className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                  Abrir/cerrar su turno de caja, anotar gastos y registrar temperatura diaria.
                </li>
                <li className="flex items-start gap-2">
                  <Check className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                  Consultar existencias, precios de venta, ubicaciones y ver sus propios turnos.
                </li>
                <li className="flex items-start gap-2 text-slate-500">
                  <Lock className="h-4 w-4 text-rose-500 shrink-0 mt-0.5" />
                  <span>
                    <strong className="text-slate-700">Protegido:</strong> No puede ver ganancias, ni reportes financieros, ni compras a proveedores, ni crear o borrar usuarios.
                  </span>
                </li>
              </ul>
            </div>

            {/* Tarjeta Administrador */}
            <div className="rounded-2xl border border-violet-200/80 bg-white p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-xl bg-violet-50 border border-violet-200 px-3 py-1 text-xs font-black text-violet-800">
                  <Shield className="h-3.5 w-3.5" />
                  Administrador / Regente
                </span>
                <span className="text-[11px] font-bold text-violet-700 bg-violet-50 px-2 py-0.5 rounded-md">
                  Dueños y encargados
                </span>
              </div>
              <ul className="space-y-1.5 text-xs font-semibold text-slate-700">
                <li className="flex items-start gap-2">
                  <Check className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                  Tiene todos los permisos de venta e inventario del vendedor.
                </li>
                <li className="flex items-start gap-2">
                  <Check className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                  Ve reportes completos, cuánto ganó libre la droguería y todos los cierres de caja.
                </li>
                <li className="flex items-start gap-2">
                  <Check className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                  Registra compras a proveedores, edita precios/costos y da de baja lotes vencidos.
                </li>
                <li className="flex items-start gap-2">
                  <Check className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                  Crea cuentas del equipo, cambia contraseñas, programa turnos y edita datos del recibo.
                </li>
              </ul>
            </div>
          </div>
        </section>
      )}

      {/* 3. KPI CARDS CLARAS */}
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {/* Cupos del Plan */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm transition-all hover:border-emerald-300 hover:shadow-md">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-black uppercase tracking-wider text-slate-500">
                Cupos activos en uso
              </p>
              <p className="mt-1.5 text-2xl sm:text-3xl font-black tracking-tight text-slate-900">
                {kpis.activos}{' '}
                <span className="text-base font-bold text-slate-400">de {maxUsuarios}</span>
              </p>
            </div>
            <div className="rounded-2xl bg-emerald-50 p-3 text-emerald-600 border border-emerald-100">
              <Users className="h-5 w-5" />
            </div>
          </div>
          <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className={`h-full rounded-full transition-all duration-500 ${
                kpis.cupoLleno ? 'bg-amber-500' : 'bg-emerald-500'
              }`}
              style={{ width: `${kpis.ocupacionPct}%` }}
            />
          </div>
          <p className="mt-2.5 text-xs font-semibold text-slate-500">
            {kpis.cuposLibres > 0 ? (
              <>
                Tienes <strong className="text-emerald-700">{kpis.cuposLibres} cupo(s) libre(s)</strong> para agregar personal
              </>
            ) : (
              'Todos los cupos de tu plan están ocupados'
            )}
          </p>
        </div>

        {/* Vendedores */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm transition-all hover:border-sky-300 hover:shadow-md">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-black uppercase tracking-wider text-slate-500">
                Cajeros / Vendedores
              </p>
              <p className="mt-1.5 text-2xl sm:text-3xl font-black tracking-tight text-slate-900">
                {kpis.vendedoresActivos}
              </p>
            </div>
            <div className="rounded-2xl bg-sky-50 p-3 text-sky-600 border border-sky-100">
              <UserCheck className="h-5 w-5" />
            </div>
          </div>
          <p className="mt-3.5 pt-2.5 border-t border-slate-100 text-xs font-semibold text-slate-500">
            Atienden mostrador, caja e inventario sin ver ganancias
          </p>
        </div>

        {/* Administradores */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm transition-all hover:border-violet-300 hover:shadow-md">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-black uppercase tracking-wider text-slate-500">
                Administradores
              </p>
              <p className="mt-1.5 text-2xl sm:text-3xl font-black tracking-tight text-slate-900">
                {kpis.adminsActivos}
              </p>
            </div>
            <div className="rounded-2xl bg-violet-50 p-3 text-violet-600 border border-violet-100">
              <Shield className="h-5 w-5" />
            </div>
          </div>
          <p className="mt-3.5 pt-2.5 border-t border-slate-100 text-xs font-semibold text-slate-500">
            Acceso completo a compras, precios, reportes y personal
          </p>
        </div>

        {/* Pausados */}
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm transition-all hover:border-slate-300 hover:shadow-md">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-black uppercase tracking-wider text-slate-500">
                Accesos pausados
              </p>
              <p className="mt-1.5 text-2xl sm:text-3xl font-black tracking-tight text-slate-900">
                {kpis.pausados}
              </p>
            </div>
            <div className="rounded-2xl bg-slate-100 p-3 text-slate-600 border border-slate-200">
              <PauseCircle className="h-5 w-5" />
            </div>
          </div>
          <p className="mt-3.5 pt-2.5 border-t border-slate-100 text-xs font-semibold text-slate-500">
            No pueden entrar ni ocupan cupo, pero conservan historial
          </p>
        </div>
      </section>

      {/* 4. BARRA DE BÚSQUEDA, FILTROS Y SELECTOR DE VISTA */}
      <section className="rounded-3xl border border-slate-200/80 bg-white p-4 sm:p-5 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar por nombre o usuario..."
            className="w-full pl-10 pr-9 py-2.5 rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white text-sm font-semibold text-slate-900 outline-none focus:border-emerald-500 transition-colors"
          />
          {busqueda && (
            <button
              type="button"
              onClick={() => setBusqueda('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              aria-label="Limpiar búsqueda"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between lg:justify-end gap-2">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'todos', label: `Todos (${kpis.total})` },
                { id: 'activos', label: `Activos (${kpis.activos})` },
                { id: 'vendedores', label: 'Vendedores' },
                { id: 'admins', label: 'Administradores' },
                { id: 'pausados', label: `Pausados (${kpis.pausados})` },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFiltro(f.id)}
                className={`rounded-xl px-3 py-1.5 text-xs font-black transition-colors cursor-pointer ${
                  filtro === f.id
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div className="inline-flex rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setVista('tabla')}
              title="Vista en lista"
              className={`rounded-lg p-1.5 transition-all cursor-pointer ${
                vista === 'tabla'
                  ? 'bg-white text-emerald-600 shadow-sm'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <List className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setVista('tarjetas')}
              title="Vista en tarjetas"
              className={`rounded-lg p-1.5 transition-all cursor-pointer ${
                vista === 'tarjetas'
                  ? 'bg-white text-emerald-600 shadow-sm'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <LayoutGrid className="h-4 w-4" />
            </button>
          </div>
        </div>
      </section>

      {/* 5. LISTADO DEL EQUIPO (TABLA CLARA O TARJETAS) */}
      {usuariosFiltrados.length === 0 ? (
        <div className="rounded-3xl border border-slate-200/80 bg-white p-12 text-center shadow-sm">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
            <Users className="h-6 w-6" />
          </div>
          <p className="text-base font-black text-slate-800">
            No encontramos personas con ese filtro
          </p>
          <p className="mt-1 text-xs font-medium text-slate-500">
            Prueba limpiando la búsqueda o agrega un nuevo integrante con el botón superior.
          </p>
        </div>
      ) : vista === 'tabla' ? (
        <section className="rounded-3xl border border-slate-200/80 bg-white shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50/90 border-b border-slate-200/80 text-xs font-black uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3.5">Integrante del Equipo</th>
                  <th className="px-5 py-3.5">Qué permisos tiene</th>
                  <th className="px-5 py-3.5">Estado de Acceso</th>
                  <th className="px-5 py-3.5 text-right">Acciones claras</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {usuariosFiltrados.map((u) => {
                  const esTuCuenta = u.id === currentUserId
                  const esAdmin = u.role === 'admin'
                  const activo = u.status === 'activo'
                  const nombre = u.full_name || u.username || 'Usuario'
                  const ocupado = procesandoAccionId === u.id

                  return (
                    <tr
                      key={u.id}
                      className={`transition-colors ${
                        activo ? 'hover:bg-slate-50/70' : 'bg-slate-50/40 opacity-80'
                      }`}
                    >
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-3.5">
                          <div
                            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border font-black text-base ${avatarColor(
                              nombre
                            )}`}
                          >
                            {nombre.charAt(0).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-black text-slate-900 text-sm sm:text-base truncate">
                                {nombre}
                              </span>
                              {esTuCuenta && (
                                <span className="rounded-full bg-emerald-100 border border-emerald-200 px-2 py-0.5 text-[10px] font-black uppercase text-emerald-800">
                                  Tú (Sesión actual)
                                </span>
                              )}
                            </div>
                            <p className="text-xs font-semibold text-slate-500 flex items-center gap-1.5 mt-0.5">
                              <User className="h-3 w-3 text-slate-400" />
                              Usuario: <strong className="text-slate-700">{u.username}</strong>
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="px-5 py-4">
                        <div className="space-y-1">
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1 text-xs font-black ${
                              esAdmin
                                ? 'bg-violet-50 text-violet-800 border-violet-200'
                                : 'bg-sky-50 text-sky-800 border-sky-200'
                            }`}
                          >
                            {esAdmin ? (
                              <>
                                <Shield className="h-3.5 w-3.5" />
                                Administrador
                              </>
                            ) : (
                              <>
                                <UserCheck className="h-3.5 w-3.5" />
                                Vendedor de Mostrador
                              </>
                            )}
                          </span>
                          <p className="text-[11px] font-medium text-slate-500">
                            {esAdmin
                              ? 'Ve ganancias, compras, inventario y personal'
                              : 'Vende, maneja caja e inventario (no ve ganancias)'}
                          </p>
                        </div>
                      </td>

                      <td className="px-5 py-4 whitespace-nowrap">
                        {activo ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-xs font-black text-emerald-800">
                            <span className="h-2 w-2 rounded-full bg-emerald-500" />
                            Puede entrar
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 border border-slate-200 px-3 py-1 text-xs font-bold text-slate-600">
                            <PauseCircle className="h-3.5 w-3.5 text-slate-400" />
                            Acceso pausado
                          </span>
                        )}
                      </td>

                      <td className="px-5 py-4 text-right whitespace-nowrap">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => abrirModalClave(u)}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-black text-slate-700 transition-colors cursor-pointer"
                          >
                            <KeyRound className="h-3.5 w-3.5 text-indigo-600" />
                            Cambiar clave
                          </button>

                          <button
                            type="button"
                            onClick={() => abrirModalEditar(u)}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-black text-slate-700 transition-colors cursor-pointer"
                          >
                            <Pencil className="h-3.5 w-3.5 text-emerald-600" />
                            Editar
                          </button>

                          {!esTuCuenta && (
                            <>
                              <button
                                type="button"
                                disabled={ocupado}
                                onClick={() => confirmarCambioEstado(u)}
                                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-black transition-colors cursor-pointer disabled:opacity-50 ${
                                  activo
                                    ? 'border-amber-200 bg-amber-50/70 hover:bg-amber-100 text-amber-900'
                                    : 'border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800'
                                }`}
                              >
                                {activo ? (
                                  <>
                                    <PauseCircle className="h-3.5 w-3.5" />
                                    Pausar acceso
                                  </>
                                ) : (
                                  <>
                                    <PlayCircle className="h-3.5 w-3.5" />
                                    Reactivar
                                  </>
                                )}
                              </button>

                              <button
                                type="button"
                                disabled={ocupado}
                                onClick={() => confirmarEliminar(u)}
                                title="Eliminar cuenta (solo si no tiene ventas registradas)"
                                className="inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white hover:border-rose-200 hover:bg-rose-50 p-1.5 text-slate-400 hover:text-rose-600 transition-colors cursor-pointer disabled:opacity-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {usuariosFiltrados.map((u) => {
            const esTuCuenta = u.id === currentUserId
            const esAdmin = u.role === 'admin'
            const activo = u.status === 'activo'
            const nombre = u.full_name || u.username || 'Usuario'

            return (
              <div
                key={u.id}
                className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-sm flex flex-col justify-between gap-4 hover:border-emerald-300 transition-all"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border font-black text-base ${avatarColor(
                          nombre
                        )}`}
                      >
                        {nombre.charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <h3 className="font-black text-slate-900 truncate">{nombre}</h3>
                        <p className="text-xs font-semibold text-slate-500 truncate">
                          @{u.username}
                        </p>
                      </div>
                    </div>

                    <span
                      className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-black border ${
                        activo
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                          : 'bg-slate-100 text-slate-600 border-slate-200'
                      }`}
                    >
                      {activo ? 'Activo' : 'Pausado'}
                    </span>
                  </div>

                  <div className="rounded-2xl bg-slate-50 border border-slate-200/60 p-3 space-y-1">
                    <div className="flex items-center justify-between">
                      <span
                        className={`text-xs font-black ${
                          esAdmin ? 'text-violet-700' : 'text-sky-700'
                        }`}
                      >
                        {esAdmin ? 'Administrador' : 'Vendedor de Mostrador'}
                      </span>
                      {esTuCuenta && (
                        <span className="text-[10px] font-black uppercase text-emerald-700">
                          Tu cuenta
                        </span>
                      )}
                    </div>
                    <p className="text-xs font-medium text-slate-500">
                      {esAdmin
                        ? 'Control total de compras, ganancias y configuración.'
                        : 'Ventas, turnos de caja, clientes y lectura de inventario.'}
                    </p>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => abrirModalClave(u)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 py-2 text-xs font-black text-slate-700 cursor-pointer"
                  >
                    <KeyRound className="h-3.5 w-3.5 text-indigo-600" />
                    Clave
                  </button>
                  <button
                    type="button"
                    onClick={() => abrirModalEditar(u)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 py-2 text-xs font-black text-slate-700 cursor-pointer"
                  >
                    <Pencil className="h-3.5 w-3.5 text-emerald-600" />
                    Editar
                  </button>
                  {!esTuCuenta && (
                    <button
                      type="button"
                      onClick={() => confirmarCambioEstado(u)}
                      className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border py-2 text-xs font-black cursor-pointer ${
                        activo
                          ? 'border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100'
                          : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                      }`}
                    >
                      {activo ? 'Pausar' : 'Reactivar'}
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </section>
      )}

      {/* ========================================================================
          MODAL 1: AGREGAR PERSONA AL EQUIPO (CLARO Y GUIADO)
         ======================================================================== */}
      <Dialog open={modalCrearAbierto} onOpenChange={setModalCrearAbierto}>
        <DialogContent className="sm:max-w-xl w-[calc(100vw-1.5rem)] max-h-[92vh] overflow-y-auto p-0 sm:p-0 gap-0 rounded-3xl border-0 shadow-2xl [&>button]:text-white [&>button]:opacity-80 [&>button]:hover:opacity-100">
          <div className="bg-gradient-to-r from-slate-900 via-emerald-950 to-teal-950 px-6 py-4 rounded-t-3xl text-white">
            <DialogHeader>
              <DialogTitle className="text-lg sm:text-xl font-black text-white flex items-center gap-2.5 pr-6">
                <div className="rounded-xl bg-emerald-500/20 border border-emerald-400/30 p-2 text-emerald-300 shrink-0">
                  <UserPlus className="h-4 w-4 sm:h-5 sm:w-5" />
                </div>
                Agregar Persona al Equipo
              </DialogTitle>
              <DialogDescription className="text-emerald-100/80 text-xs">
                Crea su correo y contraseña para que pueda iniciar sesión en {drogueriaNombre}.
              </DialogDescription>
            </DialogHeader>
          </div>

          <form onSubmit={handleCrearUsuario} className="p-5 sm:p-6 space-y-4 bg-white rounded-b-3xl">
            {/* Paso 1: Elegir qué rol tendrá con tarjetas clicables súper claras */}
            <div className="space-y-1.5">
              <Label className="text-xs font-black uppercase tracking-wider text-slate-600">
                1. ¿Qué función tendrá esta persona? *
              </Label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setNuevoRol('vendedor')}
                  className={`text-left rounded-2xl border p-3.5 transition-all cursor-pointer ${
                    nuevoRol === 'vendedor'
                      ? 'border-emerald-500 bg-emerald-50/60 ring-2 ring-emerald-500/20'
                      : 'border-slate-200 bg-slate-50/50 hover:bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs sm:text-sm font-black text-slate-900 flex items-center gap-1.5">
                      <UserCheck className="h-4 w-4 text-sky-600" />
                      Vendedor / Cajero
                    </span>
                    {nuevoRol === 'vendedor' && (
                      <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                    )}
                  </div>
                  <p className="text-[11px] font-medium text-slate-500 mt-1">
                    Vende en POS, abre caja y consulta stock. No ve ganancias ni compras.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setNuevoRol('admin')}
                  className={`text-left rounded-2xl border p-3.5 transition-all cursor-pointer ${
                    nuevoRol === 'admin'
                      ? 'border-emerald-500 bg-emerald-50/60 ring-2 ring-emerald-500/20'
                      : 'border-slate-200 bg-slate-50/50 hover:bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs sm:text-sm font-black text-slate-900 flex items-center gap-1.5">
                      <Shield className="h-4 w-4 text-violet-600" />
                      Administrador
                    </span>
                    {nuevoRol === 'admin' && (
                      <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                    )}
                  </div>
                  <p className="text-[11px] font-medium text-slate-500 mt-1">
                    Control completo: ve ganancias, compras, precios y maneja usuarios.
                  </p>
                </button>
              </div>
            </div>

            {/* Paso 2: Nombre y Correo */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="space-y-1 sm:col-span-2">
                <Label className="text-xs font-black uppercase tracking-wider text-slate-600">
                  2. Nombre y Apellido *
                </Label>
                <div className="relative">
                  <User className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-emerald-600" />
                  <Input
                    required
                    value={nuevoNombre}
                    onChange={(e) => {
                      const val = e.target.value
                      setNuevoNombre(val)
                      if (!usernameEditadoManual && !nuevoEmail) {
                        setNuevoUsername(sugerirUsernameDesdeTexto(val))
                      }
                    }}
                    placeholder="Ej. Laura Gómez"
                    className="pl-10 h-10 rounded-xl border-slate-200 bg-slate-50/70 focus:bg-white font-bold"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-black uppercase tracking-wider text-slate-600">
                  3. Correo para iniciar sesión *
                </Label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-emerald-600" />
                  <Input
                    required
                    type="email"
                    value={nuevoEmail}
                    onChange={(e) => {
                      const val = e.target.value
                      setNuevoEmail(val)
                      if (!usernameEditadoManual) {
                        setNuevoUsername(sugerirUsernameDesdeTexto(val))
                      }
                    }}
                    placeholder="laura@gmail.com"
                    className="pl-10 h-10 rounded-xl border-slate-200 bg-slate-50/70 focus:bg-white font-semibold"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-black uppercase tracking-wider text-slate-600">
                  Usuario corto (se llena solo) *
                </Label>
                <Input
                  required
                  value={nuevoUsername}
                  onChange={(e) => {
                    setUsernameEditadoManual(true)
                    setNuevoUsername(e.target.value.replace(/\s+/g, ''))
                  }}
                  placeholder="Ej. laura.gomez"
                  className="h-10 rounded-xl border-slate-200 bg-slate-50/70 focus:bg-white font-semibold"
                />
              </div>
            </div>

            {/* Paso 3: Contraseña con botón de ver y sugerir */}
            <div className="rounded-2xl bg-slate-50 border border-slate-200/80 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label className="text-xs font-black uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                  <KeyRound className="h-3.5 w-3.5 text-emerald-600" />
                  4. Contraseña de Entrada *
                </Label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setNuevaClave(generarClaveSugerida())
                      setVerClaveCrear(true)
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-white border border-slate-200 hover:border-emerald-300 px-2.5 py-1 text-[11px] font-black text-emerald-700 cursor-pointer"
                  >
                    <Sparkles className="h-3 w-3" />
                    Sugerir clave fácil
                  </button>
                  {nuevoEmail && nuevaClave.length >= 8 && (
                    <button
                      type="button"
                      onClick={() => copiarCredenciales(nuevoEmail, nuevaClave, nuevoNombre)}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1 text-[11px] font-black text-white cursor-pointer"
                    >
                      <Copy className="h-3 w-3" />
                      Copiar para WhatsApp
                    </button>
                  )}
                </div>
              </div>

              <div className="relative">
                <Input
                  required
                  type={verClaveCrear ? 'text' : 'password'}
                  value={nuevaClave}
                  onChange={(e) => setNuevaClave(e.target.value)}
                  placeholder="Escribe mínimo 8 letras o números"
                  className="pr-10 h-10 rounded-xl border-slate-200 bg-white font-bold"
                />
                <button
                  type="button"
                  onClick={() => setVerClaveCrear((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  aria-label={verClaveCrear ? 'Ocultar contraseña' : 'Ver contraseña'}
                >
                  {verClaveCrear ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>

              {nuevaClave.length > 0 && (
                <div className="space-y-1">
                  <div className="flex gap-1 h-1.5">
                    {[1, 2, 3, 4].map((step) => (
                      <div
                        key={step}
                        className={`flex-1 rounded-full transition-colors ${
                          fortalezaCrear.puntos >= step
                            ? fortalezaCrear.colorBarra
                            : 'bg-slate-200'
                        }`}
                      />
                    ))}
                  </div>
                  <p className={`text-[11px] font-bold ${fortalezaCrear.colorTexto}`}>
                    {fortalezaCrear.etiqueta}
                  </p>
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
              <Button
                type="button"
                variant="outline"
                onClick={() => setModalCrearAbierto(false)}
                className="rounded-xl font-bold"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={creando}
                className="rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-black px-5 shadow-md shadow-emerald-600/20"
              >
                {creando ? 'Creando cuenta...' : 'Crear Cuenta de Acceso'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* ========================================================================
          MODAL 2: EDITAR DATOS Y ROL
         ======================================================================== */}
      <Dialog
        open={usuarioEditar !== null}
        onOpenChange={(open) => {
          if (!open) setUsuarioEditar(null)
        }}
      >
        <DialogContent className="sm:max-w-lg w-[calc(100vw-1.5rem)] max-h-[92vh] overflow-y-auto p-0 sm:p-0 gap-0 rounded-3xl border-0 shadow-2xl [&>button]:text-white [&>button]:opacity-80 [&>button]:hover:opacity-100">
          <div className="bg-gradient-to-r from-slate-900 via-emerald-950 to-teal-950 px-6 py-4 rounded-t-3xl text-white">
            <DialogHeader>
              <DialogTitle className="text-lg sm:text-xl font-black text-white flex items-center gap-2.5 pr-6">
                <div className="rounded-xl bg-emerald-500/20 border border-emerald-400/30 p-2 text-emerald-300 shrink-0">
                  <Pencil className="h-4 w-4 sm:h-5 sm:w-5" />
                </div>
                Editar Datos y Permisos
              </DialogTitle>
              <DialogDescription className="text-emerald-100/80 text-xs">
                Actualiza el nombre, identificador o nivel de acceso de {usuarioEditar?.full_name || usuarioEditar?.username}.
              </DialogDescription>
            </DialogHeader>
          </div>

          {usuarioEditar && (
            <form onSubmit={handleGuardarEdicion} className="p-5 sm:p-6 space-y-4 bg-white rounded-b-3xl">
              <div className="space-y-1">
                <Label className="text-xs font-black uppercase tracking-wider text-slate-600">
                  Nombre y Apellido
                </Label>
                <Input
                  required
                  value={editNombre}
                  onChange={(e) => setEditNombre(e.target.value)}
                  className="h-10 rounded-xl border-slate-200 bg-slate-50/70 focus:bg-white font-bold"
                />
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-black uppercase tracking-wider text-slate-600">
                  Identificador de usuario
                </Label>
                <Input
                  required
                  value={editUsername}
                  onChange={(e) => setEditUsername(e.target.value.replace(/\s+/g, ''))}
                  className="h-10 rounded-xl border-slate-200 bg-slate-50/70 focus:bg-white font-semibold"
                />
              </div>

              {usuarioEditar.id === currentUserId ? (
                <div className="rounded-2xl bg-emerald-50/80 border border-emerald-200 p-3.5 text-xs font-bold text-emerald-900">
                  Estás editando tu propia cuenta de Administrador. Por seguridad, tu rol y estado activo están protegidos para que nunca pierdas acceso.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="space-y-1">
                    <Label className="text-xs font-black uppercase tracking-wider text-slate-600">
                      Permisos en la droguería
                    </Label>
                    <select
                      value={editRol}
                      onChange={(e) => setEditRol(e.target.value as 'vendedor' | 'admin')}
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-slate-50/70 font-black text-sm text-slate-800 outline-none focus:border-emerald-500"
                    >
                      <option value="vendedor">Vendedor / Cajero</option>
                      <option value="admin">Administrador (Total)</option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <Label className="text-xs font-black uppercase tracking-wider text-slate-600">
                      Estado de entrada
                    </Label>
                    <select
                      value={editEstado}
                      onChange={(e) => setEditEstado(e.target.value as 'activo' | 'inactivo')}
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-slate-50/70 font-black text-sm text-slate-800 outline-none focus:border-emerald-500"
                    >
                      <option value="activo">Puede entrar (Activo)</option>
                      <option value="inactivo">Acceso pausado (Inactivo)</option>
                    </select>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setUsuarioEditar(null)}
                  className="rounded-xl font-bold"
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  disabled={guardandoEdicion}
                  className="rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-black px-5"
                >
                  {guardandoEdicion ? 'Guardando...' : 'Guardar Cambios'}
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* ========================================================================
          MODAL 3: CAMBIAR CONTRASEÑA DE ACCESO
         ======================================================================== */}
      <Dialog
        open={usuarioClave !== null}
        onOpenChange={(open) => {
          if (!open) setUsuarioClave(null)
        }}
      >
        <DialogContent className="sm:max-w-md w-[calc(100vw-1.5rem)] max-h-[92vh] overflow-y-auto p-0 sm:p-0 gap-0 rounded-3xl border-0 shadow-2xl [&>button]:text-white [&>button]:opacity-80 [&>button]:hover:opacity-100">
          <div className="bg-gradient-to-r from-slate-900 via-emerald-950 to-teal-950 px-6 py-4 rounded-t-3xl text-white">
            <DialogHeader>
              <DialogTitle className="text-lg sm:text-xl font-black text-white flex items-center gap-2.5 pr-6">
                <div className="rounded-xl bg-emerald-500/20 border border-emerald-400/30 p-2 text-emerald-300 shrink-0">
                  <KeyRound className="h-4 w-4 sm:h-5 sm:w-5" />
                </div>
                Asignar Nueva Contraseña
              </DialogTitle>
              <DialogDescription className="text-emerald-100/80 text-xs">
                Si {usuarioClave?.full_name || usuarioClave?.username} olvidó su clave, escribe una nueva aquí y entrégasela.
              </DialogDescription>
            </DialogHeader>
          </div>

          {usuarioClave && (
            <form onSubmit={handleGuardarClave} className="p-5 sm:p-6 space-y-4 bg-white rounded-b-3xl">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <Label className="text-xs font-black uppercase tracking-wider text-slate-600">
                    Nueva contraseña *
                  </Label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setClaveCambio(generarClaveSugerida())
                        setVerClaveCambio(true)
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-100 hover:bg-emerald-50 px-2.5 py-1 text-[11px] font-black text-emerald-700 cursor-pointer"
                    >
                      <Sparkles className="h-3 w-3" />
                      Sugerir clave
                    </button>
                    {claveCambio.length >= 8 && (
                      <button
                        type="button"
                        onClick={() =>
                          copiarCredenciales(
                            usuarioClave.username,
                            claveCambio,
                            usuarioClave.full_name || usuarioClave.username
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1 text-[11px] font-black text-white cursor-pointer"
                      >
                        <Copy className="h-3 w-3" />
                        Copiar
                      </button>
                    )}
                  </div>
                </div>

                <div className="relative">
                  <Input
                    required
                    type={verClaveCambio ? 'text' : 'password'}
                    value={claveCambio}
                    onChange={(e) => setClaveCambio(e.target.value)}
                    placeholder="Mínimo 8 caracteres"
                    className="pr-10 h-11 rounded-xl border-slate-200 bg-slate-50/70 focus:bg-white font-bold"
                  />
                  <button
                    type="button"
                    onClick={() => setVerClaveCambio((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                    aria-label={verClaveCambio ? 'Ocultar contraseña' : 'Ver contraseña'}
                  >
                    {verClaveCambio ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>

                {claveCambio.length > 0 && (
                  <p className={`text-xs font-bold ${fortalezaCambio.colorTexto}`}>
                    {fortalezaCambio.etiqueta}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setUsuarioClave(null)}
                  className="rounded-xl font-bold"
                >
                  Cancelar
                </Button>
                <Button
                  type="submit"
                  disabled={guardandoClave}
                  className="rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-black px-5"
                >
                  {guardandoClave ? 'Actualizando...' : 'Guardar Nueva Clave'}
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Diálogo de confirmación unificado para Pausar / Reactivar / Eliminar */}
      <ConfirmarDialogo
        confirmacion={confirmacion}
        cargando={procesandoAccionId !== null}
        onCerrar={() => setConfirmacion(null)}
      />
    </div>
  )
}

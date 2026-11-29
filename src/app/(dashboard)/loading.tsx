export default function DashboardLoading() {
  return (
    <div className="space-y-6 animate-pulse">
      {/* Cabecera / Hero skeleton */}
      <div className="rounded-3xl bg-slate-200/70 h-32 w-full border border-slate-200/60" />

      {/* Tarjetas de indicadores */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="h-28 rounded-2xl bg-white border border-slate-200/80 p-5 space-y-3">
          <div className="h-3 w-24 rounded bg-slate-200" />
          <div className="h-7 w-32 rounded-lg bg-slate-200" />
          <div className="h-2.5 w-20 rounded bg-emerald-100" />
        </div>
        <div className="h-28 rounded-2xl bg-white border border-slate-200/80 p-5 space-y-3">
          <div className="h-3 w-28 rounded bg-slate-200" />
          <div className="h-7 w-28 rounded-lg bg-slate-200" />
          <div className="h-2.5 w-24 rounded bg-slate-100" />
        </div>
        <div className="h-28 rounded-2xl bg-white border border-slate-200/80 p-5 space-y-3">
          <div className="h-3 w-24 rounded bg-slate-200" />
          <div className="h-7 w-36 rounded-lg bg-slate-200" />
          <div className="h-2.5 w-20 rounded bg-slate-100" />
        </div>
        <div className="h-28 rounded-2xl bg-white border border-slate-200/80 p-5 space-y-3">
          <div className="h-3 w-28 rounded bg-slate-200" />
          <div className="h-7 w-24 rounded-lg bg-slate-200" />
          <div className="h-2.5 w-28 rounded bg-emerald-100" />
        </div>
      </div>

      {/* Área principal de trabajo */}
      <div className="rounded-3xl bg-white border border-slate-200/80 p-6 space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div className="h-10 w-64 rounded-xl bg-slate-100" />
          <div className="h-10 w-32 rounded-xl bg-emerald-100/70" />
        </div>
        <div className="space-y-3 pt-2">
          <div className="h-12 w-full rounded-xl bg-slate-100/80" />
          <div className="h-12 w-full rounded-xl bg-slate-50" />
          <div className="h-12 w-full rounded-xl bg-slate-100/60" />
          <div className="h-12 w-full rounded-xl bg-slate-50" />
        </div>
      </div>
    </div>
  )
}

'use client'

import { Type } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { useTamanoLetra } from '@/hooks/use-tamano-letra'
import {
  OPCIONES_TAMANO_LETRA,
  guardarTamanoLetra,
  porcentajeTamanoLetra,
} from '@/lib/preferencias/tamano-letra'
import { cn } from '@/lib/utils'

/** Tamaño de letra de este equipo (Mi Perfil). La muestra "Aa" usa px para que se note la diferencia. */
export function SelectorTamanoLetra({ className }: { className?: string }) {
  const actual = useTamanoLetra()

  return (
    <Card className={cn('border-none shadow-xl shadow-slate-200/50 rounded-[2rem] overflow-hidden', className)}>
      <CardHeader className="bg-slate-50/50 border-b border-slate-100 p-8">
        <CardTitle id="titulo-tamano-letra" className="text-lg font-black text-slate-900 flex items-center">
          <Type className="w-5 h-5 mr-2 text-indigo-500" />
          Tamaño de letra
        </CardTitle>
        <p className="text-sm text-slate-600 mt-1">
          Agranda letras y botones en este computador. Cada equipo guarda su propio tamaño.
        </p>
      </CardHeader>
      <CardContent className="p-8">
        <div role="radiogroup" aria-labelledby="titulo-tamano-letra" className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {OPCIONES_TAMANO_LETRA.map((opcion) => {
            const activo = opcion.valor === actual
            const factor = parseFloat(porcentajeTamanoLetra(opcion.valor)) / 100
            return (
              <button
                key={opcion.valor}
                type="button"
                role="radio"
                aria-checked={activo}
                onClick={() => guardarTamanoLetra(opcion.valor)}
                className={cn(
                  'flex flex-col items-center gap-2 rounded-2xl border-2 px-4 py-5 transition-colors',
                  activo
                    ? 'border-indigo-600 bg-indigo-50 text-indigo-800'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                )}
              >
                <span aria-hidden className="font-black leading-none" style={{ fontSize: `${Math.round(24 * factor)}px` }}>
                  Aa
                </span>
                <span className="text-base font-bold">{opcion.nombre}</span>
              </button>
            )
          })}
        </div>
      </CardContent>
    </Card>
  )
}

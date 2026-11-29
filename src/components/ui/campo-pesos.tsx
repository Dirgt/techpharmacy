'use client'

import * as React from 'react'
import {
  cursorTrasFormatear,
  formatearPesos,
  limpiarPesos,
  numeroDePesos,
  pesosDesdeValor,
} from '@/lib/formato/pesos'

type CampoPesosProps = Omit<
  React.ComponentProps<'input'>,
  'value' | 'defaultValue' | 'onChange' | 'type' | 'inputMode'
> & {
  /** Valor actual: número o texto con punto decimal ("1250000", "12345.5"). Vacío = sin valor. */
  valor: number | string | null | undefined
  /** Recibe el número digitado, o null si el campo quedó vacío. */
  alCambiar: (valor: number | null) => void
  /** Permite centavos con coma (costos de compra). Por defecto, pesos enteros. */
  decimales?: boolean
}

/**
 * Campo de dinero: muestra "1.250.000" mientras se escribe y acepta los puntos
 * de miles digitados a mano. Reemplaza a type="number", que lee "200.000" como 200.
 */
export const CampoPesos = React.forwardRef<HTMLInputElement, CampoPesosProps>(function CampoPesos(
  { valor, alCambiar, decimales = false, onFocus, onBlur, ...props },
  ref
) {
  // Texto mientras se edita (puede terminar en coma); null = mostrar el valor recibido.
  const [texto, setTexto] = React.useState<string | null>(null)
  // Fuerza un render en cada tecla, aunque el texto no cambie (tecla inválida), para
  // que el efecto de abajo devuelva el cursor a su sitio.
  const [, setRevision] = React.useState(0)
  const interno = React.useRef<HTMLInputElement | null>(null)
  const cursor = React.useRef<number | null>(null)

  const asignarRef = React.useCallback(
    (el: HTMLInputElement | null) => {
      interno.current = el
      if (typeof ref === 'function') ref(el)
      else if (ref) ref.current = el
    },
    [ref]
  )

  // Al agregar o quitar puntos el navegador mandaría el cursor al final. Se corrige
  // en el mismo evento (antes de la siguiente tecla), tras el mismo dígito que antes.
  React.useLayoutEffect(() => {
    const campo = interno.current
    if (cursor.current === null || !campo) return
    if (document.activeElement === campo) campo.setSelectionRange(cursor.current, cursor.current)
    cursor.current = null
  })

  const mostrado = texto ?? formatearPesos(pesosDesdeValor(valor, decimales))

  return (
    <input
      autoComplete="off"
      {...props}
      ref={asignarRef}
      type="text"
      inputMode={decimales ? 'decimal' : 'numeric'}
      value={mostrado}
      onFocus={(e) => {
        setTexto(formatearPesos(pesosDesdeValor(valor, decimales)))
        onFocus?.(e)
      }}
      onBlur={(e) => {
        setTexto(null)
        onBlur?.(e)
      }}
      onChange={(e) => {
        const crudo = e.target.value
        const posicion = e.target.selectionStart ?? crudo.length
        const digitosAntes = crudo.slice(0, posicion).replace(/[^\d,]/g, '').length
        const canonico = limpiarPesos(crudo, decimales)
        const nuevo = formatearPesos(canonico)
        cursor.current = cursorTrasFormatear(nuevo, digitosAntes)
        setTexto(nuevo)
        setRevision((r) => r + 1)
        alCambiar(numeroDePesos(canonico))
      }}
    />
  )
})

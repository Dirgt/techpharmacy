import { toast as sonner, type ExternalToast } from 'sonner'

/**
 * Avisos de la app. Sonner los quita a los 4 segundos, poco para leer un error
 * con calma: los errores duran 15 s y las advertencias 10 s (el resto usa los 6 s
 * del Toaster). Todos se pausan con el mouse encima y se cierran con la X.
 */
const DURACION_ERROR_MS = 15_000
const DURACION_ADVERTENCIA_MS = 10_000

type Mensaje = Parameters<typeof sonner.error>[0]

export const toast: typeof sonner = Object.assign(
  (mensaje: Parameters<typeof sonner>[0], datos?: ExternalToast) => sonner(mensaje, datos),
  sonner,
  {
    error: (mensaje: Mensaje, datos?: ExternalToast) =>
      sonner.error(mensaje, { duration: DURACION_ERROR_MS, ...datos }),
    warning: (mensaje: Mensaje, datos?: ExternalToast) =>
      sonner.warning(mensaje, { duration: DURACION_ADVERTENCIA_MS, ...datos }),
  }
)

/**
 * Limpia un texto de búsqueda antes de ponerlo dentro de un filtro PostgREST
 * (.or() o .ilike()). Deja letras (con tildes), números, espacios y . @ - / + (para
 * nombres, códigos, NIT y correos). Quita los comodines (% _ *), las comas, los
 * paréntesis, las comillas y las barras invertidas, porque cambian la gramática del filtro.
 */
export function limpiarBusqueda(texto: string | null | undefined, maximo = 60): string {
  if (!texto) return ''
  return texto
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}\s.@/+-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maximo)
    .trim()
}

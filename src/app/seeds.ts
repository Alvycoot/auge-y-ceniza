const STARTS = ['val', 'nor', 'bru', 'ser', 'mon', 'cal', 'tor', 'gal', 'fer', 'lun', 'ard', 'os', 'ur', 'tam', 'per', 'cas']
const MIDDLES = ['a', 'e', 'i', 'o', 'u', 'an', 'el', 'or', 'ia', 'es']
const ENDS = ['dor', 'mar', 'via', 'nia', 'ceda', 'gor', 'luna', 'bria', 'tana', 'ril', 'dal', 'zar', 'cia', 'mora']

/**
 * Inventa una semilla que se pueda leer y dictar, como «valedor-27».
 * Aquí sí hace falta azar de verdad: solo elige el texto, no toca el mapa.
 */
export function randomSeed(): string {
  const dice = crypto.getRandomValues(new Uint32Array(4))
  const pick = (list: string[], k: number) => list[dice[k]! % list.length]!
  return `${pick(STARTS, 0)}${pick(MIDDLES, 1)}${pick(ENDS, 2)}-${10 + (dice[3]! % 90)}`
}

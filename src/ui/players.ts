import bandos from '../data/bandos.json'

const parse = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]

/** Colores provisionales de cada bando; en la fase 5 se podrán elegir. */
export const PLAYER_COLORS = bandos.colores.map((hex) => ({ hex, rgb: parse(hex) }))

import { Color, Vector3 } from 'three/webgpu'
import type { Character, Corner } from './kaykit.ts'
import type { Vertex } from './mesh.ts'
import { KIND } from './paint.ts'

/** Con qué se cubre un material: un color propio, quién elige el color, o nada, y entonces se quita. */
export type Cloth = keyof typeof KIND | `#${string}` | null
/**
 * Lo que lleva puesto un personaje. Cada material de KayKit ocupa una casilla de su paleta, y
 * la clave es «columna,fila». Si solo vale para una pieza, se pone delante: `Knight_Body/0,1`.
 */
export type Outfit = Record<string, Cloth>

/** Los materiales de cada personaje de KayKit. */
export const KNIGHT = { skin: '0,0', hair: '1,0', plate: '3,0', dark: '4,0', trim: '7,0', strap: '6,0', cape: '0,1', ribbon: '1,1', buckle: '2,1', blade: '3,1', hilt: '5,1', under: '7,1' } as const
export const ROGUE = { skin: '0,0', hair: '1,0', earring: '3,0', strap: '5,0', belt: '6,0', tunic: '0,1', scarf: '1,1', shorts: '7,1', boots: '3,2', gloves: '5,2' } as const
export const BARBARIAN = { skin: '0,0', beard: '1,0', studs: '3,0', strap: '6,0', pelt: '7,0', tunic: '0,1', sleeves: '1,1', fur: '2,1', blade: '3,1', hilt: '5,1', trousers: '7,1', wraps: '2,2', boots: '3,2', gloves: '7,2' } as const

/** Los tonos del paquete son muy vivos: se apagan un poco para casar con el terreno. */
const CALM = 0.72
const LIFT = 1.12

export interface Piece {
  name: string
  corners: Corner[]
}
export const pick = (who: Character, names: readonly string[]): Piece[] => names.map((name) => ({ name, corners: who.part(name) }))
/** Cuerpo, brazos y piernas de un personaje. */
export const body = (prefix: string): string[] => ['Body', 'ArmLeft', 'ArmRight', 'LegLeft', 'LegRight'].map((part) => `${prefix}_${part}`)

/** Viste piezas de KayKit. De las que se cubren se guarda solo la claridad, comparada con la media de su material. */
export function dress(pieces: readonly Piece[], outfit: Outfit): Vertex[] {
  const light = ([r, g, b]: Corner['rgb']) => 0.21 * r + 0.72 * g + 0.07 * b
  const groups = new Map<string, { cloth: Cloth | undefined; faces: Corner[][] }>()
  for (const { name, corners } of pieces) {
    for (let i = 0; i < corners.length; i += 3) {
      const { cell } = corners[i]!
      const own = `${name}/${cell}` in outfit ? `${name}/${cell}` : cell
      const group = groups.get(own) ?? { cloth: outfit[own], faces: [] }
      group.faces.push(corners.slice(i, i + 3))
      groups.set(own, group)
    }
  }
  const out: Vertex[] = []
  for (const { cloth, faces } of groups.values()) {
    if (cloth === null) continue
    const kind = cloth === undefined || cloth.startsWith('#') ? KIND.own : KIND[cloth as keyof typeof KIND]
    const corners = faces.flat()
    const mean = corners.reduce((sum, { rgb }) => sum + light(rgb), 0) / corners.length
    const color = cloth?.startsWith('#') ? new Color(cloth) : new Color(1, 1, 1)
    // El metal y lo que no se cubre conservan su color.
    const kept = cloth === undefined || kind === KIND.metal
    for (const { p, w, rgb } of corners) {
      const lit = light(rgb)
      const shade = Math.min(1.5, Math.max(0.5, lit / mean))
      out.push({ p, w, kind, color: kept ? (rgb.map((c) => (lit + (c - lit) * CALM) * LIFT) as Vertex['color']) : [color.r * shade, color.g * shade, color.b * shade] })
    }
  }
  return out
}

const middleOf = (face: readonly { p: Vector3 }[]) => face.reduce((sum, { p }) => sum.add(p), new Vector3()).divideScalar(3)

/** Se queda solo con las caras que cumplan algo: el pelo que asomaría por un casco, por ejemplo. */
export const cut = (pieces: readonly Piece[], keep: (middle: Vector3, cell: string) => boolean): Piece[] =>
  pieces.map(({ name, corners }) => ({ name, corners: corners.filter((_, i) => keep(middleOf(corners.slice(i - (i % 3), i - (i % 3) + 3)), corners[i]!.cell)) }))

/** Da al bando las caras que cumplan algo. */
export function repaint(soup: readonly Vertex[], match: (middle: Vector3) => boolean, cloth: 'primary' | 'secondary'): Vertex[] {
  const chosen = soup.map((_, i) => match(middleOf(soup.slice(i - (i % 3), i - (i % 3) + 3))))
  const light = ({ color: [r, g, b] }: Vertex) => 0.21 * r + 0.72 * g + 0.07 * b
  const mean = soup.reduce((sum, vertex, i) => sum + (chosen[i] ? light(vertex) : 0), 0) / Math.max(1, chosen.filter(Boolean).length)
  return soup.map((vertex, i) => {
    const shade = light(vertex) / mean
    return chosen[i] ? { ...vertex, kind: KIND[cloth], color: [shade, shade, shade] } : vertex
  })
}

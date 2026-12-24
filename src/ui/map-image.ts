import { RESOURCES, Suelo, type GameMap } from '../sim/map/types.ts'

type Rgb = readonly [number, number, number]

const GROUND: Record<number, Rgb> = {
  [Suelo.Hierba]: [122, 148, 74],
  [Suelo.HierbaSeca]: [163, 160, 92],
  [Suelo.Tierra]: [146, 118, 82],
  [Suelo.Arena]: [214, 190, 139],
  [Suelo.Roca]: [134, 128, 124],
  [Suelo.Nieve]: [232, 236, 240],
  [Suelo.Vado]: [104, 168, 176],
  [Suelo.Agua]: [48, 101, 133],
}
const NODE: Record<string, Rgb> = { comida: [190, 52, 74], madera: [56, 84, 46], oro: [246, 196, 62], piedra: [216, 219, 222] }

/**
 * Dibuja el mapa visto desde arriba, con sombreado de relieve. Solo marca las bases de los
 * bandos de los que se da el color, y con `bare` tampoco dibuja los recursos.
 * Es una función pura: sirve igual en la página que en las herramientas.
 */
export function paintMap(map: GameMap, scale: number, colors: readonly Rgb[], bare = false): { width: number; data: Uint8ClampedArray<ArrayBuffer> } {
  const { size, heights, ground, nodes, ruins, bases } = map
  const width = size * scale
  const data = new Uint8ClampedArray(width * width * 4)
  const n = size + 1

  for (let py = 0; py < width; py++) {
    for (let px = 0; px < width; px++) {
      const tx = Math.floor(px / scale)
      const ty = Math.floor(py / scale)
      const i = ty * n + tx
      const slopeX = heights[i + 1]! - heights[i]! + heights[i + n + 1]! - heights[i + n]!
      const slopeY = heights[i + n]! - heights[i]! + heights[i + n + 1]! - heights[i + 1]!
      const kind = ground[ty * size + tx]!
      const water = kind >= Suelo.Vado
      const shade = water ? 1 + Math.max(heights[i]!, -3) * 0.06 : 1 + Math.max(-0.5, Math.min(0.42, (slopeX + slopeY) * 0.3))
      const c = GROUND[kind]!
      const o = (py * width + px) * 4
      data[o] = c[0] * shade
      data[o + 1] = c[1] * shade
      data[o + 2] = c[2] * shade
      data[o + 3] = 255
    }
  }

  const fill = (x: number, y: number, c: Rgb, inset: number, shade = 1) => {
    for (let py = y * scale + inset; py < (y + 1) * scale - inset; py++) {
      for (let px = x * scale + inset; px < (x + 1) * scale - inset; px++) {
        const o = (py * width + px) * 4
        data[o] = c[0] * shade
        data[o + 1] = c[1] * shade
        data[o + 2] = c[2] * shade
      }
    }
  }
  for (let k = 0; k < (bare ? 0 : nodes.count); k++) {
    const kind = RESOURCES[nodes.kind[k]!]!
    fill(nodes.x[k]!, nodes.y[k]!, NODE[kind]!, 0, kind === 'madera' ? 0.82 + (nodes.variant[k]! / 255) * 0.4 : 1)
  }
  for (let k = 0; k < ruins.count; k++) fill(ruins.x[k]!, ruins.y[k]!, [92, 86, 92], 0)

  for (const base of bases) {
    const color = colors[base.jugador]
    if (!color) continue
    const cx = (base.x + 0.5) * scale
    const cy = (base.y + 0.5) * scale
    const r = Math.max(5, scale * 3.2)
    for (let py = Math.floor(cy - r - 2); py <= cy + r + 2; py++) {
      for (let px = Math.floor(cx - r - 2); px <= cx + r + 2; px++) {
        const d = Math.sqrt((px - cx) * (px - cx) + (py - cy) * (py - cy))
        if (d > r + 2 || px < 0 || py < 0 || px >= width || py >= width) continue
        const o = (py * width + px) * 4
        const c: Rgb = d > r - 0.5 ? [250, 246, 236] : color
        data[o] = c[0]
        data[o + 1] = c[1]
        data[o + 2] = c[2]
      }
    }
  }
  return { width, data }
}

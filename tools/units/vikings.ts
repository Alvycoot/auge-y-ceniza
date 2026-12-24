import { Shape, solid, tinted } from '../../src/render/shape.ts'
import { DARK_WOOD, PLANK } from '../../src/render/tones.ts'
import { board, boss, BRONZE, DARK_STEEL, oval, round, STEEL, v, wrap, type Hoop } from './craft.ts'
import { mask } from './paint.ts'

/** Equipo de los vikingos. */
const PRIMARY = tinted(mask('primary'))
const SECONDARY = tinted(mask('secondary'))
const FUR = solid('#d9ccb4')

const CONE: readonly Hoop[] = [[1.78, 0.6, 0.59], [1.98, 0.585, 0.575], [2.19, 0.46, 0.455], [2.38, 0.26, 0.26], [2.53, 0.04, 0.04]]

/** Casco de gajos con guarda para los ojos y malla en la nuca. */
export function spangenhelm(): Shape {
  const s = new Shape()
  s.loft(CONE.map(round), 8, STEEL, (p) => 0.85 + 0.4 * Math.max(0, p.y - 1.8))
  // Los nervios van por las aristas que separan los gajos.
  for (let turn = 0; turn < 4; turn++) {
    const at = ([y, wide, deep]: Hoop) => v(Math.sin((turn * Math.PI) / 2) * (wide + 0.005), y, Math.cos((turn * Math.PI) / 2) * (deep + 0.005))
    for (let k = 0; k + 1 < CONE.length; k++) s.tube(at(CONE[k]!), at(CONE[k + 1]!), 0.045, k === 3 ? 0.03 : 0.045, 4, BRONZE, () => 1.05, false)
  }
  wrap(s, [[1.74, 0.625, 0.615], [1.87, 0.63, 0.62]], [-Math.PI, Math.PI], 10, BRONZE)
  s.box(v(0, 1.6, 0.62), v(0.09, 0.32, 0.07), BRONZE, 0, 1.2)
  for (const side of [-1, 1]) {
    const guard = [v(side * 0.05, 1.55, 0.63), v(side * 0.2, 1.47, 0.61), v(side * 0.36, 1.55, 0.53), v(side * 0.42, 1.74, 0.47)]
    for (let k = 0; k + 1 < guard.length; k++) s.tube(guard[k]!, guard[k + 1]!, 0.034, 0.034, 4, BRONZE, () => 1, false)
  }
  wrap(s, [[1.16, 0.62, 0.6], [1.45, 0.62, 0.61], [1.8, 0.6, 0.59]], [1.35, 2 * Math.PI - 1.35], 7, DARK_STEEL, (p) => 0.7 + 0.4 * (p.y - 1.16))
  return s
}

/** Escudo redondo de tablas pintado a gajos. */
export function roundel(): Shape {
  const size = 0.5
  const bulge = (x: number, y: number) => 0.07 * (1 - (x * x + y * y) / (size * size))
  const s = board({ outline: oval(size, size, 16), bulge, rings: [1, 0.9, 0.3], paint: (ring, k) => (ring === 0 ? DARK_WOOD : Math.floor(k / 2) % 2 ? SECONDARY : PRIMARY), back: PLANK })
  boss(s, bulge(0, 0), 0.15, STEEL)
  return s
}

/** Gorro de lana con vuelta de piel. */
export function woolCap(): Shape {
  const s = new Shape()
  s.loft([round([1.88, 0.58, 0.565]), round([2.1, 0.53, 0.52]), round([2.32, 0.37, 0.37, -0.06]), round([2.5, 0.17, 0.18, -0.17]), round([2.6, 0.03, 0.03, -0.26])], 9, PRIMARY, (p) => 0.85 + 0.35 * (p.y - 1.9))
  s.loft([round([1.77, 0.61, 0.6]), round([1.84, 0.655, 0.645]), round([1.94, 0.63, 0.62]), round([1.98, 0.58, 0.57])], 9, FUR, (p) => 0.75 + 1.2 * (p.y - 1.77))
  return s
}

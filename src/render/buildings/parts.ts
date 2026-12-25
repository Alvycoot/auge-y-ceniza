import { Vector3, type BufferGeometry } from 'three/webgpu'
import { createRng } from '../../sim/random.ts'
import { Shape, solid, tinted, type Shade } from '../shape.ts'
import { CLOTH, DARK_STONE, DARK_WOOD, GOLD, PLANK, STONE, WOOD } from '../tones.ts'

const v = (x: number, y: number, z: number) => new Vector3(x, y, z)

/** Lo que crece en los cultivos: la máscara a medias le dice al material que es una planta. */
const PLANT = tinted(0.5)
const SOIL = solid('#6b4a31')
const ROPE = solid('#c9b183')

/** Andamio alrededor de una obra. Mide 1 de alto: se estira según el edificio. */
function scaffold(side: number): BufferGeometry {
  const s = new Shape()
  const half = side / 2 - 0.06
  const spans = Math.max(2, Math.round(side / 1.5))
  const at = (edge: number, k: number) => {
    const along = -half + (2 * half * k) / spans
    return ([v(along, 0, half), v(half, 0, -along), v(-along, 0, -half), v(-half, 0, along)] as const)[edge]!
  }
  for (let edge = 0; edge < 4; edge++) {
    for (let k = 0; k < spans; k++) {
      const a = at(edge, k)
      const b = at(edge, k + 1)
      s.box(v(a.x, 0.52, a.z), v(0.09, 1.04, 0.09), WOOD)
      for (const y of [0.36, 0.72]) {
        const middle = a.clone().lerp(b, 0.5)
        const long = a.distanceTo(b)
        const flat = edge % 2 === 0
        // Pasarela hacia dentro y travesaño por fuera.
        s.box(v(middle.x * (flat ? 1 : 0.93), y, middle.z * (flat ? 0.93 : 1)), v(flat ? long : 0.26, 0.018, flat ? 0.26 : long), PLANK, 0, 1, () => 0.9 + ((k + edge) % 3) * 0.08)
        s.box(v(middle.x, y + 0.13, middle.z), v(flat ? long : 0.05, 0.016, flat ? 0.05 : long), DARK_WOOD)
      }
      if ((k + edge) % 2 === 0) s.tube(a.clone().setY(0.02), b.clone().setY(0.36), 0.028, 0.028, 4, DARK_WOOD, undefined, false)
    }
  }
  // Escalera al frente.
  const x = -half + 0.55
  for (const dx of [-0.13, 0.13]) s.tube(v(x + dx, 0, half + 0.3), v(x + dx, 0.8, half + 0.04), 0.025, 0.025, 4, PLANK)
  for (let k = 1; k < 9; k++) s.box(v(x, k * 0.088, half + 0.3 - k * 0.029), v(0.26, 0.012, 0.035), WOOD)
  return s.build()
}

/** Solar marcado con estacas y cuerda, con el material ya preparado. */
function plot(side: number): BufferGeometry {
  const s = new Shape()
  const half = side / 2 - 0.12
  const corners = [v(-half, 0, half), v(half, 0, half), v(half, 0, -half), v(-half, 0, -half)]
  corners.forEach((p, k) => {
    s.box(v(p.x, 0.26, p.z), v(0.09, 0.72, 0.09), WOOD, 0.3, 0.8)
    const next = corners[(k + 1) % 4]!
    s.tube(v(p.x, 0.44, p.z), v(next.x, 0.44, next.z), 0.016, 0.016, 3, ROPE, undefined, false)
    s.quad(v(p.x + 0.04, 0.4, p.z), v(p.x + 0.36, 0.45, p.z + 0.02), v(p.x + 0.36, 0.57, p.z + 0.02), v(p.x + 0.04, 0.6, p.z), CLOTH)
    s.quad(v(p.x + 0.04, 0.6, p.z), v(p.x + 0.36, 0.57, p.z + 0.02), v(p.x + 0.36, 0.45, p.z + 0.02), v(p.x + 0.04, 0.4, p.z), CLOTH, () => 0.85)
  })
  // En los solares pequeños, los montones se arriman.
  const tight = Math.min(1, half / 1.3)
  for (let k = 0; k < 7; k++) {
    const row = k < 4 ? 0 : 1
    s.box(v((-0.5 + (k % 4) * 0.16 + row * 0.08) * tight, 0.07 + row * 0.13, -0.1), v(0.14 * tight, 0.12, 1.15 * tight), k % 2 ? PLANK : WOOD, 0.06)
  }
  for (const [x, y, z, turn] of [[0.55, 0.12, -0.25, 0.1], [0.62, 0.12, 0.2, -0.2], [0.98, 0.12, 0.02, 0.4], [0.6, 0.35, 0, 0.3]] as const) s.box(v(x * tight, y, z), v(0.42 * tight, 0.24, 0.32), STONE, turn, 0.96)
  return s.build()
}

/** Lo que queda de un edificio: sillares, vigas y tablas del tejado, más altos hacia el centro. */
function rubble(side: number): BufferGeometry {
  const s = new Shape()
  const rng = createRng(`escombros-${side}`)
  const half = side / 2 - 0.25
  const spot = () => {
    const a = rng.range(0, Math.PI * 2)
    const r = Math.sqrt(rng.next())
    return v(Math.cos(a) * r * half, (1 - r) * side * 0.13, Math.sin(a) * r * half)
  }
  for (let k = 0; k < side * side * 3; k++) {
    const p = spot()
    const size = rng.range(0.16, 0.42)
    s.box(v(p.x, p.y + size * 0.25, p.z), v(size * rng.range(0.9, 1.5), size * rng.range(0.6, 0.9), size), rng.next() < 0.45 ? DARK_STONE : STONE, rng.range(0, 3), rng.range(0.75, 1), () => rng.range(0.85, 1.08))
  }
  for (let k = 0; k < side * 3; k++) {
    const p = spot()
    const a = rng.range(0, Math.PI * 2)
    const long = rng.range(0.35, 0.75)
    const dip = v(Math.cos(a) * long, rng.range(0.08, 0.5), Math.sin(a) * long)
    s.tube(p.clone().sub(dip).setY(Math.max(-0.05, p.y - dip.y * 0.4)), p.clone().add(dip), 0.06, 0.055, 4, k % 3 ? WOOD : DARK_WOOD)
  }
  for (let k = 0; k < side * 2; k++) {
    const p = spot()
    s.box(v(p.x, p.y + 0.2, p.z), v(rng.range(0.3, 0.7), 0.05, rng.range(0.16, 0.26)), k % 2 ? CLOTH : PLANK, rng.range(0, 3), 1, () => 0.8)
  }
  return s.build()
}

/** Una casilla de cultivo: tres surcos con su siembra. La altura del terreno se le suma al dibujarla. */
function furrow(): BufferGeometry {
  const s = new Shape()
  const rng = createRng('surco')
  const damp: Shade = (p) => (p.y > 0.05 ? 1.18 : 0.78)
  const steps = 3
  for (let row = 0; row < 3; row++) {
    const z = -1 / 3 + row / 3
    for (let k = 0; k < steps; k++) {
      const [a, b] = [-0.5 + k / steps, -0.5 + (k + 1) / steps]
      const [near, far] = [z + 1 / 6, z - 1 / 6]
      s.quad(v(a, 0.025, near), v(b, 0.025, near), v(b, 0.1, z), v(a, 0.1, z), SOIL, damp)
      s.quad(v(a, 0.1, z), v(b, 0.1, z), v(b, 0.025, far), v(a, 0.025, far), SOIL, damp)
    }
    for (let k = 0; k < 5; k++) {
      const x = -0.4 + k * 0.2 + rng.range(-0.04, 0.04)
      const pz = z + rng.range(-0.03, 0.03)
      const high = rng.range(0.4, 0.52)
      const turn = rng.range(0, 3)
      const shade: Shade = (p) => 0.6 + Math.min(1, p.y / 0.4) * 0.6
      for (let j = 0; j < 3; j++) {
        const a = turn + (j * Math.PI * 2) / 3
        const b = a + (Math.PI * 2) / 3
        const at = (angle: number, r: number, y: number) => v(x + Math.cos(angle) * r, y, pz + Math.sin(angle) * r)
        s.quad(at(b, 0.035, 0.07), at(a, 0.035, 0.07), at(a, 0.085, high * 0.72), at(b, 0.085, high * 0.72), PLANT, shade)
        s.tri(at(b, 0.085, high * 0.72), at(a, 0.085, high * 0.72), v(x, high, pz), PLANT, shade)
      }
    }
  }
  return s.build()
}

/** Mojones de un cultivo: cuatro estacas con un banderín. */
function markers(side: number): BufferGeometry {
  const s = new Shape()
  const half = side / 2 - 0.08
  for (const [x, z] of [[-half, half], [half, half], [half, -half], [-half, -half]] as const) {
    s.box(v(x, 0.3, z), v(0.085, 0.72, 0.085), WOOD, 0.4, 0.85)
    for (const back of [false, true]) {
      const [a, b, c] = [v(x + 0.03, 0.62, z), v(x + 0.03, 0.42, z), v(x + 0.34, 0.52, z)]
      if (back) s.tri(a, c, b, CLOTH, () => 0.85)
      else s.tri(b, c, a, CLOTH)
    }
  }
  return s.build()
}

/** Bandera que marca adónde van las unidades nuevas. */
function rallyFlag(): BufferGeometry {
  const s = new Shape()
  s.tube(v(0, -0.1, 0), v(0, 1.75, 0), 0.04, 0.03, 5, DARK_WOOD)
  s.tube(v(0, 1.75, 0), v(0, 1.9, 0), 0.055, 0, 5, GOLD, undefined, false)
  const at = (t: number, top: boolean) => v(0.03 + t * 0.85, (top ? 1.68 : 1.12) + (top ? -1 : 1) * t * 0.2, Math.sin(t * 5) * 0.06)
  for (let k = 0; k < 4; k++) {
    const [a, b] = [k / 4, (k + 1) / 4]
    s.quad(at(a, false), at(b, false), at(b, true), at(a, true), CLOTH, () => 1.05 - (k % 2) * 0.12)
    s.quad(at(a, true), at(b, true), at(b, false), at(a, false), CLOTH, () => 0.85)
  }
  return s.build()
}

/** Llama de un brasero. Va aparte porque brilla con luz propia. */
function flame(): BufferGeometry {
  const s = new Shape()
  const white = solid('#ffffff')
  for (const [x, z, h, r] of [[0, 0, 0.78, 0.17], [0.12, 0.05, 0.5, 0.1], [-0.1, 0.08, 0.56, 0.11], [0, -0.13, 0.46, 0.1]] as const) {
    s.tube(v(x, 0, z), v(x, h * 0.3, z), r * 0.6, r, 5, white, undefined, false)
    s.tube(v(x, h * 0.3, z), v(x * 0.6, h, z * 0.6), r, 0, 5, white, undefined, false)
  }
  return s.build()
}

/** Lados que puede tener un edificio, en casillas. Los de 5 son los centros urbanos de las partidas de antes. */
const SIDES = [2, 3, 4, 5, 6]

/** Todo lo que se dibuja alrededor de los edificios y no viene en su archivo. */
export const createParts = () => ({
  scaffolds: new Map(SIDES.map((side) => [side, scaffold(side)])),
  plots: new Map(SIDES.map((side) => [side, plot(side)])),
  rubbles: new Map(SIDES.map((side) => [side, rubble(side)])),
  furrow: furrow(),
  markers: markers(3),
  flag: rallyFlag(),
  flame: flame(),
})

import { BufferAttribute, BufferGeometry, Color, IcosahedronGeometry, Vector3 } from 'three/webgpu'
import { createRng, type Rng } from '../sim/random.ts'

/**
 * Modelos hechos por código, en el mismo estilo de caras planas que los de KayKit.
 *
 * Los colores se guardan a la mitad para que quepan valores de hasta 2. Donde la
 * máscara (alfa) vale 1, el color es solo claridad: el tinte lo pone el juego
 * (hojas según la zona, telas según el jugador).
 */
interface Paint {
  color: Color
  mask: 0 | 1
}
type Shade = (p: Vector3) => number

const solid = (hex: string): Paint => ({ color: new Color(hex), mask: 0 })
const TINT: Paint = { color: new Color(1, 1, 1), mask: 1 }
const even: Shade = () => 1

class Shape {
  private position: number[] = []
  private normal: number[] = []
  private color: number[] = []
  /** Bolas ya añadidas, con el tamaño que es seguro que tapan y sus vértices. */
  private lobes: { center: Vector3; inner: Vector3; from: number; to: number }[] = []

  tri(a: Vector3, b: Vector3, c: Vector3, paint: Paint, shade: Shade = even, up = false) {
    const n = up ? new Vector3(0, 1, 0) : new Vector3().subVectors(b, a).cross(new Vector3().subVectors(c, a)).normalize()
    for (const p of [a, b, c]) {
      const k = shade(p) / 2
      this.position.push(p.x, p.y, p.z)
      this.normal.push(n.x, n.y, n.z)
      this.color.push(paint.color.r * k, paint.color.g * k, paint.color.b * k, paint.mask)
    }
  }

  quad(a: Vector3, b: Vector3, c: Vector3, d: Vector3, paint: Paint, shade: Shade = even) {
    this.tri(a, b, c, paint, shade)
    this.tri(a, c, d, paint, shade)
  }

  /** Bola facetada e irregular: copas, matas, bayas. */
  blob(center: Vector3, radius: Vector3, detail: number, jitter: number, rng: Rng, paint: Paint, shade: Shade = even) {
    const source = new IcosahedronGeometry(1, detail).getAttribute('position')
    const moved = new Map<string, Vector3>()
    const at = (i: number) => {
      const p = new Vector3().fromBufferAttribute(source, i)
      const key = `${p.x.toFixed(3)},${p.y.toFixed(3)},${p.z.toFixed(3)}`
      let q = moved.get(key)
      if (!q) {
        q = p.multiplyScalar(1 + rng.range(-jitter, jitter)).multiply(radius).add(center)
        moved.set(key, q)
      }
      return q
    }
    const from = this.position.length / 3
    for (let i = 0; i < source.count; i += 3) this.tri(at(i), at(i + 1), at(i + 2), paint, shade)
    const inner = radius.clone().multiplyScalar((detail === 0 ? 0.79 : 0.9) * (1 - jitter))
    this.lobes.push({ center, inner, from, to: this.position.length / 3 })
  }

  /** ¿Queda este triángulo entero dentro de otra bola? Entonces nunca se ve. */
  private buried(vertex: number): boolean {
    return this.lobes.some(({ center, inner, from, to }) => {
      if (vertex >= from && vertex < to) return false
      for (let k = vertex * 3; k < vertex * 3 + 9; k += 3) {
        const x = (this.position[k]! - center.x) / inner.x
        const y = (this.position[k + 1]! - center.y) / inner.y
        const z = (this.position[k + 2]! - center.z) / inner.z
        if (x * x + y * y + z * z > 1) return false
      }
      return true
    })
  }

  /** Tubo entre dos puntos, con distinto grosor en cada extremo. */
  tube(from: Vector3, to: Vector3, r0: number, r1: number, sides: number, paint: Paint, shade: Shade = even, caps = true) {
    const axis = new Vector3().subVectors(to, from).normalize()
    const u = new Vector3(Math.abs(axis.y) > 0.9 ? 1 : 0, Math.abs(axis.y) > 0.9 ? 0 : 1, 0).cross(axis).normalize()
    const v = new Vector3().crossVectors(axis, u)
    const ring = (o: Vector3, r: number, k: number) => {
      const a = (k / sides) * Math.PI * 2
      return new Vector3().copy(o).addScaledVector(u, Math.cos(a) * r).addScaledVector(v, Math.sin(a) * r)
    }
    for (let k = 0; k < sides; k++) {
      const a = ring(from, r0, k)
      const b = ring(from, r0, k + 1)
      const c = ring(to, r1, k + 1)
      const d = ring(to, r1, k)
      if (r1 > 0.001) this.quad(a, b, c, d, paint, shade)
      else this.tri(a, b, to, paint, shade)
      if (caps && r1 > 0.001) this.tri(d, c, to, paint, shade)
    }
  }

  box(center: Vector3, size: Vector3, paint: Paint, turn = 0, taper = 1, shade: Shade = even) {
    const c = Math.cos(turn)
    const s = Math.sin(turn)
    const at = (x: number, y: number, z: number) => {
      const k = y > 0 ? taper : 1
      const px = x * size.x * 0.5 * k
      const pz = z * size.z * 0.5 * k
      return new Vector3(center.x + px * c + pz * s, center.y + y * size.y * 0.5, center.z - px * s + pz * c)
    }
    const [a, b, d, e] = [at(-1, -1, 1), at(1, -1, 1), at(1, 1, 1), at(-1, 1, 1)]
    const [f, g, h, i] = [at(1, -1, -1), at(-1, -1, -1), at(-1, 1, -1), at(1, 1, -1)]
    this.quad(a, b, d, e, paint, shade)
    this.quad(f, g, h, i, paint, shade)
    this.quad(b, f, i, d, paint, shade)
    this.quad(g, a, e, h, paint, shade)
    this.quad(e, d, i, h, paint, shade)
  }

  build(): BufferGeometry {
    const seen: number[] = []
    for (let i = 0; i < this.position.length / 3; i += 3) if (!this.buried(i)) seen.push(i, i + 1, i + 2)
    const pick = (values: number[], size: number) => new BufferAttribute(Float32Array.from({ length: seen.length * size }, (_, k) => values[seen[Math.floor(k / size)]! * size + (k % size)]!), size)
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', pick(this.position, 3))
    geometry.setAttribute('normal', pick(this.normal, 3))
    geometry.setAttribute('color', pick(this.color, 4))
    return geometry
  }
}

const v = (x: number, y: number, z: number) => new Vector3(x, y, z)
/** Más oscuro abajo y más claro arriba, como si la copa se diera sombra. */
const canopy = (low: number, high: number, dark = 0.5, bright = 1.2): Shade => (p) => dark + (bright - dark) * Math.min(1, Math.max(0, (p.y - low) / (high - low)))

const BARK = solid('#6b4a30')
const PALE_BARK = solid('#8a7257')

function oak(seed: string): BufferGeometry {
  const rng = createRng(seed)
  const s = new Shape()
  const lean = v(rng.range(-0.1, 0.1), 0.85, rng.range(-0.1, 0.1))
  s.tube(v(0, -0.15, 0), lean, 0.15, 0.09, 6, BARK, canopy(-0.2, 0.9, 0.7, 1.05))
  const turn = rng.range(0, 6)
  const shade = canopy(0.65, 2.15)
  s.blob(v(0, 1.45, 0), v(0.62, 0.62, 0.62), 1, 0.13, rng, TINT, shade)
  for (let k = 0; k < 4; k++) {
    const a = turn + k * 1.57 + rng.range(-0.3, 0.3)
    const r = rng.range(0.36, 0.48)
    const size = rng.range(0.38, 0.5)
    s.blob(v(Math.cos(a) * r, rng.range(1.08, 1.4), Math.sin(a) * r), v(size, size * 0.85, size), 1, 0.13, rng, TINT, shade)
  }
  return s.build()
}

function poplar(): BufferGeometry {
  const rng = createRng('chopo')
  const s = new Shape()
  s.tube(v(0, -0.15, 0), v(0, 0.5, 0), 0.1, 0.08, 6, PALE_BARK)
  s.blob(v(0, 1.35, 0), v(0.4, 1.05, 0.4), 2, 0.09, rng, TINT, canopy(0.35, 2.4))
  return s.build()
}

function palm(seed: string): BufferGeometry {
  const rng = createRng(seed)
  const s = new Shape()
  const bend = rng.range(0.25, 0.55)
  const at = (t: number) => v(bend * t * t, 2.15 * t, 0)
  for (let k = 0; k < 5; k++) s.tube(at(k / 5 - (k ? 0 : 0.07)), at((k + 1) / 5), 0.12 - k * 0.011, 0.095 - k * 0.011, 6, PALE_BARK, canopy(-0.2, 2.2, 0.75, 1.1), false)
  const top = at(1)
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * Math.PI * 2 + rng.range(-0.18, 0.18)
    const reach = rng.range(0.85, 1.15)
    const droop = rng.range(0.5, 0.95)
    const dir = v(Math.cos(a), 0, Math.sin(a))
    const across = v(-dir.z, 0, dir.x)
    // Cada hoja es una cinta doblada por el nervio que se arquea hacia abajo.
    const spine = (t: number) => v(top.x + dir.x * reach * t, top.y + 0.32 * t - droop * t * t, top.z + dir.z * reach * t)
    const width = (t: number) => 0.17 * Math.sin(Math.PI * Math.min(1, 0.12 + t * 0.88))
    const shade: Shade = (p) => 0.6 + 0.6 * Math.min(1, v(p.x - top.x, 0, p.z - top.z).length() / reach)
    for (let j = 0; j < 4; j++) {
      const p = spine(j / 4)
      const q = spine((j + 1) / 4)
      for (const side of [-1, 1]) {
        const pe = p.clone().addScaledVector(across, side * width(j / 4)).add(v(0, -width(j / 4) * 0.5, 0))
        const qe = q.clone().addScaledVector(across, side * width((j + 1) / 4)).add(v(0, -width((j + 1) / 4) * 0.5, 0))
        if (side < 0) s.quad(p, q, qe, pe, TINT, shade)
        else s.quad(p, pe, qe, q, TINT, shade)
      }
    }
  }
  const dates = solid('#a8541f')
  for (let k = 0; k < 3; k++) s.blob(v(top.x + Math.cos(k * 2.1) * 0.12, top.y - 0.12, Math.sin(k * 2.1) * 0.12), v(0.07, 0.1, 0.07), 0, 0.1, rng, dates)
  return s.build()
}

function cactus(): BufferGeometry {
  const rng = createRng('cactus')
  const s = new Shape()
  const shade = canopy(0, 1.3, 0.55, 1.1)
  s.tube(v(0, -0.1, 0), v(0, 0.95, 0), 0.13, 0.12, 7, TINT, shade, false)
  s.blob(v(0, 0.95, 0), v(0.12, 0.13, 0.12), 1, 0.03, rng, TINT, shade)
  for (const [side, low, high] of [[1, 0.42, 0.85], [-1, 0.58, 0.98]] as const) {
    s.tube(v(0.08 * side, low, 0), v(0.3 * side, low + 0.04, 0), 0.07, 0.07, 6, TINT, shade)
    s.tube(v(0.3 * side, low, 0), v(0.3 * side, high, 0), 0.075, 0.07, 6, TINT, shade, false)
    s.blob(v(0.3 * side, high, 0), v(0.07, 0.08, 0.07), 1, 0.03, rng, TINT, shade)
  }
  return s.build()
}

function deadTree(): BufferGeometry {
  const s = new Shape()
  const wood = solid('#8b7a66')
  s.tube(v(0, -0.1, 0), v(0.06, 0.75, 0.02), 0.09, 0.055, 5, wood)
  s.tube(v(0.05, 0.6, 0.02), v(0.42, 1.2, 0.14), 0.045, 0.012, 4, wood)
  s.tube(v(0.05, 0.72, 0.02), v(-0.3, 1.3, -0.1), 0.045, 0.012, 4, wood)
  s.tube(v(0.02, 0.42, 0), v(-0.32, 0.78, 0.22), 0.035, 0.01, 4, wood)
  s.tube(v(-0.14, 1.02, -0.05), v(-0.02, 1.42, -0.2), 0.025, 0.008, 4, wood)
  return s.build()
}

function bush(berries: string | null): BufferGeometry {
  const rng = createRng(`mata-${berries}`)
  const s = new Shape()
  const shade = canopy(0, 0.62, 0.45, 1.1)
  const lobes = [[0, 0.3, 0, 0.36], [0.24, 0.22, 0.12, 0.27], [-0.2, 0.22, 0.2, 0.28], [0.02, 0.2, -0.26, 0.27]] as const
  for (const [x, y, z, r] of lobes) s.blob(v(x, y, z), v(r, r * 0.92, r), 1, 0.12, rng, TINT, shade)
  if (berries) {
    const paint = solid(berries)
    for (let k = 0; k < 16; k++) {
      const [x, y, z, r] = lobes[k % 4]!
      const a = rng.range(0, Math.PI * 2)
      const up = rng.range(0.25, 0.95)
      const flat = Math.sqrt(1 - up * up)
      s.blob(v(x + Math.cos(a) * flat * r * 1.02, y + up * r * 0.96, z + Math.sin(a) * flat * r * 1.02), v(0.062, 0.062, 0.062), 0, 0, rng, paint, (p) => (p.y > y + up * r ? 1.35 : 0.85))
    }
  }
  return s.build()
}

/** Pepitas y vetas de oro que asoman de la roca. */
function gold(): BufferGeometry {
  const rng = createRng('oro')
  const s = new Shape()
  const paint = solid('#f2b01e')
  for (let k = 0; k < 9; k++) {
    const a = k * 2.4
    const r = k === 0 ? 0 : 0.17 + 0.2 * Math.sqrt(k / 9)
    const size = rng.range(0.1, 0.17) * (k === 0 ? 1.5 : 1)
    s.blob(v(Math.cos(a) * r, 0.52 - r * 0.72, Math.sin(a) * r), v(size, size * rng.range(0.9, 1.4), size), 0, 0.22, rng, paint)
  }
  return s.build()
}

/** Bloques de cantera a medio extraer. */
function quarry(): BufferGeometry {
  const s = new Shape()
  const pale = solid('#a8a7a0')
  const grey = solid('#8c8d8a')
  s.box(v(-0.16, 0.2, 0.08), v(0.52, 0.48, 0.5), pale, 0.25, 0.93)
  s.box(v(0.27, 0.13, 0.16), v(0.38, 0.32, 0.4), grey, -0.35, 0.92)
  s.box(v(0.16, 0.17, -0.25), v(0.44, 0.4, 0.36), pale, 0.6, 0.92)
  s.box(v(-0.26, 0.1, -0.3), v(0.3, 0.26, 0.3), grey, -0.1, 0.9)
  s.box(v(-0.06, 0.5, 0.0), v(0.36, 0.24, 0.32), grey, 0.95, 0.9)
  return s.build()
}

function tuft(): BufferGeometry {
  const rng = createRng('brizna')
  const s = new Shape()
  for (let k = 0; k < 9; k++) {
    const a = k * 2.4 + rng.range(-0.3, 0.3)
    const r = 0.05 + 0.1 * Math.sqrt(k / 9)
    const base = v(Math.cos(a) * r, -0.02, Math.sin(a) * r)
    const tip = v(Math.cos(a) * (r + rng.range(0.08, 0.17)), rng.range(0.2, 0.36), Math.sin(a) * (r + rng.range(0.08, 0.17)))
    const side = v(-Math.sin(a) * 0.032, 0, Math.cos(a) * 0.032)
    const shade: Shade = (p) => (p.y > 0.1 ? 1.25 : 0.62)
    const l = base.clone().sub(side)
    const q = base.clone().add(side)
    s.tri(l, q, tip, TINT, shade, true)
    s.tri(q, l, tip, TINT, shade, true)
  }
  return s.build()
}

function flowers(hex: string): BufferGeometry {
  const rng = createRng(`flor-${hex}`)
  const s = new Shape()
  const petal = solid(hex)
  const heart = solid('#e9b63a')
  for (let k = 0; k < 5; k++) {
    const a = k * 2.4
    const r = 0.21 * Math.sqrt((k + 0.4) / 5)
    const o = v(Math.cos(a) * r, rng.range(0.13, 0.24), Math.sin(a) * r)
    const foot = v(o.x * 0.8, -0.02, o.z * 0.8)
    s.tri(foot.clone().add(v(-0.012, 0, 0)), foot.clone().add(v(0.012, 0, 0)), o, TINT, () => 0.8, true)
    s.tri(foot.clone().add(v(0.012, 0, 0)), foot.clone().add(v(-0.012, 0, 0)), o, TINT, () => 0.8, true)
    for (let j = 0; j < 5; j++) {
      const p = (j / 5) * Math.PI * 2 + k
      const q = p + 0.9
      s.tri(o, v(o.x + Math.cos(q) * 0.062, o.y + 0.012, o.z + Math.sin(q) * 0.062), v(o.x + Math.cos(p) * 0.062, o.y + 0.012, o.z + Math.sin(p) * 0.062), petal, even, true)
    }
    s.blob(v(o.x, o.y + 0.012, o.z), v(0.02, 0.014, 0.02), 0, 0, rng, heart)
  }
  return s.build()
}

/** Bloque de muro de una casilla, de altura 1; el remate queda mellado. */
function wall(seed: string): BufferGeometry {
  const rng = createRng(seed)
  const s = new Shape()
  const paint = solid('#ffffff')
  const n = 3
  const top = (i: number, k: number) => {
    const inset = 0.03
    const x = -0.5 + inset + ((1 - inset * 2) * i) / n
    const z = -0.5 + inset + ((1 - inset * 2) * k) / n
    return v(x, 1, z)
  }
  const drop: number[][] = Array.from({ length: n }, () => Array.from({ length: n }, () => (rng.next() < 0.45 ? rng.range(0.1, 0.34) : rng.range(0, 0.05))))
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < n; k++) {
      const h = 1 - drop[i]![k]!
      const [a, b, c, d] = [top(i, k), top(i, k + 1), top(i + 1, k + 1), top(i + 1, k)].map((p) => v(p.x, h, p.z)) as [Vector3, Vector3, Vector3, Vector3]
      s.quad(a, b, c, d, paint)
      const down = (p: Vector3, q: Vector3) => {
        const spread = (r: Vector3) => v(r.x * 1.06, -0.4, r.z * 1.06)
        s.quad(p, q, spread(q), spread(p), paint)
      }
      // Paredes de cada pieza: las interiores solo se ven donde la vecina es más baja.
      down(b, a)
      down(c, b)
      down(d, c)
      down(a, d)
    }
  }
  return s.build()
}

function column(broken: boolean): BufferGeometry {
  const rng = createRng(broken ? 'columna-rota' : 'columna')
  const s = new Shape()
  const paint = solid('#ffffff')
  s.box(v(0, 0.06, 0), v(0.84, 0.36, 0.84), paint)
  s.tube(v(0, 0.24, 0), v(0, 0.36, 0), 0.36, 0.31, 12, paint)
  const h = broken ? 1.15 : 2.35
  s.tube(v(0, 0.36, 0), v(broken ? 0.02 : 0, h, 0), 0.27, broken ? 0.255 : 0.235, 12, paint)
  if (broken) s.blob(v(0.04, h, 0), v(0.24, 0.14, 0.24), 1, 0.25, rng, paint)
  else {
    s.tube(v(0, h, 0), v(0, h + 0.14, 0), 0.24, 0.36, 12, paint)
    s.box(v(0, h + 0.22, 0), v(0.8, 0.17, 0.8), paint)
  }
  return s.build()
}

function campfire(): BufferGeometry {
  const rng = createRng('hoguera')
  const s = new Shape()
  const stone = solid('#77736d')
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * Math.PI * 2
    s.blob(v(Math.cos(a) * 0.46, 0.05, Math.sin(a) * 0.46), v(0.13, 0.11, 0.13), 0, 0.2, rng, stone)
  }
  for (let k = 0; k < 5; k++) {
    const a = k * 1.26 + 0.3
    s.tube(v(Math.cos(a) * 0.34, 0.03, Math.sin(a) * 0.34), v(Math.cos(a) * 0.04, 0.4, Math.sin(a) * 0.04), 0.05, 0.035, 5, solid('#4a3222'))
  }
  return s.build()
}

/** La llama va aparte porque brilla con luz propia. */
function flame(): BufferGeometry {
  const s = new Shape()
  const white: Paint = { color: new Color(1, 1, 1), mask: 0 }
  for (const [x, z, h, r] of [[0, 0, 0.78, 0.17], [0.12, 0.05, 0.5, 0.1], [-0.1, 0.08, 0.56, 0.11], [0.0, -0.13, 0.46, 0.1]] as const) {
    s.tube(v(x, 0.16, z), v(x, 0.16 + h * 0.3, z), r * 0.6, r, 5, white, even, false)
    s.tube(v(x, 0.16 + h * 0.3, z), v(x * 0.6, 0.16 + h, z * 0.6), r, 0, 5, white, even, false)
  }
  return s.build()
}

/** Estandarte de base: la tela lleva el color del jugador. */
function banner(): BufferGeometry {
  const s = new Shape()
  const wood = solid('#5a3d28')
  const brass = solid('#c99a3c')
  s.tube(v(0, -0.2, 0), v(0, 3.5, 0), 0.065, 0.05, 6, wood)
  s.tube(v(-0.62, 3.22, 0), v(0.62, 3.22, 0), 0.042, 0.042, 6, wood)
  s.tube(v(0, 3.48, 0), v(0, 3.6, 0), 0.075, 0.1, 6, brass)
  s.tube(v(0, 3.6, 0), v(0, 3.86, 0), 0.1, 0, 6, brass, even, false)
  const rows = 6
  const at = (i: number, j: number, z: number) => {
    const t = j / rows
    const x = (i / 4 - 0.5) * 1.06
    const tail = j === rows ? (Math.abs(i - 2) / 2) * 0.32 - 0.1 : 0
    return v(x, 3.17 - 1.75 * t - tail, z + 0.07 + Math.sin(t * 4.2 + i * 0.8) * 0.045)
  }
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < 4; i++) {
      const trim = i === 0 || i === 3 ? 0.82 : 1.08
      s.quad(at(i, j + 1, 0), at(i + 1, j + 1, 0), at(i + 1, j, 0), at(i, j, 0), TINT, () => trim)
      s.quad(at(i, j, -0.02), at(i + 1, j, -0.02), at(i + 1, j + 1, -0.02), at(i, j + 1, -0.02), TINT, () => trim * 0.85)
    }
  }
  // Emblema: una llama de latón cosida en el centro.
  const e = (x: number, y: number) => v(x, 2.42 + y, 0.15)
  s.tri(e(-0.2, -0.22), e(0.2, -0.22), e(0, 0.42), brass, () => 1.2)
  s.tri(e(-0.2, -0.22), e(0, -0.42), e(0.2, -0.22), brass, () => 1.0)
  return s.build()
}

/** Todos los modelos propios, por nombre. */
export function createModels(): Map<string, BufferGeometry> {
  return new Map([
    ['roble_a', oak('roble-a')],
    ['roble_b', oak('roble-b')],
    ['chopo', poplar()],
    ['palmera_a', palm('palmera-a')],
    ['palmera_b', palm('palmera-b')],
    ['cactus', cactus()],
    ['arbol_seco', deadTree()],
    ['mata', bush(null)],
    ['mata_bayas', bush('#c4183c')],
    ['mata_higos', bush('#8a3fae')],
    ['oro', gold()],
    ['cantera', quarry()],
    ['brizna', tuft()],
    ['flor_blanca', flowers('#f4f1ea')],
    ['flor_malva', flowers('#a884d8')],
    ['flor_roja', flowers('#dd4a3a')],
    ['muro_a', wall('muro-a')],
    ['muro_b', wall('muro-b')],
    ['columna', column(false)],
    ['columna_rota', column(true)],
    ['hoguera', campfire()],
    ['llama', flame()],
    ['estandarte', banner()],
  ])
}

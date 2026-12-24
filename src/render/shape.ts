import { BufferAttribute, BufferGeometry, Color, IcosahedronGeometry, Vector3 } from 'three/webgpu'
import type { Rng } from '../sim/random.ts'

/**
 * Piezas sencillas de caras planas con las que se montan los modelos propios.
 *
 * Los colores se guardan a la mitad para que quepan valores de hasta 2. La máscara
 * (alfa) dice quién pone el color: con 0 es el del modelo; con otro valor, el color
 * guardado es solo claridad y el tinte lo elige el juego.
 */
export interface Paint {
  color: Color
  mask: number
}
export type Shade = (p: Vector3) => number

export const solid = (hex: string): Paint => ({ color: new Color(hex), mask: 0 })
export const tinted = (mask: number, shade = 1): Paint => ({ color: new Color(shade, shade, shade), mask })
export const even: Shade = () => 1

/** Vuelta de un cuerpo alargado: su centro y los dos semiejes. */
export interface Ring {
  center: Vector3
  u: Vector3
  v: Vector3
}

export class Shape {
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

  /** Cuerpo alargado que pasa por varios anillos: torsos, cuellos, patas. */
  loft(rings: readonly Ring[], sides: number, paint: Paint | ((ring: number, side: number) => Paint), shade: Shade = even, caps = true) {
    const first = rings[0]!
    const last = rings.at(-1)!
    const along = new Vector3().subVectors(last.center, first.center)
    const flip = new Vector3().crossVectors(first.u, first.v).dot(along) < 0
    const at = ({ center, u, v }: Ring, k: number) => {
      const a = (((flip ? -k : k) + 0.5) / sides) * Math.PI * 2
      return center.clone().addScaledVector(u, Math.cos(a)).addScaledVector(v, Math.sin(a))
    }
    for (let r = 0; r + 1 < rings.length; r++) {
      for (let k = 0; k < sides; k++) {
        const color = typeof paint === 'function' ? paint(r, k) : paint
        this.quad(at(rings[r]!, k), at(rings[r]!, k + 1), at(rings[r + 1]!, k + 1), at(rings[r + 1]!, k), color, shade)
      }
    }
    if (!caps) return
    for (let k = 0; k < sides; k++) {
      this.tri(at(first, k + 1), at(first, k), first.center, typeof paint === 'function' ? paint(0, k) : paint, shade)
      this.tri(at(last, k), at(last, k + 1), last.center, typeof paint === 'function' ? paint(rings.length - 2, k) : paint, shade)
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

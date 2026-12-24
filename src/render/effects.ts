import { BufferAttribute, Color, Group, MeshStandardNodeMaterial, Vector3 } from 'three/webgpu'
import { attribute, cos, Fn, positionGeometry, sin, vec3, vec4 } from 'three/tsl'
import { createRng } from '../sim/random.ts'
import { Copies } from './copies.ts'
import { GLOW_LAYER } from './layers.ts'
import { Shape, solid } from './shape.ts'

/** Bolas y trozos que caben a la vez. Si no caben más, se olvidan los más viejos. */
const MOST = 2400

const tone = (hex: string): [number, number, number] => {
  const { r, g, b } = new Color(hex)
  return [r, g, b]
}
const DUST = tone('#b39c78')
const PALE = tone('#cdbfa4')
const SMOKE = [tone('#8a837b'), tone('#6b655f'), tone('#57514c')]
const STONE = tone('#8d897f')
const TIMBER = tone('#7a4a35')
/** Más claro que el blanco: brilla sin dar luz. */
const SPARK: [number, number, number] = [5, 3.4, 1.3]

/** Cómo nace una bola o un trozo. */
interface Bit {
  x: number
  y: number
  z: number
  /** Casillas por segundo. */
  vx?: number
  vy?: number
  vz?: number
  size: number
  life: number
  color: readonly [number, number, number]
  /** Trozo con esquinas en vez de bola. */
  chip?: boolean
  /** Lo que tira de él hacia abajo, y lo que lo frena el aire. */
  weight?: number
  drag?: number
  /** Altura del suelo: ahí rebota. */
  floor?: number
}

const FIELDS = 16

/**
 * Polvo, humo, chispas y cascotes. Son bolas y trozos de pocas caras, macizos, que nacen,
 * se mueven y se encogen: van con el estilo del juego y no hay que ordenarlos.
 */
export class Effects {
  readonly group = new Group()
  private readonly puffs: Copies
  private readonly chips: Copies
  /** Los trozos que brillan. */
  private readonly embers: Copies
  private readonly material: MeshStandardNodeMaterial
  /** Datos de cada uno, seguidos: posición, velocidad, tamaño, edad, vida, color, forma, peso, freno y suelo. */
  private readonly data = new Float32Array(MOST * FIELDS)
  private used = 0
  private next = 0
  private readonly rng = createRng('efectos')

  constructor() {
    this.group.name = 'Efectos'
    this.group.matrixAutoUpdate = false
    this.material = createBitMaterial()
    // Sin orientaciones guardadas, las caras salen planas giren como giren.
    const source = (shape: Shape) => ({ index: null, attributes: { position: shape.build().getAttribute('position') as BufferAttribute } })
    const white = solid('#ffffff')
    const ball = new Shape()
    ball.blob(new Vector3(), new Vector3(1, 0.9, 1), 1, 0.13, createRng('bola'), white)
    const chunk = new Shape()
    chunk.box(new Vector3(), new Vector3(1.5, 0.8, 1), white, 0, 0.75)
    this.puffs = new Copies('nubes', source(ball), this.material, ['place', 'look'], MOST)
    this.chips = new Copies('trozos', source(chunk), this.material, ['place', 'look'], MOST)
    this.embers = new Copies('chispas', source(chunk), this.material, ['place', 'look'], MOST)
    this.embers.mesh.layers.enable(GLOW_LAYER)
    this.group.add(this.puffs.mesh, this.chips.mesh, this.embers.mesh)
  }

  private add({ x, y, z, vx = 0, vy = 0, vz = 0, size, life, color, chip = false, weight = 0, drag = 0, floor = -99 }: Bit): void {
    this.data.set([x, y, z, vx, vy, vz, size, 0, life, ...color, chip ? 1 : 0, weight, drag, floor], this.next * FIELDS)
    this.next = (this.next + 1) % MOST
    this.used = Math.min(MOST, this.used + 1)
  }

  private spread(by: number): number {
    return this.rng.range(-by, by)
  }

  /** Anillo de polvo que se abre a ras de suelo. */
  dust(x: number, y: number, z: number, radius: number, count: number): void {
    for (let k = 0; k < count; k++) {
      const a = (k / count) * Math.PI * 2 + this.spread(0.3)
      const out = this.rng.range(0.5, 1.1)
      this.add({ x: x + Math.cos(a) * radius * 0.5, y: y + 0.1, z: z + Math.sin(a) * radius * 0.5, vx: Math.cos(a) * out * radius * 1.6, vy: this.rng.range(0.3, 0.9), vz: Math.sin(a) * out * radius * 1.6, size: this.rng.range(0.16, 0.3) * Math.sqrt(radius), life: this.rng.range(0.7, 1.4), color: k % 3 ? DUST : PALE, drag: 2.6 })
    }
  }

  /** Cascotes que saltan y rebotan. */
  debris(x: number, y: number, z: number, radius: number, count: number): void {
    for (let k = 0; k < count; k++) {
      const a = this.rng.range(0, Math.PI * 2)
      const out = this.rng.range(0.6, 2.4)
      this.add({ x: x + Math.cos(a) * radius * this.rng.next(), y: y + this.rng.range(0.1, 0.5), z: z + Math.sin(a) * radius * this.rng.next(), vx: Math.cos(a) * out, vy: this.rng.range(1.8, 4.4), vz: Math.sin(a) * out, size: this.rng.range(0.05, 0.13), life: this.rng.range(0.9, 1.7), color: k % 3 === 0 ? TIMBER : STONE, chip: true, weight: 9, floor: y })
    }
  }

  /** Una bocanada de humo que sube. */
  smoke(x: number, y: number, z: number, size: number): void {
    this.add({ x: x + this.spread(0.1), y, z: z + this.spread(0.1), vx: 0.32 + this.spread(0.12), vy: this.rng.range(0.7, 1.05), vz: -0.1 + this.spread(0.1), size: size * this.rng.range(0.75, 1.2), life: this.rng.range(1.3, 2.1), color: SMOKE[Math.floor(this.rng.range(0, SMOKE.length))]!, drag: 0.25 })
  }

  /** Chispas de un golpe. */
  sparks(x: number, y: number, z: number, count: number): void {
    for (let k = 0; k < count; k++) this.add({ x, y, z, vx: this.spread(2.2), vy: this.rng.range(0.4, 2.4), vz: this.spread(2.2), size: this.rng.range(0.025, 0.05), life: this.rng.range(0.14, 0.3), color: SPARK, chip: true, weight: 7 })
  }

  /** Mota de polvo pequeña, donde se clava una flecha o pisa algo pesado. */
  puff(x: number, y: number, z: number, size = 0.11): void {
    this.add({ x, y, z, vx: this.spread(0.4), vy: 0.5, vz: this.spread(0.4), size, life: 0.45, color: PALE, drag: 2 })
  }

  /** Si hay alguna chispa en el aire. */
  get burning(): boolean {
    return this.embers.count > 0
  }

  update(dt: number): void {
    const { data, puffs, chips, embers } = this
    const kinds = [puffs, chips, embers]
    for (const copies of kinds) copies.begin()
    for (let k = 0; k < this.used; k++) {
      const o = k * FIELDS
      const life = data[o + 8]!
      const age = (data[o + 7]! += dt)
      if (age >= life) continue
      const floor = data[o + 15]!
      data[o + 4]! -= data[o + 13]! * dt
      const slow = Math.exp(-data[o + 14]! * dt)
      for (let axis = 0; axis < 3; axis++) {
        data[o + 3 + axis]! *= slow
        data[o + axis]! += data[o + 3 + axis]! * dt
      }
      if (data[o + 1]! < floor) {
        data[o + 1] = floor
        data[o + 4] = Math.abs(data[o + 4]!) * 0.35
        data[o + 3]! *= 0.55
        data[o + 5]! *= 0.55
      }
      const t = age / life
      const chip = data[o + 12]! > 0
      // Las nubes crecen deprisa y se deshacen; los trozos solo se encogen al final.
      const size = data[o + 6]! * (chip ? Math.min(1, (1 - t) * 4) : Math.min(1, t * 6 + 0.25) * (1 + t * 0.7) * Math.min(1, (1 - t) * 2.2))
      const copies = !chip ? puffs : data[o + 9]! > 1 ? embers : chips
      copies.add(data[o]!, data[o + 1]!, data[o + 2]!, size, data[o + 9]!, data[o + 10]!, data[o + 11]!, k * 2.4 + age * (chip ? 9 : 0.8))
    }
    for (const copies of kinds) copies.end()
  }

  clear(): void {
    this.used = this.next = 0
  }

  dispose(): void {
    this.puffs.dispose()
    this.chips.dispose()
    this.embers.dispose()
    this.material.dispose()
    this.group.clear()
  }
}

/** `place`: x, altura, z y tamaño. `look`: color y giro. */
function createBitMaterial(): MeshStandardNodeMaterial {
  const material = new MeshStandardNodeMaterial({ roughness: 1 })
  material.name = 'Polvo y cascotes'
  const place = () => attribute<'vec4'>('place', 'vec4')
  const look = () => attribute<'vec4'>('look', 'vec4')
  material.positionNode = Fn(() => {
    const p = positionGeometry.mul(place().w)
    const a = look().w
    const c = cos(a)
    const s = sin(a)
    const turned = vec3(p.x.mul(c).add(p.z.mul(s)), p.y, p.z.mul(c).sub(p.x.mul(s)))
    // Un segundo giro, para que los trozos den tumbos.
    return vec3(turned.x, turned.y.mul(c).sub(turned.z.mul(s)), turned.y.mul(s).add(turned.z.mul(c))).add(place().xyz)
  })()
  material.colorNode = vec4(look().xyz, 1)
  return material
}

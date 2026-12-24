import { DynamicDrawUsage, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute, Mesh, MeshBasicNodeMaterial, PlaneGeometry, type DataTexture, type Node } from 'three/webgpu'
import { atan, attribute, cameraPosition, float, Fn, fract, fwidth, length, max, mix, positionGeometry, select, smoothstep, step, texture, vec3, vec4 } from 'three/tsl'
import { BORDER, SUBDIV } from '../landscape.ts'

const MOST = 5000
/** El dibujo se sale un poco del radio, para que quepa el borde. */
const MARGIN = 1.35
/** Lo que se separa el marco de las paredes del edificio. */
const FRAME = 0.14
/** Lo que se levanta del suelo para que no lo tape la hierba baja. */
const LIFT = 0.05
/** Lo que se acercan a la cámara las señales de un árbol o una mina, para que no las tape la copa. En pantalla caen en el mismo sitio. */
const AHEAD = 3

export type Tone = readonly [r: number, g: number, b: number, alpha: number]

/** Clases de señal, por el número que va en la parte entera de su cuarto dato. */
const RING = 0
const GOAL = 1
const DOT = 2
const ACROSS = 3
const DOWN = 4
const TILE = 5

/** Señales pintadas en el suelo: aros de selección, marcos de edificios y destinos de las órdenes. */
export class Marks {
  readonly mesh: Mesh<InstancedBufferGeometry>
  /** Ocho números por señal: sitio, radio y clase, y después el color. */
  private readonly data = new Float32Array(MOST * 8)
  private readonly buffer = new InstancedInterleavedBuffer(this.data, 8)
  private count = 0

  /** `heights` guarda en su primer canal la altura del suelo dibujado. */
  constructor(heights: DataTexture, side: number) {
    const plane = new PlaneGeometry(2, 2, 4, 4).rotateX(-Math.PI / 2)
    const geometry = new InstancedBufferGeometry()
    geometry.setIndex(plane.index)
    geometry.setAttribute('position', plane.getAttribute('position'))
    this.buffer.setUsage(DynamicDrawUsage)
    geometry.setAttribute('spot', new InterleavedBufferAttribute(this.buffer, 4, 0))
    geometry.setAttribute('tone', new InterleavedBufferAttribute(this.buffer, 4, 4))
    geometry.instanceCount = 0

    // Las señales son de quien juega: la niebla no las tapa.
    const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false })
    material.name = 'Señales'
    const spot = attribute<'vec4'>('spot', 'vec4')
    const tone = attribute<'vec4'>('tone', 'vec4')
    material.positionNode = Fn(() => {
      const at = spot.xy.add(positionGeometry.xz.mul(spot.z.mul(MARGIN))).toVar()
      const uv = at.add(BORDER).mul(SUBDIV).add(0.5).mul(1 / side)
      const ground = vec3(at.x, max(texture(heights, uv, 0).x, 0).add(LIFT), at.y).toVar()
      // Los destinos y los aros con edad: del 0,25 al 2.
      const ahead = step(0.25, spot.w).mul(step(spot.w, 2))
      return ground.add(cameraPosition.sub(ground).normalize().mul(ahead.mul(AHEAD)))
    })()
    const p = positionGeometry.xz.mul(MARGIN)
    /** Raya circular sin dientes de sierra. `wide` es su grosor en casillas; de lejos nunca baja de `pixels`. */
    const line = (distance: Node<'float'>, radius: Node<'float'>, wide: number, pixels: number) => {
      const pixel = fwidth(distance)
      const half = max(float(wide / 2).div(spot.z), pixel.mul(pixels / 2))
      const soft = pixel.mul(0.75)
      return smoothstep(half.add(soft), half.sub(soft), distance.sub(radius).abs())
    }
    material.colorNode = Fn(() => {
      const d = float(length(p)).toVar()
      const age = spot.w.fract()
      const kind = spot.w.floor()
      // Aro fijo con reborde oscuro: se distingue sobre hierba, nieve o arena.
      const ring = line(d, float(1), 0.034, 1.6).toVar()
      const edge = line(d, float(1), 0.085, 3.4)
      // Destino: cuatro trazos que se cierran hacia el centro.
      const turn = fract(atan(p.y, p.x).div(Math.PI / 2).add(0.5)).sub(0.5).abs()
      const reach = mix(float(1.15), float(0.45), smoothstep(0, 0.55, age))
      const dash = line(d, reach, 0.075, 2).mul(smoothstep(0.36, 0.33, turn))
      const dot = smoothstep(0.2, 0.14, d)
      // Sitio de cada unidad: un punto que aparece y se apaga.
      const post = smoothstep(1, 0.75, d).mul(smoothstep(0, 0.12, age))
      const fade = smoothstep(1, 0.55, age)
      // Marco de un edificio: un tramo por casilla, a lo ancho o a lo largo.
      const across = kind.equal(ACROSS)
      const along = select(across, p.x, p.y).abs()
      const off = select(across, p.y, p.x).abs().toVar()
      const inside = smoothstep(1.02, 1, along)
      const bar = line(off, float(0), 0.06, 2.2).mul(inside)
      const rim = line(off, float(0), 0.13, 4).mul(inside)
      // Casilla donde se quiere construir: cuadro lleno con el borde más marcado.
      const reach2 = max(p.x.abs(), p.y.abs())
      const tile = smoothstep(0.96, 0.92, reach2).mul(mix(float(0.55), float(1), smoothstep(0.8, 0.9, reach2)))

      const framed = kind.greaterThan(2.5).and(kind.lessThan(4.5))
      const chosen = kind.lessThan(0.5)
      const shape = select(chosen, max(ring, edge.mul(0.5)), select(framed, max(bar, rim.mul(0.5)), tile))
      const alpha = select(kind.greaterThan(0.5).and(kind.lessThan(2.5)), select(kind.lessThan(1.5), max(dash, dot), post).mul(fade), shape)
      const lit = select(chosen, ring, select(framed, bar, float(1)))
      const color = mix(vec3(0.03, 0.02, 0.015), tone.xyz, select(chosen.or(framed), lit, float(1)))
      return vec4(color, alpha.mul(tone.w))
    })()
    this.mesh = new Mesh(geometry, material)
    this.mesh.name = 'Señales'
    this.mesh.frustumCulled = this.mesh.matrixAutoUpdate = false
  }

  begin(): void {
    this.count = 0
  }

  /** Aro bajo una unidad. Con `ahead` se ve por delante de lo que haya encima. */
  ring(x: number, z: number, radius: number, tone: Tone, ahead = false): void {
    this.add(x, z, radius, RING, ahead ? 0.5 : 0, tone)
  }

  /** Destino de una orden; `age` va de 0 a 1 mientras se apaga. */
  goal(x: number, z: number, radius: number, age: number, tone: Tone): void {
    this.add(x, z, radius, GOAL, age, tone)
  }

  /** Sitio que le toca a una unidad. */
  dot(x: number, z: number, radius: number, age: number, tone: Tone): void {
    this.add(x, z, radius, DOT, age, tone)
  }

  /** Marco alrededor de un edificio cuadrado con la esquina noroeste en ese punto. */
  frame(x: number, z: number, side: number, tone: Tone): void {
    const [x0, z0, long] = [x - FRAME, z - FRAME, side + FRAME * 2]
    const step = long / side
    for (let k = 0; k < side; k++) {
      const at = step * (k + 0.5)
      for (const edge of [0, long]) {
        this.add(x0 + at, z0 + edge, step / 2, ACROSS, 0, tone)
        this.add(x0 + edge, z0 + at, step / 2, DOWN, 0, tone)
      }
    }
  }

  /** Casilla marcada; se da su esquina noroeste. */
  tile(x: number, z: number, tone: Tone): void {
    this.add(x + 0.5, z + 0.5, 0.5, TILE, 0, tone)
  }

  /** La clase de señal va en la parte entera del cuarto dato y su edad en los decimales. */
  private add(x: number, z: number, radius: number, kind: number, age: number, tone: Tone): void {
    if (this.count === MOST) return
    const { data } = this
    const o = this.count++ * 8
    data[o] = x
    data[o + 1] = z
    data[o + 2] = radius
    // Nunca un entero justo: al repartirlo por el triángulo la gráfica podría redondearlo a la clase de al lado.
    data[o + 3] = kind + Math.max(0.002, Math.min(0.998, age))
    data[o + 4] = tone[0]
    data[o + 5] = tone[1]
    data[o + 6] = tone[2]
    data[o + 7] = tone[3]
  }

  end(): void {
    this.mesh.geometry.instanceCount = this.count
    this.mesh.visible = this.count > 0
    if (this.count === 0) return
    this.buffer.clearUpdateRanges()
    this.buffer.addUpdateRange(0, this.count * 8)
    this.buffer.needsUpdate = true
  }

  dispose(): void {
    this.mesh.geometry.dispose()
    ;(this.mesh.material as unknown as MeshBasicNodeMaterial).dispose()
  }
}

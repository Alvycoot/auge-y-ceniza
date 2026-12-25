import { DynamicDrawUsage, GreaterDepth, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute, Mesh, MeshBasicNodeMaterial, PlaneGeometry, type DataTexture, type Node } from 'three/webgpu'
import { atan, attribute, cameraPosition, clamp, float, floor, Fn, fract, fwidth, length, max, mix, positionGeometry, select, smoothstep, step, texture, vec2, vec3, vec4 } from 'three/tsl'
import { BORDER, SUBDIV } from '../landscape.ts'
import { DIGIT, digitsTexture } from './digits.ts'

const MOST = 5000
/** El dibujo se sale un poco del radio, para que quepa el borde. */
const MARGIN = 1.35
/** Lo que se separa el marco de las paredes del edificio. */
const FRAME = 0.14
/** Lo que se levanta del suelo para que no lo tape la hierba baja. */
const LIFT = 0.05
/** Lo que se acercan a la cámara las señales de un árbol o una mina, para que no las tape la copa. En pantalla caen en el mismo sitio. */
const AHEAD = 3
/** Cuánto se ven las señales a través de lo que las tapa. Las casillas, más que al descubierto: su color tiene que distinguirse sobre cualquier tejado. */
const THROUGH = 0.5
const TILE_THROUGH = 2.2

export type Tone = readonly [r: number, g: number, b: number, alpha: number]

/** Clases de señal, por el número que va en la parte entera de su cuarto dato. */
const RING = 0
const GOAL = 1
const DOT = 2
const ACROSS = 3
const DOWN = 4
const TILE = 5
const NUMBER = 6
const BEAD = 7
/** Los números van en los decimales, en centésimas. No caben más cifras que dos: del 100 en adelante se ven las últimas. */
const HUNDRED = 100

/** Cuánto hay de cifra en un punto del disco, que tiene radio 1: una en medio o, desde el 10, dos juntas. */
const digits = Fn(([p, value]: [Node<'vec2'>, Node<'float'>]) => {
  const two = step(9.5, value).toVar()
  const tall = mix(float(1.5), float(1.24), two).toVar()
  const along = p.x.div(tall.mul(DIGIT.ratio)).add(mix(float(0.5), float(1), two)).toVar()
  const second = step(1, along).mul(two).toVar()
  const tens = floor(value.mul(0.1).add(0.001)).toVar()
  const digit = mix(value.sub(tens.mul(10)), tens, two.mul(second.oneMinus()))
  const uv = vec2(digit.add(clamp(along.sub(second), 0, 1)).mul(0.1), clamp(p.y.div(tall).add(0.5), 0, 1))
  const soft = fwidth(p.y).div(tall).mul(DIGIT.slope * 0.7)
  return smoothstep(float(0.5).sub(soft), float(0.5).add(soft), texture(digitsTexture(), uv, 0).x)
})

/** Señales pintadas en el suelo: aros de selección, marcos de edificios, destinos de las órdenes y paradas de una ruta. */
export class Marks {
  readonly mesh: Mesh<InstancedBufferGeometry>
  /** Ocho números por señal: sitio, radio y clase, y después el color. */
  private readonly data = new Float32Array(MOST * 8)
  private readonly buffer = new InstancedInterleavedBuffer(this.data, 8)
  private count = 0

  /**
   * `heights` guarda en su primer canal la altura del suelo dibujado. Con `behind` se ve justo lo contrario
   * de lo normal: solo lo que queda tapado, para adivinar lo que hay detrás de un edificio.
   */
  constructor(heights: DataTexture, side: number, behind = false) {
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
    material.name = behind ? 'Señales tapadas' : 'Señales'
    if (behind) material.depthFunc = GreaterDepth
    const spot = attribute<'vec4'>('spot', 'vec4')
    const tone = attribute<'vec4'>('tone', 'vec4')
    material.positionNode = Fn(() => {
      const at = spot.xy.add(positionGeometry.xz.mul(spot.z.mul(MARGIN))).toVar()
      const uv = at.add(BORDER).mul(SUBDIV).add(0.5).mul(1 / side)
      const ground = vec3(at.x, max(texture(heights, uv, 0).x, 0).add(LIFT), at.y).toVar()
      // Los destinos y los aros con edad, que van del 0,25 al 2, y los números.
      const ahead = max(step(0.25, spot.w).mul(step(spot.w, 2)), step(NUMBER, spot.w).mul(step(spot.w, BEAD)))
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

      // Parada de una ruta: un disco oscuro con su borde y su número.
      const figure = digits(p, floor(age.mul(HUNDRED).add(0.5))).mul(smoothstep(1, 0.92, d)).toVar()
      const hoop = line(d, float(0.92), 0.05, 1.8).toVar()
      const badge = max(smoothstep(1, 0.9, d).mul(0.78), hoop)
      // Y las cuentas que llevan de una a otra, también con reborde.
      const bead = smoothstep(0.72, 0.55, d).toVar()
      const beaded = max(bead, smoothstep(1.2, 0.7, d).mul(0.45))

      const framed = kind.greaterThan(2.5).and(kind.lessThan(4.5))
      const chosen = kind.lessThan(0.5)
      const numbered = kind.greaterThan(5.5).and(kind.lessThan(6.5))
      const strung = kind.greaterThan(6.5)
      const shape = select(chosen, max(ring, edge.mul(0.5)), select(framed, max(bar, rim.mul(0.5)), select(numbered, badge, select(strung, beaded, tile))))
      const alpha = select(kind.greaterThan(0.5).and(kind.lessThan(2.5)), select(kind.lessThan(1.5), max(dash, dot), post).mul(fade), shape)
      const through = behind ? select(kind.equal(TILE), float(TILE_THROUGH), float(THROUGH)) : float(1)
      const lit = select(chosen, ring, select(framed, bar, select(numbered, hoop, select(strung, bead, float(1)))))
      const color = mix(vec3(0.03, 0.02, 0.015), tone.xyz, lit)
      return vec4(mix(color, vec3(1, 0.97, 0.9), select(numbered, figure, float(0))), alpha.mul(tone.w).mul(through).clamp())
    })()
    this.mesh = new Mesh(geometry, material)
    this.mesh.name = material.name
    // Lo tapado va antes que lo demás que se transparenta: la silueta de lo que se coloca no tapa nada.
    if (behind) this.mesh.renderOrder = -2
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

  /** Un número dentro de un disco. Se ve por delante de lo que haya encima. */
  number(x: number, z: number, radius: number, value: number, tone: Tone): void {
    this.add(x, z, radius, NUMBER, (value % HUNDRED) / HUNDRED, tone)
  }

  /** Cuenta de un camino. */
  bead(x: number, z: number, radius: number, tone: Tone): void {
    this.add(x, z, radius, BEAD, 0, tone)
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

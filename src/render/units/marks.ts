import { DynamicDrawUsage, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute, Mesh, MeshBasicNodeMaterial, PlaneGeometry, type DataTexture, type Node } from 'three/webgpu'
import { atan, attribute, float, Fn, fract, fwidth, length, max, mix, positionGeometry, select, smoothstep, texture, vec3, vec4 } from 'three/tsl'
import { BORDER, SUBDIV } from '../landscape.ts'

const MOST = 5000
/** El dibujo se sale un poco del radio, para que quepa el borde. */
const MARGIN = 1.35
/** Lo que se levanta del suelo para que no lo tape la hierba baja. */
const LIFT = 0.05

export type Tone = readonly [r: number, g: number, b: number, alpha: number]

/** Señales pintadas en el suelo: aros de selección y destinos de las órdenes. */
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

    const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false })
    material.name = 'Señales'
    const spot = attribute<'vec4'>('spot', 'vec4')
    const tone = attribute<'vec4'>('tone', 'vec4')
    material.positionNode = Fn(() => {
      const at = spot.xy.add(positionGeometry.xz.mul(spot.z.mul(MARGIN))).toVar()
      const uv = at.add(BORDER).mul(SUBDIV).add(0.5).mul(1 / side)
      return vec3(at.x, max(texture(heights, uv, 0).x, 0).add(LIFT), at.y)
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
      const chosen = kind.lessThan(0.5)
      const alpha = select(chosen, max(ring, edge.mul(0.5)), select(kind.lessThan(1.5), max(dash, dot), post).mul(fade))
      const color = select(chosen, mix(vec3(0.03, 0.02, 0.015), tone.xyz, ring), tone.xyz)
      return vec4(color, alpha.mul(tone.w))
    })()
    this.mesh = new Mesh(geometry, material)
    this.mesh.name = 'Señales'
    this.mesh.frustumCulled = this.mesh.matrixAutoUpdate = false
  }

  begin(): void {
    this.count = 0
  }

  /** Aro bajo una unidad. */
  ring(x: number, z: number, radius: number, tone: Tone): void {
    this.add(x, z, radius, 0, 0, tone)
  }

  /** Destino de una orden; `age` va de 0 a 1 mientras se apaga. */
  goal(x: number, z: number, radius: number, age: number, tone: Tone): void {
    this.add(x, z, radius, 1, age, tone)
  }

  /** Sitio que le toca a una unidad. */
  dot(x: number, z: number, radius: number, age: number, tone: Tone): void {
    this.add(x, z, radius, 2, age, tone)
  }

  /** La clase de señal va en la parte entera del cuarto dato y su edad en los decimales. */
  private add(x: number, z: number, radius: number, kind: number, age: number, tone: Tone): void {
    if (this.count === MOST) return
    const { data } = this
    const o = this.count++ * 8
    data[o] = x
    data[o + 1] = z
    data[o + 2] = radius
    data[o + 3] = kind + Math.max(0, Math.min(0.999, age))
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

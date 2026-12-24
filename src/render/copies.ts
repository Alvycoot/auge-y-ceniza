import { DynamicDrawUsage, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute, Mesh, type BufferAttribute, type Material } from 'three/webgpu'

/** Un modelo listo para copiarse: triángulos y datos de cada vértice. */
export interface Source {
  index: BufferAttribute | null
  attributes: Record<string, BufferAttribute>
}

/**
 * Muchas copias de un modelo en un solo dibujo, con una lista que se rehace en cada
 * fotograma. Los datos de cada copia van seguidos, de cuatro en cuatro, en una sola lista:
 * así se mandan a la gráfica de una vez.
 */
export class Copies {
  readonly mesh: Mesh<InstancedBufferGeometry>
  readonly data: Float32Array
  /** Números por copia. */
  readonly stride: number
  count = 0
  private readonly buffer: InstancedInterleavedBuffer
  private readonly most: number

  /** `channels` son los nombres con los que el material lee cada grupo de cuatro números. */
  constructor(name: string, source: Source, material: Material, channels: readonly string[], most: number) {
    this.stride = channels.length * 4
    this.most = most
    this.data = new Float32Array(most * this.stride)
    this.buffer = new InstancedInterleavedBuffer(this.data, this.stride)
    this.buffer.setUsage(DynamicDrawUsage)
    const geometry = new InstancedBufferGeometry()
    if (source.index) geometry.setIndex(source.index)
    for (const [key, attribute] of Object.entries(source.attributes)) geometry.setAttribute(key, attribute)
    channels.forEach((channel, k) => geometry.setAttribute(channel, new InterleavedBufferAttribute(this.buffer, 4, k * 4)))
    geometry.instanceCount = 0
    this.mesh = new Mesh(geometry, material)
    this.mesh.name = name
    this.mesh.receiveShadow = true
    this.mesh.frustumCulled = this.mesh.matrixAutoUpdate = this.mesh.visible = false
  }

  begin(): void {
    this.count = 0
  }

  /** Reserva sitio para una copia y devuelve dónde empiezan sus números en `data`, o -1 si no caben más. */
  next(): number {
    return this.count === this.most ? -1 : this.count++ * this.stride
  }

  add(...values: number[]): void {
    const at = this.next()
    if (at >= 0) this.data.set(values, at)
  }

  end(): void {
    const { mesh, buffer, count } = this
    mesh.geometry.instanceCount = count
    mesh.visible = count > 0
    if (count === 0) return
    buffer.clearUpdateRanges()
    buffer.addUpdateRange(0, count * this.stride)
    buffer.needsUpdate = true
  }

  get triangles(): number {
    const { index, attributes } = this.mesh.geometry
    return ((index ? index.count : attributes.position!.count) / 3) * this.count
  }

  dispose(): void {
    this.mesh.geometry.dispose()
  }
}

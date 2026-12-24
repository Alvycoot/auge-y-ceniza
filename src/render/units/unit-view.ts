import {
  BufferAttribute,
  ClampToEdgeWrapping,
  DataTexture,
  DynamicDrawUsage,
  Frustum,
  Group,
  HalfFloatType,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  LinearFilter,
  Matrix4,
  Mesh,
  RGBAFormat,
  Sphere,
  Vector3,
  type PerspectiveCamera,
} from 'three/webgpu'
import { MAX_UNITS, UNIT_TYPES, type Units } from '../../sim/units.ts'
import { bakeUnit, type BakedClip } from './bake.ts'
import { UnitAnimator, type Pose } from './unit-animator.ts'
import type { UnitFile } from './unit-file.ts'
import { createUnitMaterial } from './unit-material.ts'

/** Las animaciones de andar, de la más lenta a la más rápida; cada modelo usa las que tenga. */
const PACES = ['quieto', 'andar', 'trotar', 'correr']
/** Píxeles de alto en pantalla por debajo de los que se pasa al modelo más sencillo. */
const LEVEL_PIXELS = [190, 78]
/** Quien está fuera de la pantalla también puede dar sombra dentro. */
const REACH = 2.6
const HEIGHT = 1.3

/** Lo que está en esta capa solo lo ven las cámaras de las sombras. */
export const SHADOW_LAYER = 1

/** Los datos de cada copia van seguidos, de cuatro en cuatro, en una sola lista: así se mandan a la gráfica de una vez. */
const CHANNELS = ['place', 'pose', 'face']
const STRIDE = CHANNELS.length * 4
interface Level {
  mesh: Mesh<InstancedBufferGeometry>
  buffer: InstancedInterleavedBuffer
  data: Float32Array
  count: number
}
interface Kind {
  clips: BakedClip[]
  /** De más a menos detalle. */
  levels: Level[]
  /** Todas las unidades otra vez, con el modelo más sencillo, solo para dar sombra. */
  shadow: Level
  frames: DataTexture
  /** Los caballos se inclinan con el terreno. */
  leans: boolean
}

/** Dibuja todas las unidades: un dibujo por tipo y nivel de detalle, tengan las copias que tengan. */
export class UnitView {
  readonly group = new Group()
  private readonly kinds: Kind[]
  private readonly drawn: Level[]
  private readonly animator = new UnitAnimator()
  private readonly known = new Uint8Array(MAX_UNITS)
  private readonly frustum = new Frustum()
  private readonly matrix = new Matrix4()
  private readonly ball = new Sphere(new Vector3(), REACH)
  private readonly pose: Pose = { row: 0, before: 0, mix: 0 }
  /** Dónde se ha dibujado cada unidad en el último fotograma. */
  readonly shown = { x: new Float32Array(MAX_UNITS), y: new Float32Array(MAX_UNITS), z: new Float32Array(MAX_UNITS) }

  constructor(file: UnitFile) {
    this.group.name = 'Unidades'
    this.group.matrixAutoUpdate = false
    this.kinds = UNIT_TYPES.map((type) => {
      const model = file.models[type]
      if (!model) throw new Error(`Falta el modelo de ${type}`)
      const rig = file.rigs[model.rig]!
      const { width, height, data, clips } = bakeUnit(model, rig)
      const frames = new DataTexture(data, width, height, RGBAFormat, HalfFloatType)
      frames.magFilter = frames.minFilter = LinearFilter
      frames.wrapS = frames.wrapT = ClampToEdgeWrapping
      frames.needsUpdate = true
      const material = createUnitMaterial(type, frames)
      const position = new BufferAttribute(model.position, 3)
      const paint = new BufferAttribute(model.paint, 4, true)
      const createLevel = ({ start, count }: { start: number; count: number }, name: string): Level => {
        const geometry = new InstancedBufferGeometry()
        geometry.setIndex(new BufferAttribute(model.index.slice(start, start + count), 1))
        geometry.setAttribute('position', position)
        geometry.setAttribute('paint', paint)
        const data = new Float32Array(MAX_UNITS * STRIDE)
        const buffer = new InstancedInterleavedBuffer(data, STRIDE)
        buffer.setUsage(DynamicDrawUsage)
        CHANNELS.forEach((channel, k) => geometry.setAttribute(channel, new InterleavedBufferAttribute(buffer, 4, k * 4)))
        geometry.instanceCount = 0
        const mesh = new Mesh(geometry, material)
        mesh.name = `${type} ${name}`
        mesh.receiveShadow = true
        mesh.frustumCulled = mesh.matrixAutoUpdate = mesh.visible = false
        this.group.add(mesh)
        return { mesh, buffer, data, count: 0 }
      }
      const levels = model.levels.map((range, n) => createLevel(range, String(n)))
      const shadow = createLevel(model.levels.at(-1)!, 'sombra')
      shadow.mesh.castShadow = true
      shadow.mesh.layers.set(SHADOW_LAYER)
      return { clips: PACES.flatMap((name) => clips[name] ?? []), levels, shadow, frames, leans: model.rig === 'jinete' }
    })
    this.drawn = this.kinds.flatMap(({ levels, shadow }) => [...levels, shadow])
  }

  /**
   * `between` va de 0 (el paso de simulación anterior) a 1 (el último): el dibujo se
   * queda en medio para que todo se mueva suave aunque la simulación vaya a 20 pasos.
   */
  update(units: Units, between: number, stepsPerSecond: number, dt: number, camera: PerspectiveCamera, pixels: number, heightAt: (x: number, z: number) => number): void {
    const { Unit, Position, Heading, Previous } = units.data
    this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem)
    for (const level of this.drawn) level.count = 0
    /** Alto en píxeles de una unidad que está a una casilla de la cámara. */
    const tall = (HEIGHT * pixels) / (2 * Math.tan((camera.fov * Math.PI) / 360))

    for (const id of units.all) {
      if (!this.known[id]) {
        this.known[id] = 1
        this.animator.reset(id)
      }
      const kind = this.kinds[Unit.type[id]!]!
      const dx = Position.x[id]! - Previous.x[id]!
      const dz = Position.y[id]! - Previous.y[id]!
      const x = (this.shown.x[id] = Previous.x[id]! + dx * between)
      const z = (this.shown.z[id] = Previous.y[id]! + dz * between)
      const y = (this.shown.y[id] = heightAt(x, z))
      this.animator.update(id, kind.clips, Math.sqrt(dx * dx + dz * dz) * stepsPerSecond, dt, this.pose)

      this.ball.center.set(x, y + 0.6, z)
      if (!this.frustum.intersectsSphere(this.ball)) continue
      let hx = Previous.headingX[id]! + (Heading.x[id]! - Previous.headingX[id]!) * between
      let hz = Previous.headingY[id]! + (Heading.y[id]! - Previous.headingY[id]!) * between
      const length = Math.sqrt(hx * hx + hz * hz) || 1
      hx /= length
      hz /= length
      const lean = kind.leans ? (heightAt(x + hx * 0.4, z + hz * 0.4) - heightAt(x - hx * 0.4, z - hz * 0.4)) / 0.8 : 0
      const size = tall / camera.position.distanceTo(this.ball.center)
      const seed = (id * 0.754877) % 1
      const level = kind.levels[size > LEVEL_PIXELS[0]! ? 0 : size > LEVEL_PIXELS[1]! ? 1 : 2]!
      const { data } = level
      const o = level.count++ * STRIDE
      data[o] = x
      data[o + 1] = y
      data[o + 2] = z
      data[o + 3] = lean
      data[o + 4] = this.pose.row
      data[o + 5] = this.pose.before
      data[o + 6] = this.pose.mix
      data[o + 7] = Unit.player[id]!
      data[o + 8] = hx
      data[o + 9] = hz
      data[o + 10] = 0.96 + seed * 0.08
      data[o + 11] = seed
      const copy = kind.shadow.count++ * STRIDE
      for (let k = 0; k < STRIDE; k++) kind.shadow.data[copy + k] = data[o + k]!
    }

    for (const { mesh, buffer, count } of this.drawn) {
      mesh.geometry.instanceCount = count
      mesh.visible = count > 0
      if (count === 0) continue
      buffer.clearUpdateRanges()
      buffer.addUpdateRange(0, count * STRIDE)
      buffer.needsUpdate = true
    }
  }

  /** Olvida cómo se estaba moviendo cada una: hay que llamarlo si cambian las unidades de golpe. */
  forget(): void {
    this.known.fill(0)
  }

  /** Triángulos que se dibujan ahora mismo, sin contar sombras. */
  get triangles(): number {
    let total = 0
    for (const { levels } of this.kinds) for (const { mesh, count } of levels) total += (mesh.geometry.index!.count / 3) * count
    return total
  }

  dispose(): void {
    for (const { frames } of this.kinds) frames.dispose()
    for (const { mesh } of this.drawn) {
      mesh.geometry.dispose()
      ;(mesh.material as { dispose(): void }).dispose()
    }
    this.group.clear()
  }
}

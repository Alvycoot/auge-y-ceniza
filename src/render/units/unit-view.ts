import { BufferAttribute, ClampToEdgeWrapping, DataTexture, Frustum, Group, HalfFloatType, LinearFilter, Matrix4, RGBAFormat, Sphere, Vector3, type PerspectiveCamera } from 'three/webgpu'
import { RESOURCES } from '../../sim/map/types.ts'
import { MAX_UNITS, Task, UNIT_TYPES, type Units } from '../../sim/units.ts'
import { Copies } from '../copies.ts'
import { SHADOW_LAYER } from '../layers.ts'
import { bakeUnit, type BakedClip } from './bake.ts'
import { UnitAnimator, type Pose } from './unit-animator.ts'
import { FIRST_LOAD, PARTS, type UnitFile } from './unit-file.ts'
import { createUnitMaterial, packWorn } from './unit-material.ts'

/** Las animaciones de andar, de la más lenta a la más rápida, y después los trabajos; cada modelo usa las que tenga. */
const CLIPS = ['quieto', 'andar', 'trotar', 'correr', 'talar', 'picar', 'martillar', 'recoger']
/** Qué hace un aldeano en cada oficio y con qué herramienta. */
const TRADES = {
  comida: ['recoger', ''],
  madera: ['talar', 'hacha'],
  oro: ['picar', 'pico'],
  piedra: ['picar', 'pico'],
  cultivo: ['picar', 'azada'],
  obra: ['martillar', 'martillo'],
} as const
type Trade = keyof typeof TRADES
/** Unidades de recurso a partir de las que se ve la carga. */
const VISIBLE_LOAD = 3
/** Píxeles de alto en pantalla por debajo de los que se pasa al modelo más sencillo. */
const LEVEL_PIXELS = [190, 78]
/** Quien está fuera de la pantalla también puede dar sombra dentro. */
const REACH = 2.6
const HEIGHT = 1.3

const CHANNELS = ['place', 'pose', 'face']
interface Kind {
  clips: BakedClip[]
  /** Qué animación de `clips` toca en cada oficio, o 0 si este tipo no trabaja. */
  trades: Record<Trade, number>
  /** De más a menos detalle. */
  levels: Copies[]
  /** Todas las unidades otra vez, con el modelo más sencillo, solo para dar sombra. */
  shadow: Copies
  frames: DataTexture
  /** Los caballos se inclinan con el terreno. */
  leans: boolean
}

function tradeOf(task: number, source: number): Trade | null {
  if (task === Task.Gather) return RESOURCES[source]!
  return task === Task.Farm ? 'cultivo' : task === Task.Build ? 'obra' : null
}

/** Dibuja todas las unidades: un dibujo por tipo y nivel de detalle, tengan las copias que tengan. */
export class UnitView {
  readonly group = new Group()
  private readonly kinds: Kind[]
  private readonly drawn: Copies[]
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
      const { width, height, data, clips: baked } = bakeUnit(model, rig)
      const names = CLIPS.filter((name) => baked[name])
      const frames = new DataTexture(data, width, height, RGBAFormat, HalfFloatType)
      frames.magFilter = frames.minFilter = LinearFilter
      frames.wrapS = frames.wrapT = ClampToEdgeWrapping
      frames.needsUpdate = true
      const material = createUnitMaterial(type, frames)
      const position = new BufferAttribute(model.position, 3)
      const paint = new BufferAttribute(model.paint, 4, true)
      const createLevel = ({ start, count }: { start: number; count: number }, name: string) => {
        const index = new BufferAttribute(model.index.slice(start, start + count), 1)
        const copies = new Copies(`${type} ${name}`, { index, attributes: { position, paint } }, material, CHANNELS, MAX_UNITS)
        this.group.add(copies.mesh)
        return copies
      }
      const levels = model.levels.map((range, n) => createLevel(range, String(n)))
      const shadow = createLevel(model.levels.at(-1)!, 'sombra')
      shadow.mesh.castShadow = true
      shadow.mesh.layers.set(SHADOW_LAYER)
      const trades = Object.fromEntries(Object.entries(TRADES).map(([trade, [clip]]) => [trade, Math.max(0, names.indexOf(clip))])) as Record<Trade, number>
      return { clips: names.map((name) => baked[name]!), trades, levels, shadow, frames, leans: model.rig !== 'persona' }
    })
    this.drawn = this.kinds.flatMap(({ levels, shadow }) => [...levels, shadow])
  }

  /**
   * `between` va de 0 (el paso de simulación anterior) a 1 (el último): el dibujo se
   * queda en medio para que todo se mueva suave aunque la simulación vaya a 20 pasos.
   * `sources` dice qué recurso da cada árbol, mata o mina.
   */
  update(units: Units, sources: ArrayLike<number>, between: number, stepsPerSecond: number, dt: number, camera: PerspectiveCamera, pixels: number, heightAt: (x: number, z: number) => number): void {
    const { Unit, Position, Heading, Previous, Job } = units.data
    this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem)
    for (const level of this.drawn) level.begin()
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
      const trade = Job.task[id] ? tradeOf(Job.task[id]!, sources[Job.target[id]!]!) : null
      const working = trade && Job.busy[id] && !Job.home[id] ? kind.trades[trade] : 0
      this.animator.update(id, kind.clips, Math.sqrt(dx * dx + dz * dz) * stepsPerSecond, dt, this.pose, working)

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
      const o = level.next()
      data[o] = x
      data[o + 1] = y
      data[o + 2] = z
      data[o + 3] = lean
      data[o + 4] = this.pose.row
      data[o + 5] = this.pose.before
      data[o + 6] = this.pose.mix
      data[o + 7] = packWorn(Unit.player[id]!, trade ? PARTS.indexOf(TRADES[trade][1]) : 0, Job.load[id]! >= VISIBLE_LOAD ? FIRST_LOAD + Job.kind[id]! : 0)
      data[o + 8] = hx
      data[o + 9] = hz
      data[o + 10] = 0.96 + seed * 0.08
      data[o + 11] = seed
      const copy = kind.shadow.next()
      for (let k = 0; k < level.stride; k++) kind.shadow.data[copy + k] = data[o + k]!
    }
    for (const level of this.drawn) level.end()
  }

  /** Olvida cómo se estaba moviendo cada una: hay que llamarlo si cambian las unidades de golpe. */
  forget(): void {
    this.known.fill(0)
  }

  /** Triángulos que se dibujan ahora mismo, sin contar sombras. */
  get triangles(): number {
    let total = 0
    for (const { levels } of this.kinds) for (const level of levels) total += level.triangles
    return total
  }

  dispose(): void {
    for (const { frames } of this.kinds) frames.dispose()
    for (const level of this.drawn) {
      ;(level.mesh.material as { dispose(): void }).dispose()
      level.dispose()
    }
    this.group.clear()
  }
}

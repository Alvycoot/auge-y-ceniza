import { BufferAttribute, ClampToEdgeWrapping, DataTexture, Frustum, Group, HalfFloatType, LinearFilter, Matrix4, RGBAFormat, Sphere, Vector3, type PerspectiveCamera } from 'three/webgpu'
import { CIV_IDS, traitsOf, type CivId } from '../../sim/civs.ts'
import { ticksOf } from '../../sim/combat/weapons.ts'
import { VILLAGER } from '../../sim/economy/rules.ts'
import { RESOURCES } from '../../sim/map/types.ts'
import { CIVIL, MAX_UNITS, Task, UNIT_STATS, UNIT_TYPES, type Units, type UnitType } from '../../sim/units.ts'
import { Copies } from '../copies.ts'
import { SHADOW_LAYER } from '../layers.ts'
import { styled, type Livery, type TeamColors } from '../liveries.ts'
import { bakeUnit, type BakedClip } from './bake.ts'
import { UnitAnimator, type Act, type Pose } from './unit-animator.ts'
import { FIRST_LOAD, PARTS, type UnitFile } from './unit-file.ts'
import { createUnitMaterial, packWorn } from './unit-material.ts'

/** Las animaciones de andar, de la más lenta a la más rápida, y después lo que se hace en el sitio; cada modelo usa las que tenga. */
const CLIPS = ['quieto', 'andar', 'trotar', 'correr', 'talar', 'picar', 'martillar', 'recoger', 'cortar', 'descargar', 'cruzar', 'tirar', 'lancear', 'disparar', 'caer', 'desplomarse']
/** Qué hace un aldeano en cada oficio, con qué herramienta y en qué momento del movimiento da el golpe, de 0 a 1. */
const TRADES = {
  comida: ['recoger', '', 0.45],
  madera: ['talar', 'hacha', 0.37],
  oro: ['picar', 'pico', 0.53],
  piedra: ['picar', 'pico', 0.53],
  cultivo: ['picar', 'azada', 0.53],
  obra: ['martillar', 'martillo', 0.58],
} as const
export type Trade = keyof typeof TRADES
/** Con qué movimientos golpea cada tipo, por turnos, y qué enseña al hacerlo. `ready` es lo que se le ve también cuando no pelea. */
const STRIKES: Record<UnitType, { clips: readonly string[]; part: string; ready: boolean }> = {
  aldeano: { clips: ['martillar'], part: 'hacha', ready: false },
  soldado: { clips: ['martillar', 'cortar'], part: '', ready: false },
  legionario: { clips: ['cortar', 'martillar'], part: '', ready: false },
  berserker: { clips: ['descargar', 'cruzar'], part: '', ready: false },
  jinete: { clips: ['lancear'], part: '', ready: false },
  carro: { clips: ['tirar'], part: 'flecha', ready: false },
  arquero: { clips: ['tirar'], part: 'flecha', ready: false },
  catapulta: { clips: ['disparar'], part: 'bala', ready: true },
  carreta: { clips: ['quieto'], part: '', ready: false },
  explorador: { clips: ['quieto'], part: '', ready: false },
}
const FALLS = ['caer', 'desplomarse']
/** Esqueletos de quien va a pie: los demás se inclinan con el terreno. */
const ON_FOOT = ['persona', 'guardia']

/** Los que van a caballo o tirados por uno, y casillas por segundo desde las que se les oye andar. */
const HOOVES: readonly UnitType[] = ['jinete', 'carro', 'carreta', 'explorador']
const AUDIBLE = 0.5

/** Unidades de recurso a partir de las que se ve la carga. */
const VISIBLE_LOAD = 3
/** Píxeles de alto en pantalla por debajo de los que se pasa al modelo más sencillo. */
const LEVEL_PIXELS = [190, 78]
/** Quien está fuera de la pantalla también puede dar sombra dentro. */
const REACH = 2.6
const HEIGHT = 1.3
/** Segundos que un caído sigue en el suelo y que tarda después en desaparecer bajo la hierba. */
const LIE = 9
const SINK = 2.5
/** Caídos que se ven a la vez. Si hay más, los primeros se van antes. */
const MOST_BODIES = 260
/** Copias que caben de cada modelo y nivel de detalle. */
const MOST = 1500

const CHANNELS = ['place', 'pose', 'face']
interface Kind {
  clips: BakedClip[]
  /** Qué animación de `clips` toca en cada oficio, o 0 si este tipo no trabaja. */
  trades: Record<Trade, number>
  strikes: number[]
  falls: number[]
  /** Pieza que enseña al golpear, según `PARTS`, o 0. */
  part: number
  ready: boolean
  /** Lo que tarda en caer el golpe y en poder dar otro: en segundos y en pasos. */
  wind: number
  windTicks: number
  restTicks: number
  /** De más a menos detalle. */
  levels: Copies[]
  /** Todas las unidades otra vez, con el modelo más sencillo, solo para dar sombra. */
  shadow: Copies
  frames: DataTexture
  leans: boolean
  hooves: boolean
}

/** Alguien que ha caído. */
export interface Fallen {
  unit: number
  type: number
  player: number
  x: number
  y: number
  faceX: number
  faceY: number
}
interface Body extends Fallen {
  kind: Kind
  high: number
  lean: number
  /** Animación de la caída. */
  clip: number
  /** Postura en la que estaba. */
  before: number
  worn: number
  seconds: number
}

/** Lo que hace falta para dibujar las unidades en un fotograma. */
export interface Scene {
  units: Units
  /** ¿Se ve, o la tapa la niebla? */
  shows(id: number): boolean
  /** Qué recurso da cada árbol, mata o mina. */
  sources: ArrayLike<number>
  /**
   * De 0 (el paso de simulación anterior) a 1 (el último): el dibujo se queda en medio
   * para que todo se mueva suave aunque la simulación vaya a 20 pasos.
   */
  between: number
  stepsPerSecond: number
  camera: PerspectiveCamera
  /** Alto del lienzo, en píxeles. */
  pixels: number
  heightAt(x: number, z: number): number
  /** Avisa cuando un golpe llega a su sitio; con `wall`, a un edificio. */
  onHit?(type: UnitType, wall: boolean, x: number, y: number, z: number): void
  /** Avisa de cada golpe de herramienta. */
  onWork?(trade: Trade, x: number, z: number): void
}

function tradeOf(task: number, source: number): Trade | null {
  if (task === Task.Gather) return RESOURCES[source]!
  return task === Task.Farm ? 'cultivo' : task === Task.Build ? 'obra' : null
}

/** Dibuja todas las unidades: un dibujo por modelo y nivel de detalle, tengan las copias que tengan. */
export class UnitView {
  readonly group = new Group()
  private readonly file: UnitFile
  private readonly teams: TeamColors
  /** Los modelos que ya están preparados, por su nombre. */
  private readonly kinds = new Map<string, Kind>()
  private readonly drawn: Copies[] = []
  /** Cómo es cada tipo en cada bando. */
  private cast: (Kind | undefined)[][] = []
  private civs: readonly CivId[] = CIV_IDS
  private readonly animator = new UnitAnimator()
  /** Tipo de cada una más uno, o 0 si aún no se ha dibujado. */
  private readonly known = new Uint8Array(MAX_UNITS)
  /** Segundos que lleva el golpe que está dando cada una, o -1. */
  private readonly swing = new Float32Array(MAX_UNITS)
  /** Última postura de cada una: desde ahí empieza a caer. */
  private readonly row = new Float32Array(MAX_UNITS)
  private readonly worn = new Float32Array(MAX_UNITS)
  private bodies: Body[] = []
  private readonly frustum = new Frustum()
  private readonly matrix = new Matrix4()
  private readonly ball = new Sphere(new Vector3(), REACH)
  private readonly pose: Pose = { row: 0, before: 0, mix: 0 }
  private readonly act: Act = { clip: 0, phase: -1, urgent: false }
  /** Cuántos van andando a la vista, soldados y caballos, y la suma de sus sitios. Los aldeanos no hacen ruido. */
  readonly steps = { feet: { count: 0, x: 0, z: 0 }, hooves: { count: 0, x: 0, z: 0 } }
  /** Dónde se ha dibujado cada unidad en el último fotograma. */
  readonly shown = { x: new Float32Array(MAX_UNITS), y: new Float32Array(MAX_UNITS), z: new Float32Array(MAX_UNITS) }

  constructor(file: UnitFile, teams: TeamColors) {
    this.file = file
    this.teams = teams
    this.group.name = 'Unidades'
    this.group.matrixAutoUpdate = false
  }

  /** Dice cómo viste cada bando y deja listos los modelos que le van a hacer falta: tardan un poco y en plena partida se notaría. */
  dress(liveries: readonly Livery[]): void {
    this.civs = liveries.map(({ civ }) => civ)
    this.cast = this.civs.map(() => [])
    for (const [player, { civ, gifts = [] }] of liveries.entries()) for (const type of new Set([VILLAGER, ...Object.values(traitsOf(civ).trains).flat(), ...gifts.map((gift) => UNIT_TYPES.indexOf(gift))])) this.kindOf(player, type)
  }

  private kindOf(player: number, type: number): Kind {
    return ((this.cast[player] ??= [])[type] ??= this.prepare(type, this.civs[player]!))
  }

  /** Prepara el modelo de un tipo: el de su civilización o, si no hay, el que comparten todas. */
  private prepare(n: number, civ: CivId): Kind {
    const type = UNIT_TYPES[n]!
    const { models, rigs } = this.file
    const name = styled(models, type, civ)
    const known = this.kinds.get(name)
    if (known) return known
    const model = models[name]
    if (!model) throw new Error(`Falta el modelo de ${name}`)
    const { width, height, data, clips: baked } = bakeUnit(model, rigs[model.rig]!)
    const names = CLIPS.filter((clip) => baked[clip])
    const frames = new DataTexture(data, width, height, RGBAFormat, HalfFloatType)
    frames.magFilter = frames.minFilter = LinearFilter
    frames.wrapS = frames.wrapT = ClampToEdgeWrapping
    frames.needsUpdate = true
    const material = createUnitMaterial(name, frames, this.teams)
    const position = new BufferAttribute(model.position, 3)
    const paint = new BufferAttribute(model.paint, 4, true)
    const createLevel = ({ start, count }: { start: number; count: number }, level: string) => {
      // Empieza con un triángulo vacío en el vértice 0: el modo de compatibilidad, en Windows, numera
      // los vértices desde el primero que se usa, y sin él se leerían los de al lado.
      const list = new Uint16Array(count + 3)
      list.set(model.index.subarray(start, start + count), 3)
      const index = new BufferAttribute(list, 1)
      const copies = new Copies(`${name} ${level}`, { index, attributes: { position, paint } }, material, CHANNELS, MOST)
      this.group.add(copies.mesh)
      this.drawn.push(copies)
      return copies
    }
    const levels = model.levels.map((range, k) => createLevel(range, String(k)))
    const shadow = createLevel(model.levels.at(-1)!, 'sombra')
    shadow.mesh.castShadow = true
    shadow.mesh.layers.set(SHADOW_LAYER)
    const find = (clip: string) => names.indexOf(clip)
    const { clips, part, ready } = STRIKES[type]
    const { golpe = 0, cadencia } = UNIT_STATS[n]!.arma
    const kind: Kind = {
      clips: names.map((clip) => baked[clip]!),
      trades: Object.fromEntries(Object.entries(TRADES).map(([trade, [clip]]) => [trade, Math.max(0, find(clip))])) as Record<Trade, number>,
      strikes: clips.map(find).filter((k) => k >= 0),
      falls: FALLS.map(find).filter((k) => k >= 0),
      part: PARTS.indexOf(part),
      ready,
      wind: golpe,
      windTicks: ticksOf(golpe),
      restTicks: ticksOf(cadencia - golpe),
      levels,
      shadow,
      frames,
      leans: !ON_FOOT.includes(model.rig),
      hooves: HOOVES.includes(type),
    }
    this.kinds.set(name, kind)
    return kind
  }

  update(scene: Scene, dt: number): void {
    const { units, shows, sources, between, stepsPerSecond, camera, pixels, heightAt, onHit, onWork } = scene
    const { Unit, Position, Heading, Previous, Job, Fight } = units.data
    this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem)
    for (const level of this.drawn) level.begin()
    for (const step of Object.values(this.steps)) step.count = step.x = step.z = 0
    /** Alto en píxeles de una unidad que está a una casilla de la cámara. */
    const tall = (HEIGHT * pixels) / (2 * Math.tan((camera.fov * Math.PI) / 360))

    for (const id of units.all) {
      if (this.known[id] !== Unit.type[id]! + 1) {
        this.known[id] = Unit.type[id]! + 1
        this.swing[id] = -1
        this.animator.reset(id)
      }
      const kind = this.kindOf(Unit.player[id]!, Unit.type[id]!)
      const dx = Position.x[id]! - Previous.x[id]!
      const dz = Position.y[id]! - Previous.y[id]!
      const x = (this.shown.x[id] = Previous.x[id]! + dx * between)
      const z = (this.shown.z[id] = Previous.y[id]! + dz * between)
      const y = (this.shown.y[id] = heightAt(x, z))

      const before = this.swing[id]!
      const swing = (this.swing[id] = this.swingOf(kind, Fight.wind[id]!, Fight.rest[id]!, between, stepsPerSecond))
      const trade = Job.task[id] ? tradeOf(Job.task[id]!, sources[Job.target[id]!]!) : null
      let tool = trade ? PARTS.indexOf(TRADES[trade][1]) : 0
      let act: Act | null = null
      if (swing >= 0) {
        act = this.strike(kind, Fight.swings[id]!, swing)
        const bare = kind.clips[act.clip]!.bare
        tool = bare && act.phase >= bare[0] && act.phase < bare[1] ? 0 : kind.part
        // Un ataque ya terminado deja paso a andar o a esperar.
        act.urgent = Fight.wind[id]! > 0
        if (act.phase >= 1) act = null
      } else if (kind.ready || (Fight.foe[id] && Job.task[id] === Task.None && !kind.clips[kind.strikes[0]!]!.bare)) tool = kind.part
      if (!act && trade && Job.busy[id] && !Job.home[id] && kind.trades[trade]) {
        act = this.act
        act.clip = kind.trades[trade]
        act.phase = -1
        act.urgent = false
      }
      const { animator } = this
      const [clip, phase] = [animator.clipOf(id), animator.phaseOf(id)]
      animator.update(id, kind.clips, Math.sqrt(dx * dx + dz * dz) * stepsPerSecond, dt, this.pose, act)
      const worn = packWorn(Unit.player[id]!, tool, Job.load[id]! >= VISIBLE_LOAD ? FIRST_LOAD + Job.kind[id]! : 0)
      this.row[id] = this.pose.row
      this.worn[id] = worn

      this.ball.center.set(x, y + 0.6, z)
      if (!this.frustum.intersectsSphere(this.ball) || !shows(id)) continue
      let hx = Previous.headingX[id]! + (Heading.x[id]! - Previous.headingX[id]!) * between
      let hz = Previous.headingY[id]! + (Heading.y[id]! - Previous.headingY[id]!) * between
      const length = Math.sqrt(hx * hx + hz * hz) || 1
      hx /= length
      hz /= length
      if (onHit && swing >= kind.wind && before >= 0 && before < kind.wind) {
        const reach = Unit.radius[id]! + 0.35
        onHit(UNIT_TYPES[Unit.type[id]!]!, Fight.foe[id]! < 0, x + hx * reach, y + 0.55, z + hz * reach)
      }
      // Los del oficio llevan su propio ritmo: el golpe cae cuando el movimiento pasa por su momento.
      if (onWork && trade && act?.phase === -1 && clip === act.clip && passes(phase, animator.phaseOf(id), TRADES[trade][2])) onWork(trade, x, z)
      if (animator.paceOf(id) > AUDIBLE && (kind.hooves || !CIVIL[Unit.type[id]!])) {
        const step = kind.hooves ? this.steps.hooves : this.steps.feet
        step.count++
        step.x += x
        step.z += z
      }
      const lean = kind.leans ? slope(heightAt, x, z, hx, hz) : 0
      this.put(kind, tall / camera.position.distanceTo(this.ball.center), x, y, z, lean, this.pose, worn, hx, hz, (id * 0.754877) % 1)
    }
    this.placeBodies(dt, tall, camera)
    for (const level of this.drawn) level.end()
  }

  private put({ levels, shadow }: Kind, size: number, x: number, y: number, z: number, lean: number, { row, before, mix }: Pose, worn: number, hx: number, hz: number, seed: number): void {
    const level = levels[size > LEVEL_PIXELS[0]! ? 0 : size > LEVEL_PIXELS[1]! ? 1 : 2]!
    for (const copies of [level, shadow]) {
      const { data } = copies
      const o = copies.next()
      if (o < 0) continue
      data[o] = x
      data[o + 1] = y
      data[o + 2] = z
      data[o + 3] = lean
      data[o + 4] = row
      data[o + 5] = before
      data[o + 6] = mix
      data[o + 7] = worn
      data[o + 8] = hx
      data[o + 9] = hz
      data[o + 10] = 0.96 + seed * 0.08
      data[o + 11] = seed
    }
  }

  // --- Pelea ---

  /** Segundos que lleva un golpe, según lo que le falta para caer o lo que descansa; -1 si no hay ninguno. */
  private swingOf({ windTicks, restTicks }: Kind, wind: number, rest: number, between: number, stepsPerSecond: number): number {
    const ticks = wind ? windTicks - wind : rest ? windTicks + restTicks - rest : -1
    return ticks < 0 ? -1 : Math.max(0, ticks - 1 + between) / stepsPerSecond
  }

  /** Qué movimiento toca y en qué momento va, para que el golpe caiga justo cuando hace daño. */
  private strike({ clips, strikes, wind }: Kind, swings: number, seconds: number): Act {
    const { act } = this
    act.clip = strikes[swings % strikes.length]!
    const { hit = 0.5, after = 0.5 } = clips[act.clip]!
    act.phase = seconds < wind ? (hit * seconds) / wind : hit + (1 - hit) * Math.min(1, (seconds - wind) / after)
    return act
  }

  // --- Caídos ---

  /** Alguien cae: se queda un rato en el suelo y desaparece. */
  fell(fallen: Fallen, heightAt: Scene['heightAt']): void {
    const { unit, type, player, x, y, faceX, faceY } = fallen
    const kind = this.kindOf(player, type)
    const { falls, leans } = kind
    // Quien se vence hacia delante o hacia atrás, al azar pero siempre igual.
    const clip = falls[Math.floor(((unit * 0.618034) % 1) * falls.length)]!
    this.bodies.push({ ...fallen, kind, high: heightAt(x, y), lean: leans ? slope(heightAt, x, y, faceX, faceY) : 0, clip, before: this.row[unit]!, worn: this.worn[unit]!, seconds: 0 })
    // Su número lo puede llevar enseguida otra unidad.
    this.known[unit] = 0
    const extra = this.bodies.length - MOST_BODIES
    for (let k = 0; k < extra; k++) this.bodies[k]!.seconds = Math.max(this.bodies[k]!.seconds, LIE)
  }

  private placeBodies(dt: number, tall: number, camera: PerspectiveCamera): void {
    if (this.bodies.length === 0) return
    for (const body of this.bodies) {
      body.seconds += dt
      const { kind, x, y: z, high, lean, clip, before, worn, faceX, faceY, unit, seconds } = body
      const { row, frames, seconds: whole } = kind.clips[clip]!
      const gone = Math.max(0, (seconds - LIE) / SINK)
      if (gone >= 1) continue
      const y = high - gone * gone * 0.7
      this.ball.center.set(x, y + 0.6, z)
      if (!this.frustum.intersectsSphere(this.ball)) continue
      this.pose.row = row + Math.min(1, seconds / whole) * frames
      this.pose.before = before
      this.pose.mix = Math.max(0, 1 - seconds / 0.16)
      this.put(kind, tall / camera.position.distanceTo(this.ball.center), x, y, z, lean, this.pose, worn, faceX, faceY, (unit * 0.754877) % 1)
    }
    if (this.bodies[0]!.seconds >= LIE + SINK) this.bodies = this.bodies.filter(({ seconds }) => seconds < LIE + SINK)
  }

  /** Olvida cómo se estaba moviendo cada una y a los caídos: hay que llamarlo si cambian las unidades de golpe. */
  forget(): void {
    this.known.fill(0)
    this.bodies = []
  }

  /** Triángulos que se dibujan ahora mismo, sin contar sombras. */
  get triangles(): number {
    let total = 0
    for (const { levels } of this.kinds.values()) for (const level of levels) total += level.triangles
    return total
  }

  dispose(): void {
    for (const { frames } of this.kinds.values()) frames.dispose()
    for (const level of this.drawn) {
      ;(level.mesh.material as { dispose(): void }).dispose()
      level.dispose()
    }
    this.group.clear()
  }
}

/** ¿Ha pasado un movimiento que se repite por un momento suyo? */
const passes = (before: number, now: number, moment: number): boolean => (before <= now ? before < moment && now >= moment : before < moment || now >= moment)

/** Lo que sube el terreno hacia delante. */
const slope = (heightAt: Scene['heightAt'], x: number, z: number, hx: number, hz: number): number => (heightAt(x + hx * 0.4, z + hz * 0.4) - heightAt(x - hx * 0.4, z - hz * 0.4)) / 0.8

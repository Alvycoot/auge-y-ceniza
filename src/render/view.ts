import {
  ACESFilmicToneMapping,
  Matrix4,
  PCFShadowMap,
  PerspectiveCamera,
  Plane,
  Raycaster,
  Scene,
  Vector2,
  Vector3,
  WebGPURenderer,
  type DirectionalLight,
  type Mesh,
  type OrthographicCamera,
} from 'three/webgpu'
import { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js'
import camara from '../data/camara.json' with { type: 'json' }
import ambientes from '../data/ambientes.json'
import { SHADOW_PRESETS, type Quality } from './quality.ts'
import type { Shot } from '../sim/combat/combat.ts'
import { seatOf } from '../sim/economy/buildings.ts'
import type { GameEvent } from '../sim/events.ts'
import type { GameMap } from '../sim/map/types.ts'
import { lerp } from '../sim/maths.ts'
import { UNIT_STATS, UNIT_TYPES, type Units, type UnitType } from '../sim/units.ts'
import type { Assets } from './assets.ts'
import { CROP_LIGHT } from './buildings/building-material.ts'
import { BuildingView, type BuildingLook, type Ghost } from './buildings/building-view.ts'
import { CameraRig, type CameraPose, type Terrain } from './camera-rig.ts'
import { Daylight, type Weather } from './daylight.ts'
import { Effects } from './effects.ts'
import { createLandscape, type Landscape } from './landscape.ts'
import { CUT_LAYER, SHADOW_LAYER, SIGN_LAYER } from './layers.ts'
import { LifeBars } from './life-bars.ts'
import { TeamColors, type Livery } from './liveries.ts'
import { createMirror } from './mirror.ts'
import { createMist } from './mist.ts'
import { createPipeline, type Pipeline } from './pipeline.ts'
import { createProps, type Props } from './props.ts'
import { ShotView } from './shots.ts'
import { createTerrain, type Ambience } from './terrain.ts'
import { Marks, type Tone } from './units/marks.ts'
import { drawRoute, type Route } from './units/route.ts'
import { UnitView, type Trade } from './units/unit-view.ts'
import { WarFog, type Veil } from './war-fog.ts'
import { createWater, type Water } from './water.ts'

/** Pasa un punto del mundo a píxeles de la página. Devuelve `false` si queda detrás de la cámara. */
export type Projector = (x: number, y: number, z: number, out: { x: number; y: number; depth: number }) => boolean

/** Lo que hay que enseñar de la partida en un fotograma. */
export interface Stage {
  units: Units
  /** Cómo viste cada bando. */
  sides: readonly Livery[]
  /** Bando de quien juega, y si una unidad es suya. */
  player: number
  isMine(id: number): boolean
  /** ¿Se ve esa unidad, o la tapa la niebla? */
  shows(id: number): boolean
  /** ¿Se ve ese punto del mapa? */
  sees(x: number, z: number): boolean
  /** Lo que ve quien juega, o `null` si lo ve todo. */
  veil: Veil | null
  weather: Weather
  /** Lo que ha pasado a la vista en los últimos pasos. Es otra lista cada vez que hay algo nuevo. */
  news: readonly GameEvent[]
  /** Lo que va por el aire, y el paso de simulación por el que va la partida. */
  shots: readonly Shot[]
  tick: number
  /** Árboles, matas y minas: qué recurso da cada uno, por su número en `RESOURCES`. */
  nodes: { readonly kind: ArrayLike<number> }
  /** Momento entre los dos últimos pasos de simulación, de 0 a 1. */
  between: number
  stepsPerSecond: number
  selected: readonly number[]
  /** ¿Lo elegido es de otro bando? */
  watching: boolean
  /** Destinos de la última orden; `age` va de 0 a 1. Los pequeños son el sitio de cada unidad, y con `foe` se va a atacar. */
  goals: readonly { x: number; z: number; radius: number; age: number; small?: boolean; foe?: boolean }[]
  /** El camino de las elegidas que tienen órdenes en fila. */
  route: Route
  /** Los sitios de los objetivos de una misión: los que hacen falta para ganar y los que no. */
  beacons: readonly { x: number; z: number; radius: number; main: boolean }[]
  /** `version` cambia cuando aparece, desaparece o se termina algún edificio. */
  buildings: { readonly version: number; readonly all: Iterable<BuildingLook> }
  /** Veces que va el tiempo más rápido de lo normal; en pausa, 0. */
  pace: number
  /** Lo que hay bajo el cursor, si se puede mandar algo ahí. Con `side` es un edificio, y se da su esquina noroeste. */
  hover: { x: number; z: number; radius: number; side?: number; foe?: boolean } | null
  /** Recursos agotados, por orden. */
  gone: readonly number[]
  /** Los edificios elegidos y adónde irán las unidades que salgan de ellos. */
  chosen: readonly BuildingLook[]
  rallies: readonly { x: number; z: number; player: number }[]
  /** Edificios encargados en pausa, que se empezarán al seguir. */
  planned: readonly Ghost[]
  /** El edificio que se está colocando y las casillas que ocupa, buenas y malas. */
  ghost: (Ghost & { cells: readonly { x: number; y: number; allowed: boolean }[] }) | null
}

/** Quien quiera hacer sonar lo que se ve: golpes, trabajos, flechas y llamas. */
export interface Listener {
  /** Con `wall`, el golpe da en un edificio. */
  strike(type: UnitType, wall: boolean, x: number, z: number): void
  work(trade: Trade, x: number, z: number): void
  shoot(x: number, z: number): void
  land(x: number, z: number): void
  /** `fierce` va de 0 a 1. */
  burn(x: number, z: number, fierce: number): void
}

const SELECTED: Tone = [1, 0.86, 0.52, 1]
const WATCHED: Tone = [1, 0.14, 0.08, 1]
const GOAL: Tone = [1, 0.5, 0.12, 0.95]
const POST: Tone = [1, 0.72, 0.4, 0.6]
const HOVER: Tone = [1, 0.95, 0.8, 0.75]
/** Objetivos de una misión: los principales, de latón, y los demás, de hueso. */
const MAIN: Tone = [1, 0.62, 0.16, 1]
const EXTRA: Tone = [0.8, 0.76, 0.68, 0.9]
/** Veces por segundo que late la señal de un objetivo. */
const BEAT = 0.55
/** Lo que se va a atacar. */
const FOE: Tone = [1, 0.1, 0.05, 0.95]
const FREE: Tone = [0.32, 0.85, 0.2, 0.42]
const TAKEN: Tone = [1, 0.12, 0.05, 0.6]

/** De día, para cuando se ve el mapa sin partida. */
const CALM: Weather = { dawn: 0, mist: 0 }

/** Todo lo que depende del mapa y de la calidad; se rehace entero cuando cambian. */
interface World {
  land: Landscape
  scene: Scene
  props: Props
  marks: Marks
  /** Lo mismo, pero solo lo que tapan los edificios. */
  hidden: Marks
  fog: WarFog
  light: Daylight
  /** La niebla de los valles que hay de día y al amanecer, de 0 a 1. */
  mist: Ambience['niebla']
  /** Lo que ya se ha apartado del paisaje: recursos agotados y suelo de los edificios. */
  cleared: { version: number; gone: number; buildings: Set<number> }
  csm: CSMShadowNode | null
  water: Water | null
  pipeline: Pipeline
  dispose(): void
}

/** Dibuja el mapa. No decide nada del juego: solo enseña lo que le dan. */
export class View {
  readonly renderer: WebGPURenderer
  readonly camera = new PerspectiveCamera(camara.campoVision, 1, 1, 400)
  rig: CameraRig | null = null
  /** Lleva la cámara en lugar de `rig`, en el fondo del menú. */
  flight: { update(dt: number): void; pose(): CameraPose } | null = null
  private readonly teams = new TeamColors()
  readonly units: UnitView
  readonly buildings: BuildingView
  private readonly shots = new ShotView()
  private readonly effects = new Effects()
  private readonly life = new LifeBars()
  /** Las últimas novedades que ya se han dibujado. */
  private heard: Stage['news'] | null = null
  private shown: Stage | null = null
  /** Los centros urbanos que se enseñan cuando no hay ninguna partida. */
  private founded: Stage['buildings'] = { version: 0, all: [] }
  private seconds = 0
  private world: World | null = null
  private quality: Quality
  private readonly assets: Assets
  private readonly canvas: HTMLCanvasElement
  private readonly raycaster = new Raycaster()
  private readonly ground = new Plane(new Vector3(0, 1, 0), 0)
  /** La forma del suelo del mapa que se está viendo. */
  terrain: Terrain | null = null
  /** El punto del suelo al que mira la cámara y lo lejos que está de él. */
  focus: { x: number; z: number; distance: number } | null = null
  listener: Listener | null = null
  private lastNear = 0
  private lastFar = 0
  /** Tamaño fijo en píxeles reales, para medir siempre en las mismas condiciones. */
  private fixedSize: Vector2 | null = null

  private constructor(canvas: HTMLCanvasElement, assets: Assets, quality: Quality) {
    this.canvas = canvas
    this.assets = assets
    this.quality = quality
    this.units = new UnitView(assets.units, this.teams)
    this.buildings = new BuildingView(assets.buildings, this.teams)
    this.camera.layers.enable(CUT_LAYER)
    this.camera.layers.enable(SIGN_LAYER)
    this.life.mesh.layers.set(SIGN_LAYER)
    // Con «?webgl» en la dirección se fuerza el modo de compatibilidad, para poder probarlo.
    const forceWebGL = new URLSearchParams(location.search).has('webgl')
    this.renderer = new WebGPURenderer({ canvas, powerPreference: 'high-performance', alpha: false, forceWebGL })
    this.renderer.toneMapping = ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.12
    // Los fotogramas los cuenta `render`: así un lote de medición hace el mismo trabajo que el juego.
    this.renderer.frameAutoUpdate = false
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = PCFShadowMap
  }

  static async create(canvas: HTMLCanvasElement, assets: Assets, quality: Quality): Promise<View> {
    const view = new View(canvas, assets, quality)
    await view.renderer.init()
    view.resize()
    return view
  }

  get usesWebGPU(): boolean {
    return (this.renderer.backend as unknown as { isWebGPUBackend?: boolean }).isWebGPUBackend === true
  }

  /** La partida que se dibuja, o `null` para ver solo el mapa. */
  get stage(): Stage | null {
    return this.shown
  }

  set stage(stage: Stage | null) {
    this.shown = stage
    if (stage) this.dress(stage.sides)
    this.heard = null
    this.units.forget()
    this.shots.clear()
    this.effects.clear()
    this.life.forget()
    this.resetScenery()
  }

  /** Dice cómo viste cada bando. Si solo cambian los colores, no hay que preparar nada. */
  dress(sides: readonly Livery[]): void {
    this.teams.set(sides)
    this.buildings.dress(sides)
    if (this.shown) this.units.dress(sides)
  }

  /** Deja el paisaje como al empezar: lo que falte se vuelve a quitar en el siguiente fotograma. */
  private resetScenery(): void {
    this.buildings.forget()
    const { world } = this
    if (!world) return
    world.fog.reset()
    world.props.falling.clear()
    world.props.scatter.restore()
    world.cleared = { version: -1, gone: 0, buildings: new Set() }
  }

  setMap(map: GameMap): void {
    const land = createLandscape(map)
    this.founded = { version: 0, all: map.bases.map((one) => ({ id: one.jugador + 1, type: 'centro', player: one.jugador, ...seatOf(one), work: 1, effort: 1, done: true, solid: true, health: 1, strength: 1 })) }
    this.buildings.forget()
    const previous = this.world?.land
    this.terrain = { size: map.size, maxHeight: land.maxHeight, heightAt: land.heightAt }
    this.rig = new CameraRig(this.terrain)
    this.build(land)
    previous?.dispose()
  }

  setQuality(quality: Quality): void {
    this.quality = quality
    this.resize()
    if (this.world) this.build(this.world.land)
  }

  get landscape(): Landscape | null {
    return this.world?.land ?? null
  }

  private build(land: Landscape): void {
    this.world?.dispose()
    const { quality, assets } = this
    const ambience = ambientes[land.map.settings.tipo] as Ambience
    const scene = new Scene()
    const light = new Daylight(ambience, land.map.size)
    scene.background = light.haze
    const fog = new WarFog(land.map.size)
    scene.fogNode = fog.node(assets, light.haze)
    scene.add(light.sun, light.sun.target, light.sky)
    const csm = this.setupShadows(light.sun, quality.sombras)

    const terrain = createTerrain(land, assets, ambience, { relief: quality.relieve, caustics: quality.fondo })
    const mirror = quality.reflejos && land.map.hasWater ? createMirror(this.renderer, scene, this.camera, csm) : null
    const water = createWater(land, assets, ambience, light, mirror)
    CROP_LIGHT.value = quality.hojas ? 0.6 : 0
    const props = createProps(land, assets, ambience, { relief: quality.relieve, leaves: quality.hojas, detail: quality.detalle })
    const marks = new Marks(land.depth, land.side)
    const hidden = new Marks(land.depth, land.side, true)
    for (const { mesh } of [marks, hidden]) mesh.layers.set(SIGN_LAYER)
    scene.add(terrain, props.scatter.group, props.falling.group, this.buildings.group, this.units.group, this.shots.group, this.effects.group, marks.mesh, hidden.mesh, this.life.mesh)
    if (water) scene.add(water.mesh)

    const pipeline = createPipeline(this.renderer, scene, this.camera, quality, quality.niebla ? (depth) => createMist(land.map, assets, this.camera, fog, light, csm, depth) : null)
    this.world = {
      land,
      scene,
      props,
      marks,
      hidden,
      fog,
      light,
      mist: ambience.niebla,
      cleared: { version: -1, gone: 0, buildings: new Set() },
      csm,
      water,
      pipeline,
      dispose() {
        pipeline.dispose()
        mirror?.dispose()
        disposeShadows(csm)
        light.dispose()
        props.dispose()
        marks.dispose()
        hidden.dispose()
        fog.dispose()
        const materials = new Set<{ dispose(): void }>()
        for (const object of [...terrain.children, ...(water ? [water.mesh] : [])] as Mesh[]) {
          object.geometry.dispose()
          materials.add(object.material as unknown as { dispose(): void })
        }
        for (const material of materials) material.dispose()
      },
    }
    this.lastNear = this.lastFar = 0
  }

  /** Sombras en cascada: finas cerca de la cámara y más gruesas a lo lejos. */
  private setupShadows(sun: DirectionalLight, level: number): CSMShadowNode | null {
    const { cascadas, tamano } = SHADOW_PRESETS[level]!
    if (cascadas === 0) return null
    sun.castShadow = true
    sun.shadow.mapSize.set(tamano, tamano)
    sun.shadow.camera.near = 0.5
    sun.shadow.camera.far = 320
    sun.shadow.camera.layers.enable(SHADOW_LAYER)
    sun.shadow.camera.layers.enable(CUT_LAYER)
    sun.shadow.bias = -0.00025
    sun.shadow.radius = 2.2
    const csm = new CSMShadowNode(sun, { cascades: cascadas, maxFar: 1000, mode: 'practical', lightMargin: 60 })
    csm.fade = cascadas > 1
    ;(sun.shadow as unknown as { shadowNode: CSMShadowNode }).shadowNode = csm
    return csm
  }

  /** Ajusta el lienzo a la ventana sin pasar del máximo de líneas de la calidad elegida. */
  resize(): void {
    const { clientWidth, clientHeight } = this.canvas
    if (this.fixedSize) {
      this.renderer.setPixelRatio(1)
      this.renderer.setSize(this.fixedSize.x, this.fixedSize.y, false)
      this.camera.aspect = this.fixedSize.x / this.fixedSize.y
    } else {
      if (clientWidth === 0 || clientHeight === 0) return
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.quality.lineas / clientHeight))
      this.renderer.setSize(clientWidth, clientHeight, false)
      this.camera.aspect = clientWidth / clientHeight
    }
    this.camera.updateProjectionMatrix()
    this.lastNear = this.lastFar = 0
  }

  setFixedSize(size: Vector2 | null): void {
    this.fixedSize = size
    this.resize()
  }

  /** Dibuja un fotograma. `dt` son los segundos desde el anterior. */
  render(dt: number): void {
    const { world, rig, camera } = this
    if (!world || !rig) return
    this.renderer.updateFrame(dt)
    const pilot = this.flight ?? rig
    pilot.update(dt)
    const pose = pilot.pose()
    camera.position.set(pose.position.x, pose.position.y, pose.position.z)
    camera.lookAt(pose.target.x, pose.target.y, pose.target.z)
    camera.updateMatrixWorld()
    this.focus = { x: pose.target.x, z: pose.target.z, distance: camera.position.distanceTo(pose.target as Vector3) }
    if (Math.abs(pose.near - this.lastNear) > 0.02 || Math.abs(pose.far - this.lastFar) > 0.05) {
      camera.near = this.lastNear = pose.near
      camera.far = this.lastFar = pose.far
      camera.updateProjectionMatrix()
      world.csm?.updateFrustums()
    }
    if (world.csm) adjustShadowBias(world.csm)
    this.seconds += dt
    world.fog.update(this.stage?.veil ?? null, dt)
    const { dawn, mist } = this.stage?.weather ?? CALM
    world.light.set(dawn)
    this.clearScenery(world)
    world.props.falling.update(dt)
    world.props.scatter.update(camera)
    world.water?.update(camera)
    const passed = dt * (this.stage?.pace ?? 1)
    this.showNews(world)
    this.placeBuildings(world, passed)
    this.placeUnits(world, passed)
    this.placeLife(passed)
    this.placeShots(world)
    this.effects.update(passed)
    world.pipeline.render(this.buildings.burning || this.effects.burning, Math.max(lerp(world.mist.dia, world.mist.alba, dawn), mist), pose.position.y)
  }

  /** Quita del paisaje los recursos agotados y los adornos que quedan debajo de un edificio. */
  private clearScenery({ props, cleared }: World): void {
    const { stage } = this
    const buildings = stage?.buildings ?? this.founded
    // La primera vez se quita todo de golpe: no tiene que verse caer lo que ya no estaba.
    const first = cleared.version < 0
    if (stage) for (; cleared.gone < stage.gone.length; cleared.gone++) props.remove(stage.gone[cleared.gone]!, !first)
    if (cleared.version === buildings.version) return
    cleared.version = buildings.version
    for (const { id, x, y, side } of buildings.all) {
      if (cleared.buildings.has(id)) continue
      cleared.buildings.add(id)
      props.scatter.clear(x - 0.15, y - 0.15, x + side + 0.15, y + side + 0.15)
    }
  }

  /** Caídas, derrumbes y pedradas: lo que pasa una vez y deja algo que ver. */
  private showNews({ land: { heightAt } }: World): void {
    const news = this.stage?.news
    if (!news || news === this.heard) return
    this.heard = news
    const { effects } = this
    for (const event of news) {
      if (event.kind === 'died') this.units.fell(event, heightAt)
      else if (event.kind === 'razed') {
        const { side } = event
        const y = heightAt(event.x, event.y)
        this.buildings.collapse(event, heightAt)
        effects.dust(event.x, y, event.y, side * 0.62, event.done ? 14 + side * 6 : 10)
        if (event.done) {
          effects.dust(event.x, y + 0.7, event.y, side * 0.3, side * 5)
          effects.debris(event.x, y + 0.4, event.y, side * 0.45, side * 9)
        }
      } else if (event.kind === 'crash') {
        const y = heightAt(event.x, event.y)
        effects.dust(event.x, y, event.y, 0.75, 11)
        effects.debris(event.x, y, event.y, 0.3, 9)
      }
    }
  }

  private placeBuildings({ land }: World, dt: number): void {
    const { stage, effects } = this
    this.buildings.update({ buildings: (stage?.buildings ?? this.founded).all, ghosts: [...(stage?.ghost ? [stage.ghost] : []), ...(stage?.planned ?? [])], rallies: stage?.rallies ?? [], seconds: this.seconds, dt, effects, onBurn: (x, z, fierce) => this.listener?.burn(x, z, fierce) }, this.camera, this.renderer.domElement.height, land.heightAt)
  }

  private placeShots({ land: { heightAt } }: World): void {
    const { stage, effects } = this
    // Lo que se dibuja va un paso por detrás de lo que ya se ha calculado.
    this.shots.update({
      shots: stage?.shots ?? [],
      now: stage ? stage.tick - 1 + stage.between : 0,
      sees: (x, z) => stage?.sees(x, z) ?? false,
      heightAt,
      onLaunch: (x, z) => this.listener?.shoot(x, z),
      onLand: (x, y, z, stone) => {
        if (stone) return
        effects.puff(x, y, z)
        this.listener?.land(x, z)
      },
    })
  }

  private placeUnits({ land, marks, hidden }: World, dt: number): void {
    const { stage, units } = this
    units.group.visible = stage !== null
    marks.begin()
    hidden.begin()
    if (stage) {
      const { shows, between, stepsPerSecond } = stage
      units.update({ units: stage.units, shows, sources: stage.nodes.kind, between, stepsPerSecond, camera: this.camera, pixels: this.renderer.domElement.height, heightAt: land.heightAt, onHit: this.showHit, onWork: (trade, x, z) => this.listener?.work(trade, x, z) }, dt)
      // Lo que se manda y lo que se coloca se tiene que ver también detrás de un edificio.
      for (const sheet of [marks, hidden]) drawRoute(sheet, stage.route, units.shown, this.seconds, this.focus?.distance ?? 0)
      const { radius } = stage.units.data.Unit
      const tone = stage.watching ? WATCHED : SELECTED
      for (const id of stage.selected) marks.ring(units.shown.x[id]!, units.shown.z[id]!, radius[id]! * 1.22, tone)
      for (const { x, z, radius: size, age, small, foe } of stage.goals) {
        if (small) marks.dot(x, z, size, age, POST)
        else marks.goal(x, z, size, age, foe ? FOE : GOAL)
      }
      for (const { x, z, radius: size, main } of stage.beacons) {
        const [r, g, b, strong] = main ? MAIN : EXTRA
        const beat = (this.seconds * BEAT) % 1
        marks.ring(x, z, size, [r, g, b, strong], true)
        marks.ring(x, z, size * (1 + 0.45 * beat), [r, g, b, strong * (1 - beat)], true)
      }
      if (stage.hover) {
        const { x, z, radius: size, side, foe } = stage.hover
        if (side) marks.frame(x, z, side, foe ? FOE : HOVER)
        else marks.ring(x, z, size, foe ? FOE : HOVER, !foe)
      }
      for (const { x, y, side } of stage.chosen) marks.frame(x, y, side, tone)
      for (const sheet of [marks, hidden]) for (const { x, y, allowed } of stage.ghost?.cells ?? []) sheet.tile(x, y, allowed ? FREE : TAKEN)
    }
    marks.end()
    hidden.end()
  }

  private placeLife(dt: number): void {
    const { stage } = this
    this.life.mesh.visible = false
    if (!stage) return
    const { units, shows, isMine, player, selected, chosen, buildings } = stage
    this.life.update({ units, shown: this.units.shown, shows, isMine, player, selected, chosen, buildings: buildings.all, floorOf: this.floorOf, tallOf: this.tallOf, camera: this.camera }, dt)
  }

  /** Chispas donde da un golpe; bajo una catapulta que dispara, polvo. */
  private showHit = (type: UnitType, wall: boolean, x: number, y: number, z: number): void => {
    this.listener?.strike(type, wall, x, z)
    if (type === 'catapulta') this.effects.dust(x, y - 0.5, z, 0.45, 5)
    else if (!UNIT_STATS[UNIT_TYPES.indexOf(type)]!.arma.vuelo) this.effects.sparks(x, y, z, 3)
  }

  /** Altura a la que se apoya un edificio. */
  floorOf = (building: BuildingLook): number => (this.world ? this.buildings.floorOf(building, this.world.land.heightAt) : 0)

  /** Lo que mide de alto un edificio terminado. */
  tallOf = (building: BuildingLook): number => this.buildings.tallOf(building)

  /** Punto del terreno que se ve en una posición de la pantalla (de 0 a 1), contando montes y laderas. */
  terrainAt(u: number, v: number): { x: number; y: number; z: number } | null {
    const land = this.world?.land
    if (!land) return null
    this.raycaster.setFromCamera(new Vector2(u * 2 - 1, 1 - v * 2), this.camera)
    const { origin, direction } = this.raycaster.ray
    if (direction.y >= -0.01) return null
    const at = (t: number) => ({ x: origin.x + direction.x * t, y: origin.y + direction.y * t, z: origin.z + direction.z * t })
    const below = (t: number) => {
      const { x, y, z } = at(t)
      return y <= Math.max(0, land.heightAt(x, z))
    }
    // Se avanza a pasos cortos desde la cima más alta y se afina al cruzar el suelo.
    let near = Math.max(0, (origin.y - land.maxHeight) / -direction.y)
    const end = origin.y / -direction.y
    let far = near
    while (far < end && !below(far)) {
      near = far
      far += 0.4
    }
    far = Math.min(far, end)
    for (let k = 0; k < 8; k++) {
      const middle = (near + far) / 2
      if (below(middle)) far = middle
      else near = middle
    }
    return at(far)
  }

  /** Función que pasa puntos del mundo a píxeles de la página. Vale para el fotograma actual. */
  projector(): Projector {
    const e = new Matrix4().multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse).elements
    const { left, top, width, height } = this.canvas.getBoundingClientRect()
    return (x, y, z, out) => {
      const w = e[3]! * x + e[7]! * y + e[11]! * z + e[15]!
      if (w <= 0) return false
      out.x = left + (((e[0]! * x + e[4]! * y + e[8]! * z + e[12]!) / w) * 0.5 + 0.5) * width
      out.y = top + (0.5 - ((e[1]! * x + e[5]! * y + e[9]! * z + e[13]!) / w) * 0.5) * height
      out.depth = w
      return true
    }
  }

  /** Punto a nivel del mar bajo una posición de la pantalla (de 0 a 1). */
  groundAt(u: number, v: number): { x: number; z: number } | null {
    this.raycaster.setFromCamera(new Vector2(u * 2 - 1, 1 - v * 2), this.camera)
    const hit = this.raycaster.ray.intersectPlane(this.ground, new Vector3())
    return hit ? { x: hit.x, z: hit.z } : null
  }

  get drawnObjects(): number {
    return this.world?.props.scatter.drawn ?? 0
  }

  dispose(): void {
    this.world?.dispose()
    this.world?.land.dispose()
    this.world = null
    this.units.dispose()
    this.buildings.dispose()
    this.shots.dispose()
    this.effects.dispose()
    this.life.dispose()
    this.renderer.dispose()
  }
}

/**
 * Cuanto más terreno cubre cada punto del mapa de sombras, más margen hace falta
 * para que las laderas no se manchen con su propia sombra.
 */
function adjustShadowBias(csm: CSMShadowNode): void {
  for (const { shadow } of csm.lights) {
    const { left, right } = shadow!.camera as OrthographicCamera
    shadow!.normalBias = 0.015 + ((right - left) / shadow!.mapSize.width) * 1.6
  }
}

/** Three.js r188 no libera los mapas de sombra de cada cascada: son decenas de megas por mapa. */
function disposeShadows(csm: CSMShadowNode | null): void {
  if (!csm) return
  for (const node of (csm as unknown as { _shadowNodes: { dispose(): void }[] })._shadowNodes) node.dispose()
  csm.dispose()
}

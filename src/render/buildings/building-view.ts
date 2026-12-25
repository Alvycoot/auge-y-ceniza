import { BufferAttribute, Frustum, Group, Matrix4, Sphere, type BufferGeometry, type MeshStandardNodeMaterial, type PerspectiveCamera } from 'three/webgpu'
import type { Building } from '../../sim/economy/buildings.ts'
import type { CivId } from '../../sim/civs.ts'
import { BUILDINGS, isWalkable, type BuildingType } from '../../sim/economy/rules.ts'
import { Copies, type Source } from '../copies.ts'
import { CUT_LAYER, GLOW_LAYER } from '../layers.ts'
import type { Effects } from '../effects.ts'
import { styled, type Livery, type TeamColors } from '../liveries.ts'
import { createPropMaterial } from '../prop-material.ts'
import type { BuildingFile, Fire, Spot } from './building-file.ts'
import { createBuildingMaterial, type Look } from './building-material.ts'
import { createParts } from './parts.ts'

/** Lo que hace falta saber de un edificio para dibujarlo. */
export type BuildingLook = Pick<Building, 'id' | 'type' | 'player' | 'x' | 'y' | 'side' | 'work' | 'effort' | 'done' | 'solid' | 'health' | 'strength'>

/** Un edificio que todavía se está colocando con el ratón. */
export interface Ghost {
  type: BuildingType
  player: number
  /** Casilla de la esquina noroeste. */
  x: number
  y: number
  allowed: boolean
}

export type HeightAt = (x: number, z: number) => number

/** Un edificio que acaba de caer. `x` e `y` son su centro. */
export interface Razed {
  building: number
  type: BuildingType
  player: number
  x: number
  y: number
  side: number
  done: boolean
}

/** Un modelo listo para dibujarse: detallado, de lejos, a medio levantar y mientras se coloca. */
interface Kit {
  near: Copies
  far: Copies
  site: Copies
  ghost: Copies
  /** Lo que da vueltas y dónde está su eje. */
  fan: Copies | null
  hub: Spot
  /** Dónde tiene un fuego y por dónde puede prender. */
  fires: readonly Fire[]
  hotspots: readonly Spot[]
  /** Lo que mide de alto. */
  tall: number
}
interface Ruin extends Razed {
  floor: number
  seconds: number
}

/** Copias que caben de cada modelo. */
const MOST = 400
/** Siluetas de cada modelo: la que se está colocando y las que se han encargado en pausa. */
const GHOSTS = 40
const MOST_TILES = 2700
/** Píxeles por casilla a partir de los que se dibuja el modelo detallado. */
const NEAR = 34
/** Lo que está fuera de la pantalla también puede dar sombra dentro. */
const SHADOW_REACH = 4
const CHANNELS = ['place', 'state']
/** Parte de la vida que tiene que haber perdido para que salga ardiendo. */
const BURNS = 0.3
/** Sitios de cada modelo donde puede prender el fuego. */
const HOTSPOTS = 7
/** Segundos que tarda en hundirse, que se quedan los escombros y que tardan en desaparecer. */
const COLLAPSE = 1.3
const RUBBLE = 28
const CLEAR = 4

const tallest = (position: Float32Array): number => position.reduce((high, value, k) => (k % 3 === 1 ? Math.max(high, value) : high), 0)

/** Puntos de un modelo, repartidos y ni muy bajos ni en la punta del tejado, donde se verán las llamas. */
function hotspots(position: Float32Array): Spot[] {
  const all = Array.from({ length: position.length / 3 }, (_, k): Spot => [position[k * 3]!, position[k * 3 + 1]!, position[k * 3 + 2]!])
  const top = tallest(position)
  const good = all.filter(([, y]) => y > top * 0.4 && y < top * 0.82)
  const gap = (a: Spot, b: Spot) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2
  // Se empieza por el más cercano a la cámara y cada uno se pone lo más lejos posible de los demás.
  const chosen = good.toSorted((a, b) => b[2] - a[2]).slice(0, 1)
  while (chosen.length > 0 && chosen.length < HOTSPOTS) {
    const room = (spot: Spot) => Math.min(...chosen.map((other) => gap(spot, other)))
    chosen.push(good.reduce((best, spot) => (room(spot) > room(best) ? spot : best)))
  }
  return chosen
}

/** Altura a la que se apoya: la del punto más alto que pisa. El zócalo tapa lo que quede en el aire. */
function highest({ x, y, side }: Pick<Building, 'x' | 'y' | 'side'>, heightAt: HeightAt): number {
  let top = 0
  for (let dz = 0; dz <= side; dz += 0.5) for (let dx = 0; dx <= side; dx += 0.5) top = Math.max(top, heightAt(x + dx, y + dz))
  return top
}

/** Dibuja los edificios, las obras con su andamio, los cultivos y la bandera de reunión. */
export class BuildingView {
  readonly group = new Group()
  private readonly file: BuildingFile
  /** Los modelos que ya han hecho falta, por su nombre. */
  private readonly kits = new Map<string, Kit>()
  private civs: readonly CivId[] = []
  private readonly scaffolds = new Map<number, Copies>()
  private readonly plots = new Map<number, Copies>()
  private readonly rubbles = new Map<number, Copies>()
  private ruins: Ruin[] = []
  /** Segundos que llevan ardiendo los fuegos: reparte las bocanadas de humo. */
  private smoulder = 0
  private readonly tiles: Copies
  private readonly tileGhost: Copies
  private readonly markers: Copies
  private readonly flag: Copies
  private readonly flames: Copies
  private readonly drawn: Copies[] = []
  private readonly materials: Record<Look, MeshStandardNodeMaterial>
  private readonly floors = new Map<number, number>()
  private readonly frustum = new Frustum()
  private readonly matrix = new Matrix4()
  private readonly ball = new Sphere()
  private readonly blaze = new Sphere()
  private lit = false

  constructor(file: BuildingFile, teams: TeamColors) {
    this.group.name = 'Edificios'
    this.group.matrixAutoUpdate = false
    this.file = file
    const look = (name: Look) => createBuildingMaterial(name, teams)
    this.materials = { acabado: look('acabado'), obra: look('obra'), siembra: look('siembra'), aspas: look('aspas'), fantasma: look('fantasma') }
    const put = this.put.bind(this)

    const parts = createParts()
    const own = (geometry: BufferGeometry): Source => ({ index: null, attributes: { position: geometry.getAttribute('position') as BufferAttribute, paint: geometry.getAttribute('color') as BufferAttribute } })
    for (const [side, geometry] of parts.scaffolds) this.scaffolds.set(side, put(`andamio ${side}`, own(geometry), 'acabado'))
    for (const [side, geometry] of parts.plots) this.plots.set(side, put(`solar ${side}`, own(geometry), 'acabado'))
    for (const [side, geometry] of parts.rubbles) this.rubbles.set(side, put(`escombros ${side}`, own(geometry), 'acabado'))
    this.tiles = put('surcos', own(parts.furrow), 'siembra', MOST_TILES)
    this.tileGhost = put('surcos por colocar', own(parts.furrow), 'fantasma', GHOSTS * 9)
    this.markers = put('mojones', own(parts.markers), 'acabado')
    this.flag = put('bandera', own(parts.flag), 'acabado')
    const flame = { index: null, attributes: { position: parts.flame.getAttribute('position'), normal: parts.flame.getAttribute('normal'), color: parts.flame.getAttribute('color') } as Source['attributes'] }
    this.flames = new Copies('llamas', flame, createPropMaterial({ name: 'Fuego', glow: 1.15, sway: 0.1 }), ['place', 'look'], MOST * 3)
    this.flames.mesh.layers.enable(GLOW_LAYER)
    this.group.add(this.flames.mesh)
    this.drawn.push(this.flames)
  }

  /** Dice de qué civilización es cada bando. */
  dress(liveries: readonly Livery[]): void {
    this.civs = liveries.map(({ civ }) => civ)
  }

  private put(name: string, source: Source, material: Look, most = MOST): Copies {
    const copies = new Copies(name, source, this.materials[material], CHANNELS, most)
    copies.mesh.castShadow = material !== 'fantasma'
    if (material === 'obra') copies.mesh.layers.set(CUT_LAYER)
    this.group.add(copies.mesh)
    this.drawn.push(copies)
    return copies
  }

  private levelsOf(name: string, position = this.file.models[name]!.position): Source[] {
    const { paint, index, levels } = this.file.models[name]!
    const attributes = { position: new BufferAttribute(position, 3), paint: new BufferAttribute(paint, 4, true) }
    return levels.map(({ start, count }) => ({ index: new BufferAttribute(index.slice(start, start + count), 1), attributes }))
  }

  /**
   * El modelo de un edificio, según de quién sea. Hay dos casas distintas y se van alternando según
   * el sitio. En las partidas de antes, los centros urbanos ocupan menos: es el mismo modelo, encogido.
   */
  private kitOf({ type, x, y, side, player }: Pick<BuildingLook, 'type' | 'x' | 'y' | 'side' | 'player'>): Kit {
    const { models, hubs, fires } = this.file
    const civ = this.civs[player]!
    const name = styled(models, type === 'casa' && (x + 7 * y) & 4 ? 'casa_b' : type, civ)
    const size = side / BUILDINGS[type].lado
    const key = size === 1 ? name : `${name} de ${side}`
    let kit = this.kits.get(key)
    if (kit) return kit
    const position = size === 1 ? models[name]!.position : models[name]!.position.map((value) => value * size)
    const [near, far] = this.levelsOf(name, position) as [Source, Source]
    const hub = hubs[name]
    kit = {
      near: this.put(key, near, 'acabado'),
      far: this.put(`${key} de lejos`, far, 'acabado'),
      site: this.put(`${key} en obras`, near, 'obra'),
      ghost: this.put(`${key} por colocar`, far, 'fantasma', GHOSTS),
      fan: hub ? this.put(`aspas de ${key}`, this.levelsOf(styled(models, 'aspas', civ))[0]!, 'aspas') : null,
      hub: hub ?? [0, 0, 0],
      fires: (fires[name] ?? []).map(([fx, fy, fz, blaze]): Fire => [fx * size, fy * size, fz * size, blaze * size]),
      hotspots: hotspots(position),
      tall: tallest(position),
    }
    this.kits.set(key, kit)
    return kit
  }

  /** Altura a la que se apoya un edificio. Se calcula una vez y se recuerda. */
  floorOf(building: BuildingLook, heightAt: HeightAt): number {
    let floor = this.floors.get(building.id)
    if (floor === undefined) this.floors.set(building.id, (floor = highest(building, heightAt)))
    return floor
  }

  /** Lo que mide de alto un edificio ya terminado: cada pueblo los hace a su manera. */
  tallOf(building: BuildingLook): number {
    return this.kitOf(building).tall
  }

  /**
   * `seconds` mueve lo que crece despacio y `dt`, lo que arde o se derrumba. `rallies` es adónde
   * irán las unidades de los edificios elegidos. `onBurn` avisa de cada uno que está ardiendo.
   */
  update({ buildings, ghosts, rallies, seconds, dt, effects, onBurn }: { buildings: Iterable<BuildingLook>; ghosts: readonly Ghost[]; rallies: readonly { x: number; z: number; player: number }[]; seconds: number; dt: number; effects: Effects; onBurn(x: number, z: number, fierce: number): void }, camera: PerspectiveCamera, pixels: number, heightAt: HeightAt): void {
    this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem)
    for (const copies of this.drawn) copies.begin()
    this.lit = false
    this.smoulder += dt
    /** Píxeles que ocupa una casilla que está a una casilla de la cámara. */
    const scale = pixels / (2 * Math.tan((camera.fov * Math.PI) / 360))

    for (const building of buildings) {
      const { id, type, x, y, side, player } = building
      const floor = this.floorOf(building, heightAt)
      const { alto } = BUILDINGS[type]
      this.ball.center.set(x + side / 2, floor + alto / 2, y + side / 2)
      this.ball.radius = side * 0.75 + alto / 2 + SHADOW_REACH
      if (!this.frustum.intersectsSphere(this.ball)) continue
      if (isWalkable(type)) {
        this.drawField(building, floor, seconds, heightAt)
        continue
      }
      const cx = x + side / 2
      const cz = y + side / 2
      const kit = this.kitOf(building)
      if (building.done) {
        const near = scale / camera.position.distanceTo(this.ball.center) > NEAR
        ;(near ? kit.near : kit.far).add(cx, floor, cz, 1, player, 0, 0, 0)
        for (const [fx, fy, fz, size] of kit.fires) this.kindle(cx + fx, floor + fy, cz + fz, size, 1, 0, 1)
        const fierce = this.burn(building, kit, cx, floor, cz, dt, effects)
        if (fierce > 0) onBurn(cx, cz, fierce)
        kit.fan?.add(cx + kit.hub[0], floor + kit.hub[1], cz + kit.hub[2], 1, player, id, 0, 0)
      } else if (building.solid) {
        const progress = building.work / building.effort
        const level = 0.14 + progress * (kit.tall + 0.1)
        kit.site.add(cx, floor, cz, 1, player, level, 0, 0)
        // El andamio va siempre algo por delante de lo construido.
        this.scaffolds.get(side)!.add(cx, floor, cz, Math.min(kit.tall * 0.94, Math.max(1.1, level + 0.7)), player, 0, 0, 0)
      } else this.plots.get(side)!.add(cx, floor, cz, 1, player, 0, 0, 0)
    }

    this.drawRuins(dt)
    for (const ghost of ghosts) this.drawGhost(ghost, heightAt)
    for (const { x, z, player } of rallies) this.flag.add(x, heightAt(x, z), z, 1, player, 0, 0, 0)
    for (const copies of this.drawn) copies.end()
  }

  /** Si se ve alguna llama. */
  get burning(): boolean {
    return this.lit
  }

  /** Una llama. Las de un edificio que solo se dibuja por su sombra quedan fuera de la imagen, y por ellas no hace falta resplandor. */
  private kindle(x: number, y: number, z: number, size: number, cos: number, sin: number, light: number): void {
    this.flames.add(x, y, z, size, cos, sin, 0, light)
    this.blaze.center.set(x, y, z)
    this.blaze.radius = size
    this.lit ||= this.frustum.intersectsSphere(this.blaze)
  }

  /** Llamas y humo, más cuanto más dañado está. Devuelve lo mucho que arde, de 0 a 1. */
  private burn({ id, health, strength }: BuildingLook, { hotspots: spots }: Kit, cx: number, floor: number, cz: number, dt: number, effects: Effects): number {
    const lost = 1 - health / strength
    if (lost < BURNS) return 0
    const fierce = (lost - BURNS) / (1 - BURNS)
    const count = Math.min(spots.length, 1 + Math.floor(fierce * spots.length))
    for (let k = 0; k < count; k++) {
      // Cada edificio empieza a arder por un sitio.
      const [fx, fy, fz] = spots[(k + id) % spots.length]!
      const size = 0.55 + fierce * 0.6 + ((k * 0.37) % 0.25)
      this.kindle(cx + fx, floor + fy - 0.12, cz + fz, size, Math.cos(k * 2), Math.sin(k * 2), 1.1)
      // Unas dos bocanadas por segundo y por fuego.
      if (Math.floor(this.smoulder * 2.2 + k * 0.31) !== Math.floor((this.smoulder - dt) * 2.2 + k * 0.31)) effects.smoke(cx + fx, floor + fy + size * 0.6, cz + fz, 0.12 + fierce * 0.1)
    }
    return fierce
  }

  /** Un edificio se viene abajo: se hunde entre polvo y deja un montón de escombros. */
  collapse(razed: Razed, heightAt: HeightAt): void {
    const { type, x, y, side } = razed
    if (isWalkable(type)) return
    const floor = this.floors.get(razed.building) ?? highest({ x: x - side / 2, y: y - side / 2, side }, heightAt)
    this.ruins.push({ ...razed, floor, seconds: 0 })
  }

  private drawRuins(dt: number): void {
    if (this.ruins.length === 0) return
    for (const ruin of this.ruins) {
      ruin.seconds += dt
      const { type, x, y: z, side, player, done, floor, seconds } = ruin
      const t = seconds / COLLAPSE
      if (done && t < 1) {
        // Cae cada vez más deprisa, dando bandazos.
        const shake = 0.05 * (1 - t) * Math.sin(seconds * 47)
        const { near, tall } = this.kitOf({ type, player, side, x: x - side / 2, y: z - side / 2 })
        near.add(x + shake, floor - (tall + 0.6) * t * t, z + shake * 0.6, 1, player, 0, 0, 0)
      }
      const gone = Math.max(0, (seconds - RUBBLE) / CLEAR)
      const rise = Math.min(1, t * 1.6)
      this.rubbles.get(side)!.add(x, floor - 0.12 - 0.5 * (1 - rise) - gone * gone * 1.2, z, done ? 1 : 0.55, player, 0, 0, 0)
    }
    if (this.ruins[0]!.seconds >= RUBBLE + CLEAR) this.ruins = this.ruins.filter(({ seconds }) => seconds < RUBBLE + CLEAR)
  }

  /** Un cultivo se dibuja casilla a casilla, para que siga la cuesta. En obras, las casillas van apareciendo. */
  private drawField({ id, x, y, side, player, work, effort, done, solid }: BuildingLook, floor: number, seconds: number, heightAt: HeightAt): void {
    const ready = done ? side * side : Math.floor((work / effort) * side * side)
    for (let k = 0; k < ready; k++) {
      const wave = (seconds * 0.02 + k * 0.23 + id * 0.37) % 1
      this.addTile(this.tiles, x + (k % side) + 0.5, y + Math.floor(k / side) + 0.5, player, done ? 0.55 + 0.45 * Math.sin(wave * Math.PI) : 0.2, heightAt)
    }
    if (done || solid) this.markers.add(x + side / 2, floor, y + side / 2, 1, player, 0, 0, 0)
    else this.plots.get(side)!.add(x + side / 2, floor, y + side / 2, 1, player, 0, 0, 0)
  }

  private addTile(copies: Copies, x: number, z: number, player: number, level: number, heightAt: HeightAt): void {
    copies.add(x, heightAt(x, z) + 0.02, z, 1, player, level, heightAt(x + 0.5, z) - heightAt(x - 0.5, z), heightAt(x, z + 0.5) - heightAt(x, z - 0.5))
  }

  private drawGhost(ghost: Ghost, heightAt: HeightAt): void {
    const { type, player, x, y, allowed } = ghost
    const { lado: side } = BUILDINGS[type]
    const valid = allowed ? 1 : 0
    if (isWalkable(type)) {
      for (let k = 0; k < side * side; k++) this.addTile(this.tileGhost, x + (k % side) + 0.5, y + Math.floor(k / side) + 0.5, player, valid, heightAt)
      return
    }
    this.kitOf({ type, player, x, y, side }).ghost.add(x + side / 2, highest({ x, y, side }, heightAt), y + side / 2, 1, player, valid, 0, 0)
  }

  /** Olvida las alturas y las ruinas: hay que llamarlo al cambiar de mapa o de partida. */
  forget(): void {
    this.floors.clear()
    this.ruins = []
  }

  dispose(): void {
    for (const copies of this.drawn) copies.dispose()
    for (const material of [...Object.values(this.materials), this.flames.mesh.material as MeshStandardNodeMaterial]) material.dispose()
    this.group.clear()
  }
}

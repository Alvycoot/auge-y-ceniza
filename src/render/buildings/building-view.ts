import { BufferAttribute, Frustum, Group, Matrix4, Sphere, type BufferGeometry, type MeshStandardNodeMaterial, type PerspectiveCamera } from 'three/webgpu'
import type { Building } from '../../sim/economy/buildings.ts'
import { BUILDINGS, isWalkable, type BuildingType } from '../../sim/economy/rules.ts'
import { Copies, type Source } from '../copies.ts'
import { CUT_LAYER } from '../layers.ts'
import { createPropMaterial } from '../prop-material.ts'
import type { BuildingFile } from './building-file.ts'
import { createBuildingMaterial, type Look } from './building-material.ts'
import { createParts } from './parts.ts'

/** Lo que hace falta saber de un edificio para dibujarlo. */
export type BuildingLook = Pick<Building, 'id' | 'type' | 'player' | 'x' | 'y' | 'side' | 'work' | 'effort' | 'done' | 'solid'>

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

/** Copias que caben de cada modelo. */
const MOST = 400
const MOST_TILES = 2700
/** Píxeles por casilla a partir de los que se dibuja el modelo detallado. */
const NEAR = 34
/** Lo que está fuera de la pantalla también puede dar sombra dentro. */
const SHADOW_REACH = 4
const CHANNELS = ['place', 'state']

/** Qué modelo lleva: hay dos casas distintas y se van alternando según el sitio. */
const modelOf = (type: BuildingType, x: number, y: number) => (type === 'casa' && (x + y) % 2 ? 'casa_b' : type)

/** Altura a la que se apoya: la del punto más alto que pisa. El zócalo tapa lo que quede en el aire. */
function highest({ x, y, side }: Pick<Building, 'x' | 'y' | 'side'>, heightAt: HeightAt): number {
  let top = 0
  for (let dz = 0; dz <= side; dz += 0.5) for (let dx = 0; dx <= side; dx += 0.5) top = Math.max(top, heightAt(x + dx, y + dz))
  return top
}

/** Dibuja los edificios, las obras con su andamio, los cultivos y la bandera de reunión. */
export class BuildingView {
  readonly group = new Group()
  /** De cada modelo: detallado, de lejos, a medio levantar y mientras se coloca. */
  private readonly models = new Map<string, { near: Copies; far: Copies; site: Copies; ghost: Copies }>()
  private readonly fan: Copies
  private readonly scaffolds = new Map<number, Copies>()
  private readonly plots = new Map<number, Copies>()
  private readonly tiles: Copies
  private readonly tileGhost: Copies
  private readonly markers: Copies
  private readonly flag: Copies
  private readonly flames: Copies
  private readonly fires: BuildingFile['fires']
  private readonly drawn: Copies[] = []
  private readonly materials: Record<Look, MeshStandardNodeMaterial>
  private readonly hub: BuildingFile['hub']
  private readonly floors = new Map<number, number>()
  private readonly frustum = new Frustum()
  private readonly matrix = new Matrix4()
  private readonly ball = new Sphere()

  constructor({ models, hub, fires }: BuildingFile) {
    this.group.name = 'Edificios'
    this.group.matrixAutoUpdate = false
    this.hub = hub
    this.fires = fires
    const look = createBuildingMaterial
    const materials = (this.materials = { acabado: look('acabado'), obra: look('obra'), siembra: look('siembra'), aspas: look('aspas'), fantasma: look('fantasma') })
    const put = (name: string, source: Source, material: Look, most = MOST) => {
      const copies = new Copies(name, source, materials[material], CHANNELS, most)
      copies.mesh.castShadow = material !== 'fantasma'
      if (material === 'obra') copies.mesh.layers.set(CUT_LAYER)
      this.group.add(copies.mesh)
      this.drawn.push(copies)
      return copies
    }
    const levelsOf = (name: string): Source[] => {
      const { position, paint, index, levels } = models[name]!
      const attributes = { position: new BufferAttribute(position, 3), paint: new BufferAttribute(paint, 4, true) }
      return levels.map(({ start, count }) => ({ index: new BufferAttribute(index.slice(start, start + count), 1), attributes }))
    }
    for (const name of Object.keys(models)) {
      if (name === 'aspas') continue
      const [near, far] = levelsOf(name) as [Source, Source]
      this.models.set(name, { near: put(name, near, 'acabado'), far: put(`${name} de lejos`, far, 'acabado'), site: put(`${name} en obras`, near, 'obra'), ghost: put(`${name} por colocar`, far, 'fantasma', 1) })
    }
    this.fan = put('aspas', levelsOf('aspas')[0]!, 'aspas')

    const parts = createParts()
    const own = (geometry: BufferGeometry): Source => ({ index: null, attributes: { position: geometry.getAttribute('position') as BufferAttribute, paint: geometry.getAttribute('color') as BufferAttribute } })
    for (const [side, geometry] of parts.scaffolds) this.scaffolds.set(side, put(`andamio ${side}`, own(geometry), 'acabado'))
    for (const [side, geometry] of parts.plots) this.plots.set(side, put(`solar ${side}`, own(geometry), 'acabado'))
    this.tiles = put('surcos', own(parts.furrow), 'siembra', MOST_TILES)
    this.tileGhost = put('surcos por colocar', own(parts.furrow), 'fantasma', 9)
    this.markers = put('mojones', own(parts.markers), 'acabado')
    this.flag = put('bandera', own(parts.flag), 'acabado', 1)
    const flame = { index: null, attributes: { position: parts.flame.getAttribute('position'), normal: parts.flame.getAttribute('normal'), color: parts.flame.getAttribute('color') } as Source['attributes'] }
    this.flames = new Copies('llamas', flame, createPropMaterial({ name: 'Fuego', glow: 2.6, sway: 0.1 }), ['place', 'look'], MOST)
    this.group.add(this.flames.mesh)
    this.drawn.push(this.flames)
  }

  /** Altura a la que se apoya un edificio. Se calcula una vez y se recuerda. */
  floorOf(building: BuildingLook, heightAt: HeightAt): number {
    let floor = this.floors.get(building.id)
    if (floor === undefined) this.floors.set(building.id, (floor = highest(building, heightAt)))
    return floor
  }

  /** `seconds` mueve lo que crece despacio. `rally` es adónde irán las unidades del edificio elegido. */
  update({ buildings, ghost, rally, seconds }: { buildings: Iterable<BuildingLook>; ghost: Ghost | null; rally: { x: number; z: number; player: number } | null; seconds: number }, camera: PerspectiveCamera, pixels: number, heightAt: HeightAt): void {
    this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem)
    for (const copies of this.drawn) copies.begin()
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
      const model = this.models.get(modelOf(type, x, y))!
      if (building.done) {
        const near = scale / camera.position.distanceTo(this.ball.center) > NEAR
        ;(near ? model.near : model.far).add(cx, floor, cz, 1, player, 0, 0, 0)
        for (const [fx, fy, fz] of this.fires[type] ?? []) this.flames.add(cx + fx, floor + fy, cz + fz, 0.6, 1, 0, 0, 1)
        if (type === 'molino') this.fan.add(cx + this.hub[0], floor + this.hub[1], cz + this.hub[2], 1, player, id, 0, 0)
      } else if (building.solid) {
        const progress = building.work / building.effort
        const level = 0.14 + progress * (alto + 0.5)
        model.site.add(cx, floor, cz, 1, player, level, 0, 0)
        // El andamio va siempre algo por delante de lo construido.
        this.scaffolds.get(side)!.add(cx, floor, cz, Math.min(alto * 0.94, Math.max(1.1, level + 0.7)), player, 0, 0, 0)
      } else this.plots.get(side)!.add(cx, floor, cz, 1, player, 0, 0, 0)
    }

    if (ghost) this.drawGhost(ghost, heightAt)
    if (rally) this.flag.add(rally.x, heightAt(rally.x, rally.z), rally.z, 1, rally.player, 0, 0, 0)
    for (const copies of this.drawn) copies.end()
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

  private drawGhost({ type, player, x, y, allowed }: Ghost, heightAt: HeightAt): void {
    const { lado: side } = BUILDINGS[type]
    const valid = allowed ? 1 : 0
    if (isWalkable(type)) {
      for (let k = 0; k < side * side; k++) this.addTile(this.tileGhost, x + (k % side) + 0.5, y + Math.floor(k / side) + 0.5, player, valid, heightAt)
      return
    }
    this.models.get(modelOf(type, x, y))!.ghost.add(x + side / 2, highest({ x, y, side }, heightAt), y + side / 2, 1, player, valid, 0, 0)
  }

  /** Olvida las alturas: hay que llamarlo al cambiar de mapa o de partida. */
  forget(): void {
    this.floors.clear()
  }

  dispose(): void {
    for (const copies of this.drawn) copies.dispose()
    for (const material of [...Object.values(this.materials), this.flames.mesh.material as MeshStandardNodeMaterial]) material.dispose()
    this.group.clear()
  }
}

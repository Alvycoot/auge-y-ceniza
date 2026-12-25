import { MeshBasicNodeMaterial, PlaneGeometry, type BufferAttribute, type PerspectiveCamera } from 'three/webgpu'
import { attribute, cameraWorldMatrix, Fn, fwidth, max, mix, positionGeometry, select, smoothstep, vec3, vec4 } from 'three/tsl'
import { isWalkable } from '../sim/economy/rules.ts'
import { MAX_UNITS, UNIT_STATS, type Units } from '../sim/units.ts'
import type { BuildingLook } from './buildings/building-view.ts'
import { Copies } from './copies.ts'

const MOST = 1500
/** Segundos que se sigue viendo la vida de quien ha recibido un golpe. */
const FRESH = 4
/** Medidas en casillas, y lo menos que ocupan: partes del alto de la pantalla. */
const TALL = 0.11
const LEAST_WIDE = 0.02
const LEAST_TALL = 0.0042

/** Lo que hace falta para dibujar las barras de un fotograma. */
export interface LifeScene {
  units: Units
  /** Dónde se ha dibujado cada unidad. */
  shown: { x: ArrayLike<number>; y: ArrayLike<number>; z: ArrayLike<number> }
  shows(id: number): boolean
  /** ¿Es de quien juega? */
  isMine(id: number): boolean
  selected: readonly number[]
  buildings: Iterable<BuildingLook>
  chosen: readonly BuildingLook[]
  /** A qué altura se apoya un edificio y, si está terminado, lo que mide. */
  floorOf(building: BuildingLook): number
  tallOf(building: BuildingLook): number
  camera: PerspectiveCamera
  /** Bando de quien juega. */
  player: number
}

/** Barras de vida: sobre lo elegido y sobre lo que acaba de recibir un golpe. */
export class LifeBars {
  private readonly bars: Copies
  private readonly material: MeshBasicNodeMaterial
  /** Vida que tenía cada una en el último fotograma, y segundos que le quedan a su barra. */
  private readonly before = new Uint16Array(MAX_UNITS)
  private readonly left = new Float32Array(MAX_UNITS)
  private readonly chosen = new Uint8Array(MAX_UNITS)
  private readonly walls = new Map<number, { health: number; left: number }>()

  constructor() {
    this.material = createBarMaterial()
    const { index, attributes } = new PlaneGeometry(1, 1)
    this.bars = new Copies('Vida', { index, attributes: { position: attributes.position as BufferAttribute } }, this.material, ['spot', 'state'], MOST)
    // Después de todo lo demás: ni los tejados ni las copas las tapan.
    this.bars.mesh.renderOrder = 10
    this.bars.mesh.receiveShadow = false
  }

  get mesh() {
    return this.bars.mesh
  }

  update({ units, shown, shows, isMine, selected, buildings, chosen, floorOf, tallOf, camera, player }: LifeScene, dt: number): void {
    const { bars, before, left } = this
    const { Health, Unit } = units.data
    /** Casillas que caben en el alto de la pantalla a una casilla de la cámara. */
    const view = 2 * Math.tan((camera.fov * Math.PI) / 360)
    const put = (x: number, y: number, z: number, wide: number, life: number, mine: boolean) => {
      const far = Math.hypot(camera.position.x - x, camera.position.y - y, camera.position.z - z)
      bars.add(x, y, z, Math.max(wide, far * view * LEAST_WIDE), life, Math.max(TALL, far * view * LEAST_TALL), mine ? 1 : 0, 0)
    }
    bars.begin()
    for (const id of selected) this.chosen[id] = 1
    for (const id of units.all) {
      const now = Health.now[id]!
      // Un número reutilizado empieza con más vida de la que tenía quien lo llevaba: no cuenta como golpe.
      if (now < before[id]!) left[id] = FRESH
      else if (now > before[id]!) left[id] = 0
      before[id] = now
      left[id] = Math.max(0, left[id]! - dt)
      if ((!this.chosen[id] && !left[id]) || !shows(id)) continue
      const { vida, alto } = UNIT_STATS[Unit.type[id]!]!
      put(shown.x[id]!, shown.y[id]! + alto + 0.22, shown.z[id]!, 0.35 + Unit.radius[id]! * 1.5, now / vida, isMine(id))
    }
    for (const id of selected) this.chosen[id] = 0
    for (const building of buildings) {
      const { id, type, side, done, health, strength } = building
      const wall = this.walls.get(id)
      if (!wall) this.walls.set(id, { health, left: 0 })
      else {
        if (health < wall.health) wall.left = FRESH
        wall.health = health
        wall.left = Math.max(0, wall.left - dt)
      }
      if (!wall?.left && !chosen.some((one) => one.id === id)) continue
      const y = floorOf(building) + (done && !isWalkable(type) ? tallOf(building) + 0.35 : 1.1)
      put(building.x + side / 2, y, building.y + side / 2, side * 0.8, health / strength, building.player === player)
    }
    bars.end()
  }

  /** Olvida la vida que tenía cada cosa: hay que llamarlo al cambiar de partida. */
  forget(): void {
    this.before.fill(0)
    this.left.fill(0)
    this.walls.clear()
  }

  dispose(): void {
    this.bars.dispose()
    this.material.dispose()
  }
}

/** Una barra siempre de cara: fondo oscuro y, encima, la vida que queda. La propia va del verde al rojo; la rival es siempre roja. */
function createBarMaterial(): MeshBasicNodeMaterial {
  const material = new MeshBasicNodeMaterial({ transparent: true, depthTest: false, depthWrite: false, fog: false })
  material.name = 'Vida'
  const spot = attribute<'vec4'>('spot', 'vec4')
  const state = attribute<'vec4'>('state', 'vec4')
  material.positionNode = Fn(() => {
    const right = cameraWorldMatrix.mul(vec4(1, 0, 0, 0)).xyz
    const up = cameraWorldMatrix.mul(vec4(0, 1, 0, 0)).xyz
    return spot.xyz.add(right.mul(positionGeometry.x.mul(spot.w))).add(up.mul(positionGeometry.y.mul(state.y)))
  })()
  material.colorNode = Fn(() => {
    const life = state.x
    const at = positionGeometry.x.add(0.5)
    // Distancia al borde, en partes del alto, para dejar un marco del mismo grosor por los cuatro lados.
    const long = spot.w.div(state.y)
    const inside = max(positionGeometry.x.abs().sub(0.5).mul(long), positionGeometry.y.abs().sub(0.5)).negate()
    const core = smoothstep(0.14, 0.2, inside)
    const edge = fwidth(at)
    const full = smoothstep(life.add(edge), life.sub(edge), at).mul(core)
    const own = select(life.greaterThan(0.5), vec3(0.16, 0.62, 0.1), select(life.greaterThan(0.25), vec3(0.95, 0.52, 0.03), vec3(0.9, 0.12, 0.03)))
    const color = select(state.z.greaterThan(0.5), own, vec3(0.9, 0.09, 0.04))
    return vec4(mix(vec3(0.02, 0.016, 0.012), color, full), 0.92)
  })()
  return material
}

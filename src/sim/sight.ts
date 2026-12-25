import type { Building, Buildings } from './economy/buildings.ts'
import { BUILDINGS } from './economy/rules.ts'
import { UNIT_STATS, type Units } from './units.ts'

/** Pasos entre dos miradas de un mismo bando. Se turnan, para repartir el trabajo. */
const EVERY = 4
/** Casillas que se ven desde una obra. */
const SITE_VIEW = 3
const WIDEST = 24

/** Medio ancho de cada fila de un círculo de casillas, por radio. */
export const SPANS = Array.from({ length: WIDEST + 1 }, (_, r) => Array.from({ length: r + 1 }, (_, dy) => Math.floor(Math.sqrt(r * r + r * 0.8 - dy * dy))))

/** Un edificio rival tal como se vio la última vez. */
export type Sighting = Pick<Building, 'id' | 'type' | 'player' | 'x' | 'y' | 'side' | 'work' | 'effort' | 'done' | 'solid' | 'health' | 'strength'>

/**
 * La niebla de guerra: lo que ve cada bando, lo que ha visto alguna vez y los edificios
 * rivales que recuerda. Forma parte de la partida, porque decide a quién se puede atacar
 * y qué sabe el rival automático.
 */
export class Sight {
  readonly size: number
  /** Con `false` todos lo ven todo. */
  readonly fog: boolean
  /** Por bando, 1 en las casillas que ve ahora y en las que ha visto alguna vez. */
  readonly now: readonly Uint8Array[]
  readonly ever: readonly Uint8Array[]
  /** Por bando, los edificios rivales que recuerda, por su número. */
  readonly known: readonly Map<number, Sighting>[]
  /** Por bando, cuántas veces ha mirado. */
  readonly version: number[]
  private readonly units: Units
  private readonly buildings: Buildings
  /** Radio con el que ya se ha mirado desde cada casilla en esta vuelta. */
  private readonly from: Uint8Array

  constructor(size: number, players: number, units: Units, buildings: Buildings, fog: boolean) {
    const maps = () => Array.from({ length: players }, () => new Uint8Array(size * size).fill(fog ? 0 : 1))
    this.size = size
    this.fog = fog
    this.now = maps()
    this.ever = maps()
    this.known = Array.from({ length: players }, () => new Map())
    this.version = Array.from({ length: players }, () => 0)
    this.units = units
    this.buildings = buildings
    this.from = new Uint8Array(size * size)
  }

  save() {
    return { now: this.now.map((map) => map.slice()), ever: this.ever.map((map) => map.slice()), known: this.known.map((known) => structuredClone([...known.values()])), version: [...this.version] }
  }

  load({ now, ever, known, version }: ReturnType<Sight['save']>): void {
    for (const player of this.now.keys()) {
      this.now[player]!.set(now[player]!)
      this.ever[player]!.set(ever[player]!)
      for (const sighting of structuredClone(known[player]!)) this.known[player]!.set(sighting.id, sighting)
      this.version[player] = version[player]!
    }
  }

  /** ¿Ve ahora esa casilla? */
  sees(player: number, cell: number): boolean {
    return this.now[player]![cell] === 1
  }

  seesAt(player: number, x: number, y: number): boolean {
    return this.sees(player, Math.floor(y) * this.size + Math.floor(x))
  }

  /** ¿Ve ahora alguna parte de un edificio? */
  seesBuilding(player: number, { x, y, side }: Pick<Building, 'x' | 'y' | 'side'>): boolean {
    for (let ty = y; ty < y + side; ty++) for (let tx = x; tx < x + side; tx++) if (this.sees(player, ty * this.size + tx)) return true
    return false
  }

  /** ¿Ha visto alguna vez todo ese terreno? */
  hasExplored(player: number, x: number, y: number, side: number): boolean {
    const ever = this.ever[player]!
    for (let ty = y; ty < y + side; ty++) for (let tx = x; tx < x + side; tx++) if (!ever[ty * this.size + tx]) return false
    return true
  }

  /** Da por explorados los alrededores de un punto. */
  scout(player: number, x: number, y: number, radius: number): void {
    this.reveal(this.ever[player]!, x, y, radius)
  }

  step(tick: number): void {
    const player = tick % EVERY
    if (player < this.now.length) this.look(player)
  }

  /** Vuelve a mirar por los ojos de un bando. */
  look(player: number): void {
    if (this.fog) {
      const { size, from } = this
      const now = this.now[player]!
      const ever = this.ever[player]!
      now.fill(0)
      from.fill(0)
      const watch = (x: number, y: number, radius: number) => {
        // Un grupo apretado mira muchas veces desde el mismo sitio.
        if (from[y * size + x]! >= radius) return
        from[y * size + x] = radius
        this.reveal(now, x, y, radius)
        this.reveal(ever, x, y, radius)
      }
      const { Unit, Position } = this.units.data
      for (const id of this.units.all) if (Unit.player[id] === player) watch(Math.floor(Position.x[id]!), Math.floor(Position.y[id]!), UNIT_STATS[Unit.type[id]!]!.vista)
      for (const { type, player: owner, x, y, side, done } of this.buildings.all) if (owner === player) watch(x + (side >> 1), y + (side >> 1), done ? BUILDINGS[type].vista : SITE_VIEW)
    }
    this.remember(player)
    this.version[player]!++
  }

  /** Pone a 1 un círculo de casillas. */
  private reveal(map: Uint8Array, x: number, y: number, radius: number): void {
    const { size } = this
    const spans = SPANS[radius]!
    for (let dy = -radius; dy <= radius; dy++) {
      const ty = y + dy
      if (ty < 0 || ty >= size) continue
      const half = spans[dy < 0 ? -dy : dy]!
      map.fill(1, ty * size + Math.max(0, x - half), ty * size + Math.min(size - 1, x + half) + 1)
    }
  }

  /** Apunta cómo están los edificios rivales que ve y olvida los que ya no encuentra en su sitio. */
  private remember(player: number): void {
    const known = this.known[player]!
    for (const building of this.buildings.all) {
      if (building.player === player || !this.seesBuilding(player, building)) continue
      const { id, type, player: owner, x, y, side, work, effort, done, solid, health, strength } = building
      known.set(id, { id, type, player: owner, x, y, side, work, effort, done, solid, health, strength })
    }
    for (const [id, sighting] of known) if (!this.buildings.get(id) && this.seesBuilding(player, sighting)) known.delete(id)
  }
}

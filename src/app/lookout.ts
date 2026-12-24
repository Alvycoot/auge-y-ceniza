import type { BuildingLook } from '../render/buildings/building-view.ts'
import type { Building } from '../sim/economy/buildings.ts'
import type { GameEvent } from '../sim/events.ts'
import type { Sighting } from '../sim/sight.ts'
import type { Simulation } from '../sim/simulation.ts'

/**
 * Lo que ve y recuerda un bando. Decide qué se dibuja, qué se puede señalar con el ratón y
 * qué sale en el minimapa: lo que hay en la niebla no se enseña por ningún lado.
 */
export class Lookout {
  /** Los edificios a la vista y los rivales que recuerda, tal como los vio. */
  readonly buildings: { version: number; all: BuildingLook[] } = { version: 0, all: [] }
  /** Recursos que ha visto agotarse, o que ya no estaban al volver. */
  readonly gone: number[] = []
  private readonly simulation: Simulation
  private readonly player: number
  /** Recursos agotados de los que aún no se ha enterado. */
  private unseen: number[] = []
  private counted = 0
  private sightVersion = -1
  private buildingsVersion = -1
  private everything: boolean

  constructor(simulation: Simulation, player: number) {
    this.simulation = simulation
    this.player = player
    this.everything = !simulation.sight.fog
  }

  /** Al recuperar una partida: `gone` son los recursos que ya había visto agotarse. */
  restore(gone: readonly number[]): void {
    const known = new Set(gone)
    this.gone.push(...gone)
    this.unseen = this.simulation.economy.nodes.gone.filter((node) => !known.has(node))
    this.counted = this.simulation.economy.nodes.gone.length
    this.update()
  }

  /** Levanta la niebla: al acabar la partida se puede ver todo. */
  open(): void {
    this.everything = true
    this.sightVersion = -1
    this.update()
  }

  /** Lo que hace falta para pintar la niebla, o `null` si no la hay. */
  get veil(): { size: number; now: Uint8Array; ever: Uint8Array; version: number } | null {
    if (this.everything) return null
    const { size, now, ever, version } = this.simulation.sight
    return { size, now: now[this.player]!, ever: ever[this.player]!, version: version[this.player]! }
  }

  /** ¿Está a la vista una unidad? */
  shows = (id: number): boolean => {
    const { Unit, Position } = this.simulation.units.data
    return this.everything || Unit.player[id] === this.player || this.simulation.sight.seesAt(this.player, Position.x[id]!, Position.y[id]!)
  }

  /** ¿Se ve ahora ese punto? */
  sees(x: number, y: number): boolean {
    return this.everything || this.simulation.sight.seesAt(this.player, x, y)
  }

  /** ¿Ha pasado a la vista, o le ha pasado a los suyos? */
  notices(event: GameEvent): boolean {
    return ('player' in event && event.player === this.player) || !('x' in event) || this.sees(event.x, event.y)
  }

  /** Un edificio, si lo ve o lo recuerda. */
  building(id: number): Building | Sighting | null {
    const { sight, economy } = this.simulation
    const real = economy.buildings.get(id)
    if (real && (this.everything || real.player === this.player || sight.seesBuilding(this.player, real))) return real
    return this.everything ? null : (sight.known[this.player]!.get(id) ?? null)
  }

  /** Se llama después de cada paso. */
  update(): void {
    const { sight, economy } = this.simulation
    const seen = sight.version[this.player]!
    const { buildings, nodes } = economy
    const same = seen === this.sightVersion
    if (same && buildings.version === this.buildingsVersion) return
    this.sightVersion = seen
    this.buildingsVersion = buildings.version
    const all: BuildingLook[] = []
    const shown = new Set<number>()
    for (const building of buildings.all) {
      if (!this.everything && building.player !== this.player && !sight.seesBuilding(this.player, building)) continue
      all.push(building)
      shown.add(building.id)
    }
    if (!this.everything) for (const [id, sighting] of sight.known[this.player]!) if (!shown.has(id)) all.push(sighting)
    this.buildings.all = all
    this.buildings.version++

    for (; this.counted < nodes.gone.length; this.counted++) this.unseen.push(nodes.gone[this.counted]!)
    if (this.unseen.length === 0) return
    this.unseen = this.unseen.filter((node) => {
      if (!this.sees(nodes.x[node]!, nodes.y[node]!)) return true
      this.gone.push(node)
      return false
    })
  }
}

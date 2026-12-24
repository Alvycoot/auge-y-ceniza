import tropas from '../data/tropas.json' with { type: 'json' }
import type { Stage } from '../render/view.ts'
import type { Base, GameMap } from '../sim/map/types.ts'
import type { PathSource } from '../sim/paths/service.ts'
import type { WalkGrid } from '../sim/paths/walk-grid.ts'
import { Simulation, TICKS } from '../sim/simulation.ts'
import { UNIT_TYPES, type UnitType } from '../sim/units.ts'
import { Selection } from './selection.ts'

export const ARMY_SIZES: readonly number[] = tropas.ejercito.tamanos
export const ARMY_START = tropas.ejercito.inicio
/** Pasos de simulación que se recuperan como mucho tras un parón. */
const CATCH_UP = 4
/** Segundos que se ve el destino de una orden. */
const GOAL_TIME = 1
/** Bando de quien juega. */
export const PLAYER = 0

type Goal = Stage['goals'][number]
type Source = PathSource & { dispose?(): void }

/** Reparte un número de tropas según el peso de cada tipo; lo que sobra va al primero. */
export function composeArmy(size: number, share: Partial<Record<UnitType, number>>): UnitType[] {
  const kinds = Object.entries(share) as [UnitType, number][]
  const total = kinds.reduce((sum, [, part]) => sum + part, 0)
  const counts = kinds.map(([, part]) => Math.floor((size * part) / total))
  counts[0]! += size - counts.reduce((a, b) => a + b, 0)
  return kinds.flatMap(([type], i) => Array.from({ length: counts[i]! }, () => type))
}

/** Una partida en marcha: hace avanzar la simulación y recuerda qué hay elegido. */
export class Match implements Stage {
  readonly simulation: Simulation
  readonly selection = new Selection()
  readonly stepsPerSecond = TICKS
  between = 0
  goals: Goal[] = []
  /** Pasos pendientes de dar. */
  private debt = 0
  private army: number[] = []
  /** A quiénes se acaba de mandar: en cuanto tengan sitio asignado, se enseña. */
  private sent: readonly number[] = []
  private readonly paths: Source

  constructor(map: GameMap, paths: (grid: WalkGrid) => Source, army = ARMY_START) {
    let source!: Source
    this.simulation = new Simulation(map, (grid) => (source = paths(grid)))
    this.paths = source
    const { guarnicion } = tropas
    const size = Object.values(guarnicion).reduce((a, b) => a + b, 0)
    for (const base of map.bases) {
      if (base.jugador !== PLAYER) this.simulation.spawn(base.jugador, composeArmy(size, guarnicion), base.x + 0.5, base.y + 6)
    }
    this.setArmy(army)
  }

  get units() {
    return this.simulation.units
  }

  get base(): Base | undefined {
    return this.simulation.map.bases.find((base) => base.jugador === PLAYER)
  }

  get armySize(): number {
    return this.army.length
  }

  get selected(): readonly number[] {
    return this.selection.ids
  }

  /** ¿Lo elegido es de otro bando? Entonces solo se puede mirar. */
  get watching(): boolean {
    const [first] = this.selection.ids
    return first !== undefined && !this.isMine(first)
  }

  isMine = (id: number): boolean => this.units.has(id) && this.units.data.Unit.player[id] === PLAYER

  /** Cuántas hay de cada tipo, en el orden de `unidades.json`. */
  countTypes(ids: readonly number[]): { type: UnitType; count: number }[] {
    const counts = UNIT_TYPES.map((type) => ({ type, count: 0 }))
    for (const id of ids) counts[this.units.data.Unit.type[id]!]!.count++
    return counts.filter(({ count }) => count > 0)
  }

  /** Cambia el ejército de prueba: retira el anterior y forma uno nuevo delante de la base. */
  setArmy(size: number): void {
    const { simulation, selection, base } = this
    for (const id of this.army) simulation.remove(id)
    this.army = base ? simulation.spawn(PLAYER, composeArmy(size, tropas.ejercito.reparto), base.x + 0.5, base.y + 7) : []
    this.goals = []
    this.sent = []
    // Los números se reutilizan: un grupo guardado apuntaría a otras unidades.
    selection.prune(() => false)
  }

  saveGroup(n: number): void {
    if (!this.watching) this.selection.saveGroup(n)
  }

  move(x: number, y: number): void {
    const units = this.selected
    if (units.length === 0 || this.watching) return
    this.simulation.order({ kind: 'move', player: PLAYER, units: [...units], x, y })
    this.sent = units
    this.goals = [{ x, z: y, radius: 0.6, age: 0 }]
  }

  stop(): void {
    const units = this.selected
    if (units.length === 0 || this.watching) return
    this.simulation.order({ kind: 'stop', player: PLAYER, units: [...units] })
    this.goals = []
    this.sent = []
  }

  /** Centro de un grupo de unidades, o `null` si no hay ninguna. */
  centerOf(ids: readonly number[]): { x: number; y: number } | null {
    if (ids.length === 0) return null
    const { x, y } = this.units.data.Position
    return { x: ids.reduce((sum, id) => sum + x[id]!, 0) / ids.length, y: ids.reduce((sum, id) => sum + y[id]!, 0) / ids.length }
  }

  /** Avanza la partida lo que ha durado el último fotograma. */
  advance(dt: number): void {
    this.debt = Math.min(this.debt + dt * TICKS, CATCH_UP)
    while (this.debt >= 1) {
      // Si falta una ruta por llegar se espera: saltársela daría una partida distinta.
      if (!this.simulation.ready) {
        this.debt = 1
        break
      }
      this.simulation.step()
      this.debt--
      this.markPosts()
    }
    this.between = this.debt
    for (const goal of this.goals) goal.age += dt / GOAL_TIME
    if (this.goals.some((goal) => goal.age >= 1)) this.goals = this.goals.filter((goal) => goal.age < 1)
  }

  /** Enseña dónde se va a colocar cada una. */
  private markPosts(): void {
    if (this.sent.length === 0) return
    const { Post, Unit } = this.units.data
    for (const id of this.sent) if (this.units.has(id)) this.goals.push({ x: Post.x[id]!, z: Post.y[id]!, radius: Unit.radius[id]! * 0.5, age: 0, small: true })
    this.sent = []
  }

  dispose(): void {
    this.paths.dispose?.()
  }
}

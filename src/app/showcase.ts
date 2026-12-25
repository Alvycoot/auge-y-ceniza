import type { Stage } from '../render/view.ts'
import { centerOf, seatOf } from '../sim/economy/buildings.ts'
import { BUILDINGS, type BuildingType } from '../sim/economy/rules.ts'
import { RESOURCES, type Base, type GameMap } from '../sim/map/types.ts'
import type { MissionRules } from '../sim/missions/mission.ts'
import { InstantPaths } from '../sim/paths/service.ts'
import { Simulation, TICKS } from '../sim/simulation.ts'
import { UNIT_STATS, UNIT_TYPES } from '../sim/units.ts'
import { crowdOf } from './crowd.ts'
import { PLAYER, type Side } from './sides.ts'
import { NOON } from './weather.ts'

/** El pueblo de muestra: qué edificios lleva y dónde quedaría su centro, en casillas desde el centro urbano. */
const TOWN: readonly [type: BuildingType, x: number, y: number][] = [
  ['cuartel', 6, 0],
  ['molino', -6, 1],
  ['casa', -6, -3],
  ['torre', 7, 4],
  ['establo', -10, -1],
  ['casa', -8, 5],
  ['galeria', 11, 0],
  ['almacen', 10, 5],
  ['taller', 4, -6],
]
/** El trozo delante del centro urbano que se deja libre para la tropa. */
const SQUARE = { x: 6, from: 3, to: 10 }
/** Lo que se aparta un edificio de su sitio si está ocupado: hasta seis casillas, de lo más cerca a lo más lejos. */
const REACH = 6
const AROUND = Array.from({ length: (2 * REACH + 1) ** 2 }, (_, k) => [(k % (2 * REACH + 1)) - REACH, Math.floor(k / (2 * REACH + 1)) - REACH] as const).sort(([a, b], [c, d]) => a * a + b * b - c * c - d * d)
/** Cuántas forman de cada tipo, y cuántas a caballo. */
const RANK = { foot: 6, mounted: 3 }
/** Aldeanos que trabajan alrededor. */
const HANDS = 6
/** Pasos que se recuperan como mucho tras un parón. */
const CATCH_UP = 3

/**
 * El pueblo de muestra de cada bando mientras se eligen civilizaciones y colores: una
 * partida de verdad, sin rivales ni niebla, en la que nadie manda. Con una misión enseña
 * lo que tendrá quien juega al empezarla, parado y sin nada de lo que le espera.
 */
export class Showcase implements Stage {
  sides: readonly Side[]
  readonly simulation: Simulation
  readonly buildings: Stage['buildings']
  readonly player = PLAYER
  readonly veil = null
  readonly weather: Stage['weather']
  readonly news: Stage['news'] = []
  readonly stepsPerSecond = TICKS
  readonly selected: readonly number[] = []
  readonly watching = false
  readonly goals: Stage['goals'] = []
  readonly route: Stage['route'] = { starts: [], legs: [], stops: [] }
  readonly beacons: Stage['beacons'] = []
  readonly pace = 1
  readonly hover = null
  readonly chosen = []
  readonly rallies = []
  readonly ghost = null
  readonly planned = []
  between = 0
  private debt = 0
  private readonly mission: boolean

  constructor(map: GameMap, sides: readonly Side[], weather: Stage['weather'] = NOON, mission: MissionRules | null = null) {
    this.sides = sides
    this.weather = weather
    this.mission = mission !== null
    this.simulation = new Simulation(map, (grid) => new InstantPaths(grid), { civs: map.bases.map(({ jugador }) => sides[jugador]?.civ ?? null), mission })
    this.buildings = this.simulation.economy.buildings
    if (mission) {
      this.simulation.begin()
      this.buildings = { version: 0, all: [...this.buildings.all].filter(({ player }) => player === PLAYER) }
    } else for (const base of map.bases) this.settle(base)
  }

  get units() {
    return this.simulation.units
  }

  get nodes() {
    return this.simulation.economy.nodes
  }

  get gone(): readonly number[] {
    return this.nodes.gone
  }

  get shots(): Stage['shots'] {
    return this.simulation.combat.shots
  }

  get tick(): number {
    return this.simulation.tick
  }

  isMine = (id: number): boolean => this.units.data.Unit.player[id] === PLAYER
  shows = (id: number): boolean => !this.mission || this.isMine(id)
  sees = (): boolean => true

  advance(dt: number): void {
    if (this.mission) return
    this.debt = Math.min(this.debt + dt * TICKS, CATCH_UP)
    while (this.debt >= 1) {
      this.simulation.step()
      this.debt--
    }
    this.between = this.debt
  }

  /** Levanta el pueblo de un bando, forma a su tropa delante y pone a trabajar a sus aldeanos. */
  private settle(base: Base): void {
    const { simulation } = this
    const { economy } = simulation
    const { jugador: player, x, y } = base
    const { x: middle } = centerOf(seatOf(base))
    simulation.found('centro', player, x, y)
    for (const [type, dx, dy] of TOWN) {
      const corner = this.room(type, player, x + dx, y + dy, { x, y })
      if (corner) economy.found(type, player, ...corner)
    }
    // Una fila por cada tipo, para que se vean todos.
    const { trains } = economy.players[player]!.traits
    const kinds = [...trains.cuartel, ...trains.galeria, ...trains.establo]
    for (const [k, kind] of kinds.entries()) {
      const count = UNIT_STATS[kind]!.clase === 'caballeria' ? RANK.mounted : RANK.foot
      simulation.spawn(player, Array.from({ length: count }, () => UNIT_TYPES[kind]!), middle + (k - (kinds.length - 1) / 2) * 3.4, y + 6.5)
    }
    // El explorador, delante de todos y de lado: es quien lleva más tela del color del bando.
    simulation.spawn(player, ['explorador'], middle, y + 9, { x: 1, y: 0 })
    const hands = simulation.spawn(player, Array.from({ length: HANDS }, () => 'aldeano' as const), middle, y + 11)
    const jobs = RESOURCES.map((_, kind) => this.nearest(kind, x, y)).filter((node) => node >= 0)
    for (const [k, id] of hands.entries()) simulation.order({ kind: 'gather', player, units: [id], node: jobs[k % jobs.length]! })
  }

  /** El árbol, la mata o la mina más cercana de un recurso, o -1. */
  private nearest(kind: number, x: number, y: number): number {
    const { nodes } = this
    const far = (node: number) => (nodes.x[node]! - x) ** 2 + (nodes.y[node]! - y) ** 2
    let best = -1
    for (let node = 0; node < nodes.count; node++) if (nodes.kind[node] === kind && (best < 0 || far(node) < far(best))) best = node
    return best
  }

  /** El sitio libre más cercano a donde le toca, sin pisar la plaza. Devuelve su esquina. */
  private room(type: BuildingType, player: number, x: number, y: number, home: { x: number; y: number }): [number, number] | null {
    const { economy } = this.simulation
    const { lado: side } = BUILDINGS[type]
    const half = Math.floor(side / 2)
    for (const [dx, dy] of AROUND) {
      const [left, top] = [x + dx - half, y + dy - half]
      const across = left < home.x + SQUARE.x && left + side > home.x - SQUARE.x
      if (across && top < home.y + SQUARE.to && top + side > home.y + SQUARE.from) continue
      if (economy.site(player, type, left, top).problem === null) return [left, top]
    }
    return null
  }
}

/** Dónde está el pueblo de un bando o, si no tiene, casi toda su gente. */
export function townOf({ simulation: { economy, units } }: Showcase, player: number): { x: number; y: number } | null {
  for (const building of economy.buildings.all) if (building.player === player && building.type === 'centro') return centerOf(building)
  return crowdOf(units, units.all.filter((id) => units.data.Unit.player[id] === player))
}

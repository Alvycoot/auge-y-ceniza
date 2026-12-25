import { distanceTo } from '../economy/buildings.ts'
import { SCOUT, VILLAGER } from '../economy/rules.ts'
import type { GameEvent } from '../events.ts'
import { createRng } from '../random.ts'
import { TICKS } from '../ticks.ts'
import { gapBetween, worthOf, type Board, type Camp, type Self } from './camp.ts'
import { Household } from './household.ts'
import { LEVELS, type Difficulty } from './levels.ts'
import { Scouting } from './scouting.ts'
import { Warband } from './warband.ts'

/** Casillas alrededor de sus edificios en las que no quiere ver a nadie, y alrededor del punto de partida. */
const YARD = 8
const LAND = 17

/**
 * Un bando que juega solo. Forma parte de la partida: con la misma semilla hace siempre lo
 * mismo. No hace trampas: ve lo que ven los suyos y manda con las mismas órdenes que
 * cualquiera. Lo único que sabe de antemano es dónde empieza cada uno.
 */
export class Rival {
  readonly player: number
  readonly difficulty: Difficulty
  private readonly board: Board
  private readonly self: Self
  private readonly household: Household
  private readonly warband: Warband
  private readonly scouting: Scouting
  /** Pasos entre dos decisiones. Primero piensa en la casa y, a mitad de camino, en el ejército. */
  private readonly every: number

  constructor(board: Board, player: number, difficulty: Difficulty) {
    const { map } = board
    const level = LEVELS[difficulty]
    const base = map.bases.find(({ jugador }) => jugador === player)!
    const others = map.bases.filter((other) => other !== base).sort((a, b) => gapBetween(a, base) - gapBetween(b, base) || a.jugador - b.jugador)
    this.board = board
    this.player = player
    this.difficulty = difficulty
    this.self = { player, level, base: { x: base.x + 0.5, y: base.y + 0.5 }, front: others[0] ?? { x: map.size / 2, y: map.size / 2 } }
    // El azar solo se usa al empezar: lo que saliera de aquí más tarde no se guardaría con la partida.
    this.warband = new Warband(board, this.self, createRng(`${map.settings.semilla}-rival-${player}`).range(0.93, 1.1))
    this.household = new Household(board, this.self, this.warband)
    this.scouting = new Scouting(board, this.self)
    this.every = level.pausa * TICKS
  }

  save() {
    return { household: this.household.save(), warband: this.warband.save(), scouting: this.scouting.save() }
  }

  /** En las partidas guardadas con la versión 0.8 no había exploradores. */
  load({ household, warband, scouting }: Omit<ReturnType<Rival['save']>, 'scouting'> & { scouting?: ReturnType<Scouting['save']> }): void {
    this.household.load(household)
    this.warband.load(warband)
    if (scouting) this.scouting.load(scouting)
  }

  /** Se llama al acabar cada paso; sus órdenes se cumplen en el siguiente. */
  step(tick: number, events: readonly GameEvent[]): void {
    for (const event of events) {
      if (event.kind !== 'died') continue
      if (event.player === this.player) {
        this.household.forget(event.unit)
        this.warband.forget(event.unit)
      } else if (event.from === this.player) this.warband.score(event.type)
    }
    const { seated, fallen } = this.board.economy.players[this.player]!
    if (!seated || fallen) return
    // Con varios rivales, cada uno piensa en un paso distinto.
    const turn = (tick + this.player * 3) % this.every
    if (turn === 0) this.household.think(this.look(tick))
    else if (turn === this.every >> 1) {
      const camp = this.look(tick)
      this.warband.think(camp)
      this.scouting.think(camp)
    }
  }

  /** Mira cómo está todo. */
  private look(tick: number): Camp {
    const { units, economy, sight } = this.board
    const { player } = this
    const { base } = this.self
    const { Unit, Position } = units.data
    const villagers: number[] = []
    const soldiers: number[] = []
    const foes: number[] = []
    let scout = -1
    for (const id of units.all) {
      const type = Unit.type[id]!
      if (Unit.player[id] === player) {
        if (this.board.isLed(id)) continue
        if (type === SCOUT) scout = id
        else (type === VILLAGER ? villagers : soldiers).push(id)
      } else if (type !== VILLAGER && type !== SCOUT && sight.seesAt(player, Position.x[id]!, Position.y[id]!)) foes.push(id)
    }
    const buildings = [...economy.buildings.all].filter((building) => building.player === player && !this.board.isLed(-building.id))
    const intruders = foes.filter((id) => {
      const x = Position.x[id]!
      const y = Position.y[id]!
      return gapBetween({ x, y }, base) < LAND || buildings.some((building) => distanceTo(building, x, y) < YARD)
    })
    return { tick, villagers, soldiers, scout, buildings, foes, intruders, danger: worthOf(units, intruders) }
  }
}

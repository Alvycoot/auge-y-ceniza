import { BUILDINGS } from '../economy/rules.ts'
import { clamp } from '../maths.ts'
import { TICKS } from '../ticks.ts'
import { gapBetween, zoneOf, zonesFrom, type Board, type Camp, type Point, type Self } from './camp.ts'

/** Pasos tras los que vuelve a mirar una zona ya vista. */
const STALE = 120 * TICKS
/** Lo que se aparta del medio de las bases de otros, y del alcance de lo que dispara: ve mucho más lejos que eso. */
const WIDE = 14
const CLEAR = 3
/** Lo que cuenta que un sitio esté lejos de casa, respecto a que esté lejos de donde anda. */
const HOMESICK = 0.5

/** Un sitio desde el que le dispararían, y hasta dónde. */
interface Risk extends Point {
  reach: number
}

/** Lleva al explorador: primero a lo que falta por ver y, después, a lo que hace más que no se mira. */
export class Scouting {
  private readonly board: Board
  private readonly self: Self
  /** Paso en el que se vio por última vez cada zona, y a cuál va desde cuándo. */
  private readonly watched = new Map<number, number>()
  private errand: { zone: number; since: number } | null = null

  constructor(board: Board, self: Self) {
    this.board = board
    this.self = self
  }

  save() {
    const { watched, errand } = this
    return structuredClone({ watched, errand })
  }

  load(saved: ReturnType<Scouting['save']>): void {
    Object.assign(this, structuredClone(saved))
  }

  /** En cuanto ve un sitio pasa al siguiente, sin llegar a él. A lo que queda detrás de una base ya irá cuando le pille de paso. */
  think({ tick, scout }: Camp): void {
    if (scout < 0) return
    const { units, sight, map } = this.board
    const { base, player } = this.self
    const { watched, errand } = this
    const from = { x: units.data.Position.x[scout]!, y: units.data.Position.y[scout]! }
    const risks = this.findRisks()
    let best: Point | null = null
    let least = Infinity
    for (const at of zonesFrom(this.board, from)) {
      const zone = zoneOf(at)
      if (sight.seesAt(player, at.x, at.y)) watched.set(zone, tick)
      if (tick - (watched.get(zone) ?? -Infinity) < STALE || risks.some((risk) => isOnTheWay(risk, from, at))) continue
      // Lo que nunca se ha visto va antes que nada.
      const seen = sight.ever[player]![Math.floor(at.y) * map.size + Math.floor(at.x)]
      const cost = gapBetween(at, from) + gapBetween(at, base) * HOMESICK + (seen ? map.size * 4 : 0)
      if (cost >= least) continue
      least = cost
      best = at
    }
    if (!best || (errand && units.isMoving(scout) && (watched.get(errand.zone) ?? 0) < errand.since)) return
    this.errand = { zone: zoneOf(best), since: tick }
    this.board.order({ kind: 'move', player, units: [scout], ...best })
  }

  /** De quien no conoce nada solo sabe dónde empezó. */
  private findRisks(): Risk[] {
    const { map, economy, sight } = this.board
    const { player } = this.self
    const bases = map.bases.filter(({ jugador }) => jugador !== player && !economy.players[jugador]!.fallen).map(({ x, y }) => ({ x, y, reach: WIDE }))
    const forts = [...sight.known[player]!.values()].flatMap(({ type, done, x, y, side }) => {
      const { arma } = BUILDINGS[type]
      return arma && done ? [{ x: x + side / 2, y: y + side / 2, reach: arma.alcance + side / 2 + CLEAR }] : []
    })
    return [...bases, ...forts]
  }
}

/** ¿Acabaría ahí, o pasaría cerca yendo derecho? Si ya está dentro, basta con que no se acerque más. */
function isOnTheWay(risk: Risk, from: Point, to: Point): boolean {
  if (gapBetween(risk, to) < risk.reach) return true
  const dx = to.x - from.x
  const dy = to.y - from.y
  const along = clamp(((risk.x - from.x) * dx + (risk.y - from.y) * dy) / (dx * dx + dy * dy || 1), 0, 1)
  return gapBetween(risk, { x: from.x + dx * along, y: from.y + dy * along }) < Math.min(risk.reach, gapBetween(risk, from) - 1)
}

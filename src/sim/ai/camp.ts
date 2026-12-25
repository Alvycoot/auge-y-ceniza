import type { Building } from '../economy/buildings.ts'
import type { Economy } from '../economy/economy.ts'
import { UNIT_COST, type BuildingType } from '../economy/rules.ts'
import type { Mood } from '../explorers.ts'
import type { Ground } from '../ground.ts'
import { Suelo, type GameMap } from '../map/types.ts'
import type { Sight } from '../sight.ts'
import type { Command } from '../simulation.ts'
import { CIVIL, UNIT_TYPES, type Units } from '../units.ts'
import type { Level } from './levels.ts'

export interface Point {
  x: number
  y: number
}

/** La partida, tal como la puede mirar y mandar cualquier bando. */
export interface Board {
  readonly map: GameMap
  readonly units: Units
  readonly economy: Economy
  readonly sight: Sight
  readonly ground: Ground
  order(command: Command): void
  /** ¿Lleva a esta unidad, o a este edificio en negativo, el guion de una misión? Entonces el rival automático hace como si no fuera suyo. */
  isLed(id: number): boolean
  /** Qué hace una unidad que explora por su cuenta, o `null` si no lo hace. */
  moodOf(id: number): Mood | null
}

/** Lo que no cambia de un rival automático. */
export interface Self {
  readonly player: number
  readonly level: Level
  /** Donde empezó. */
  readonly base: Point
  /** Hacia dónde queda el enemigo más cercano: ahí mira el ejército, y las casas van al otro lado. */
  readonly front: Point
}

/** Cómo están las cosas en el momento de decidir. Solo cuenta lo que ve. */
export interface Camp {
  readonly tick: number
  readonly villagers: readonly number[]
  readonly soldiers: readonly number[]
  /** El explorador, o -1 si no lo tiene. */
  readonly scout: number
  readonly buildings: readonly Building[]
  /** Tropas de otros a la vista. Un explorador no hace daño a nadie, así que no cuenta. */
  readonly foes: readonly number[]
  /** Las que están encima de lo suyo, y lo que suman. */
  readonly intruders: readonly number[]
  readonly danger: number
}

/** Lado de las zonas en las que divide el mapa para explorarlo y para buscar a quien se esconde. */
const ZONE = 14

const total = (cost: readonly number[]) => cost.reduce((sum, amount) => sum + amount, 0)
const SOLDIER = total(UNIT_COST[UNIT_TYPES.indexOf('soldado')]!)
/** Lo que vale cada tipo en una pelea, contado en soldados: sale de lo que cuesta. */
export const WORTH = UNIT_COST.map((cost, type) => (CIVIL[type] ? 0 : total(cost) / SOLDIER))
/** Y lo que valen los edificios que disparan. */
export const FORT: Partial<Record<BuildingType, number>> = { centro: 9, torre: 4 }

export function worthOf({ data }: Units, ids: readonly number[]): number {
  let sum = 0
  for (const id of ids) sum += WORTH[data.Unit.type[id]!]!
  return sum
}

export const gapBetween = (a: Point, b: Point) => Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y))

/** De una lista, las unidades más cercanas a un punto. */
export function nearestTo({ data: { Position } }: Units, ids: readonly number[], { x, y }: Point, count: number): number[] {
  const far = (id: number) => (Position.x[id]! - x) * (Position.x[id]! - x) + (Position.y[id]! - y) * (Position.y[id]! - y)
  return ids
    .map((id) => ({ id, far: far(id) }))
    .sort((a, b) => a.far - b.far || a.id - b.id)
    .slice(0, count)
    .map(({ id }) => id)
}

/** El punto medio de unas unidades. */
export function middleOf({ data: { Position } }: Units, ids: readonly number[]): Point {
  let x = 0
  let y = 0
  for (const id of ids) {
    x += Position.x[id]!
    y += Position.y[id]!
  }
  return { x: x / ids.length, y: y / ids.length }
}

/** La zona del mapa en la que cae un punto. */
export const zoneOf = ({ x, y }: Point) => Math.floor(y / ZONE) * 64 + Math.floor(x / ZONE)

/** El centro de cada zona del mapa a la que se puede llegar desde un punto. */
export function* zonesFrom({ map, ground }: Board, from: Point): Iterable<Point> {
  const region = ground.regionAt(from.x, from.y)
  for (let y = ZONE / 2; y < map.size; y += ZONE) {
    for (let x = ZONE / 2; x < map.size; x += ZONE) if (map.ground[ground.cellAt(x, y)] !== Suelo.Agua && ground.regionAt(x, y) === region) yield { x, y }
  }
}

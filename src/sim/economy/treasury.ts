import { traitsOf, type CivId, type Traits } from '../civs.ts'
import { RESOURCES } from '../map/types.ts'
import { UNIT_TYPES } from '../units.ts'
import { bagOf, START, type Bag } from './rules.ts'

/** Lo que tiene cada bando. */
export interface Player {
  /** Lo que le da su civilización. */
  readonly traits: Traits
  /** Reservas, en el orden de `RESOURCES`. */
  stock: number[]
  /** Edad en la que está; 0 es la primera. */
  age: number
  /** ¿Está pasando de edad? */
  advancing: boolean
  /** Habitantes, contando los que se están entrenando, y sitio que hay para ellos. */
  population: number
  room: number
  /** Las que tiene de cada tipo, en el orden de `UNIT_TYPES`, contando también las que esperan en una cola. */
  count: number[]
  /** Ha tenido un centro urbano: juega de verdad, y sin ninguno queda fuera. */
  seated: boolean
  fallen: boolean
  tally: Tally
}

/** Cuentas de toda la partida. */
export interface Tally {
  /** Unidades entrenadas, perdidas y derribadas. */
  trained: number
  lost: number
  killed: number
  /** Edificios levantados, perdidos y derribados. */
  built: number
  ruined: number
  razed: number
  /** Recursos que han llegado al almacén. */
  gathered: number
}

export const createPlayer = (civ: CivId | null = null): Player => ({
  traits: traitsOf(civ),
  stock: [...bagOf(START.reserva)],
  age: 0,
  advancing: false,
  population: 0,
  room: 0,
  count: UNIT_TYPES.map(() => 0),
  seated: false,
  fallen: false,
  tally: { trained: 0, lost: 0, killed: 0, built: 0, ruined: 0, razed: 0, gathered: 0 },
})

export const canPay = ({ stock }: Pick<Player, 'stock'>, cost: Bag) => cost.every((amount, k) => stock[k]! >= amount)

export function pay({ stock }: Player, cost: Bag): void {
  cost.forEach((amount, k) => (stock[k]! -= amount))
}

export const shareOf = (cost: Bag, share: number): Bag => cost.map((amount) => Math.floor(amount * share))

export function refund({ stock }: Player, cost: Bag): void {
  cost.forEach((amount, k) => (stock[k]! += amount))
}

/** Recursos que faltan para pagar algo. */
export const missing = ({ stock }: Pick<Player, 'stock'>, cost: Bag) => RESOURCES.filter((_, k) => stock[k]! < cost[k]!)

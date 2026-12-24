import { RESOURCES } from '../map/types.ts'
import { bagOf, START, type Bag } from './rules.ts'

/** Lo que tiene cada bando. */
export interface Player {
  /** Reservas, en el orden de `RESOURCES`. */
  stock: number[]
  /** Edad en la que está; 0 es la primera. */
  age: number
  /** ¿Está pasando de edad? */
  advancing: boolean
  /** Habitantes, contando los que se están entrenando, y sitio que hay para ellos. */
  population: number
  room: number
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

export const createPlayer = (): Player => ({
  stock: [...bagOf(START.reserva)],
  age: 0,
  advancing: false,
  population: 0,
  room: 0,
  seated: false,
  fallen: false,
  tally: { trained: 0, lost: 0, killed: 0, built: 0, ruined: 0, razed: 0, gathered: 0 },
})

export const canPay = ({ stock }: Pick<Player, 'stock'>, cost: Bag) => cost.every((amount, k) => stock[k]! >= amount)

export function pay({ stock }: Player, cost: Bag): void {
  cost.forEach((amount, k) => (stock[k]! -= amount))
}

export function refund({ stock }: Player, cost: Bag, share = 1): void {
  cost.forEach((amount, k) => (stock[k]! += Math.floor(amount * share)))
}

/** Recursos que faltan para pagar algo. */
export const missing = ({ stock }: Pick<Player, 'stock'>, cost: Bag) => RESOURCES.filter((_, k) => stock[k]! < cost[k]!)

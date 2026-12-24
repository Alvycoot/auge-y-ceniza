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
}

export const createPlayer = (): Player => ({ stock: [...bagOf(START.reserva)], age: 0, advancing: false, population: 0, room: 0 })

export const canPay = ({ stock }: Pick<Player, 'stock'>, cost: Bag) => cost.every((amount, k) => stock[k]! >= amount)

export function pay({ stock }: Player, cost: Bag): void {
  cost.forEach((amount, k) => (stock[k]! -= amount))
}

export function refund({ stock }: Player, cost: Bag, share = 1): void {
  cost.forEach((amount, k) => (stock[k]! += Math.floor(amount * share)))
}

/** Recursos que faltan para pagar algo. */
export const missing = ({ stock }: Pick<Player, 'stock'>, cost: Bag) => RESOURCES.filter((_, k) => stock[k]! < cost[k]!)

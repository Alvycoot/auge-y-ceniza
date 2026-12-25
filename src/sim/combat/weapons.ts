import { TICKS } from '../ticks.ts'

/** Clases de objetivo: cada arma rinde más o menos según a quién dé. */
export type TargetClass = 'civil' | 'infanteria' | 'caballeria' | 'arqueria' | 'asedio' | 'edificio'
/** Cómo llega el daño: el filo da al momento; lo demás va por el aire. */
export type Blow = 'filo' | 'flecha' | 'piedra'
/** Lo que se resta a cada golpe según cómo llegue. */
export type Armour = Readonly<Record<Blow, number>>

export interface Weapon {
  tipo: Blow
  dano: number
  /** Casillas que llega más allá del propio cuerpo, y desde cuántas como poco. */
  alcance: number
  minimo?: number
  /** Segundos entre dos golpes, y los que pasan desde que empieza el gesto hasta que da. */
  cadencia: number
  golpe?: number
  /** Casillas por segundo de lo que lanza. */
  vuelo?: number
  /** Radio del destrozo al caer. En las que golpean de cerca, hasta dónde llega a los que hay junto al objetivo. */
  area?: number
  /** Lo que lanza de una vez. */
  salva?: number
  /** Por cuánto se multiplica el daño según la clase del objetivo. */
  ventaja: Partial<Record<TargetClass, number>>
}

/** A qué distancia se lanza a por alguien quien pelea de cerca, y cuánto más allá de su alcance quien dispara. */
const ALERT = 7.5
const BEYOND = 2
export const alertOf = ({ tipo, alcance }: Weapon): number => (tipo === 'filo' ? ALERT : alcance + BEYOND)

/** Vida que quita un golpe. Siempre algo, por dura que sea la coraza. */
export const damageOf = ({ tipo, dano, ventaja }: Weapon, target: TargetClass, armour: Armour, share = 1): number => Math.max(1, Math.round(dano * (ventaja[target] ?? 1) * share) - armour[tipo])

export const ticksOf = (seconds: number) => Math.max(1, Math.round(seconds * TICKS))

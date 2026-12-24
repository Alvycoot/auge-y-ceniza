import { damageOf } from '../sim/combat/weapons.ts'
import { UNIT_STATS, UNIT_TYPES, type UnitType } from '../sim/units.ts'

/** Cuánto más de lo normal tiene que doler un arma para que merezca la pena contarlo. */
const NOTABLE = 1.2

export interface Matchup {
  /** Contra quién rinde más. */
  strong: UnitType[]
  /** ¿Es lo suyo derribar edificios? */
  breaker: boolean
  /** Quién rinde más contra él. */
  weak: UnitType[]
}

/** A quién gana y quién le gana a un tipo de tropa, entre las que puede encontrarse enfrente: sale de las armas y de las corazas. */
export function matchupOf(type: UnitType, foes: readonly UnitType[]): Matchup {
  const statsOf = (one: UnitType) => UNIT_STATS[UNIT_TYPES.indexOf(one)]!
  const hurts = (one: UnitType, other: UnitType) => {
    const { arma } = statsOf(one)
    const { clase, defensa } = statsOf(other)
    return arma.dano > 0 && damageOf(arma, clase, defensa) >= arma.dano * NOTABLE
  }
  // Si los dos se hacen más daño del normal, ninguno le gana al otro.
  const beats = (one: UnitType, other: UnitType) => hurts(one, other) && !hurts(other, one)
  return {
    strong: foes.filter((foe) => beats(type, foe)),
    breaker: (statsOf(type).arma.ventaja.edificio ?? 1) >= NOTABLE,
    weak: foes.filter((foe) => beats(foe, type)),
  }
}

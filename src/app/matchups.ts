import { UNIT_STATS, UNIT_TYPES, type UnitType } from '../sim/units.ts'

/** Lo que tiene que multiplicar un arma para que merezca la pena contarlo. */
const NOTABLE = 1.2

export interface Matchup {
  /** Contra quién rinde más. */
  strong: UnitType[]
  /** ¿Es lo suyo derribar edificios? */
  breaker: boolean
  /** Quién rinde más contra él. */
  weak: UnitType[]
}

/** A quién gana y quién le gana a cada tipo de tropa: sale de las ventajas de cada arma. */
export const MATCHUPS = Object.fromEntries(
  UNIT_TYPES.map((type, k): [UnitType, Matchup] => {
    const { arma, clase } = UNIT_STATS[k]!
    const beats = (weapon: typeof arma, target: typeof clase) => (weapon.ventaja[target] ?? 1) >= NOTABLE
    return [
      type,
      {
        strong: UNIT_TYPES.filter((_, n) => beats(arma, UNIT_STATS[n]!.clase)),
        breaker: (arma.ventaja.edificio ?? 1) >= NOTABLE,
        weak: UNIT_TYPES.filter((_, n) => beats(UNIT_STATS[n]!.arma, clase)),
      },
    ]
  }),
) as Record<UnitType, Matchup>

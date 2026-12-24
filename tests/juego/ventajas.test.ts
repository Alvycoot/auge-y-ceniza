import { describe, expect, it } from 'vitest'
import { MATCHUPS } from '../../src/app/matchups.ts'
import { UNIT_TYPES } from '../../src/sim/units.ts'

describe('ventajas que se enseñan', () => {
  it('cada tropa gana a una y pierde con otra', () => {
    expect(MATCHUPS.soldado).toEqual({ strong: ['jinete'], breaker: false, weak: ['arquero'] })
    expect(MATCHUPS.arquero.strong).toEqual(['soldado'])
    expect(MATCHUPS.arquero.weak).toContain('jinete')
    expect(MATCHUPS.jinete.strong).toContain('arquero')
    expect(MATCHUPS.jinete.weak).toContain('soldado')
    expect(MATCHUPS.catapulta.breaker).toBe(true)
  })

  it('lo que una gana, la otra lo pierde', () => {
    for (const a of UNIT_TYPES) for (const b of UNIT_TYPES) expect(MATCHUPS[a].strong.includes(b)).toBe(MATCHUPS[b].weak.includes(a))
  })
})

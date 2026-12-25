import { describe, expect, it } from 'vitest'
import { matchupOf } from '../../src/app/matchups.ts'
import { TICKS } from '../../src/sim/simulation.ts'
import { ARMED, UNIT_STATS, UNIT_TYPES, type UnitType } from '../../src/sim/units.ts'
import { flatMap, simulate, squad } from '../simulacion/ayudas.ts'

const against = (type: UnitType) => matchupOf(type, UNIT_TYPES)

const SIZE = 72
const BUDGET = 1400
const priceOf = (type: UnitType) => Object.values(UNIT_STATS[UNIT_TYPES.indexOf(type)]!.coste).reduce((a, b) => a + b, 0)
/** Las que se pueden encontrar enfrente: ni el explorador ni las carretas pelean. */
const FIGHTERS = UNIT_TYPES.filter((_, k) => ARMED[k])

const crowd = (type: UnitType, budget = BUDGET) => squad(Math.round(budget / priceOf(type)), type)

/** Dos ejércitos se lanzan uno contra otro. ¿Gana el primero? */
function wins(a: UnitType[], b: UnitType[], gap: number): boolean {
  const sim = simulate(flatMap(SIZE, [], [], [{ x: 4, y: 4 }, { x: SIZE - 4, y: SIZE - 4 }]))
  const mid = SIZE / 2
  const line = [a, b].map((army, player) => sim.spawn(player, army, mid + (player ? gap : -gap) / 2, mid))
  for (const [player, units] of line.entries()) sim.order({ kind: 'assault', player, units, x: mid + (player ? -gap : gap) / 2, y: mid })
  const alive = (player: number) => sim.units.all.some((id) => sim.units.data.Unit.player[id] === player)
  while (sim.tick < 120 * TICKS && alive(0) && alive(1)) sim.step()
  return alive(0) && !alive(1)
}

describe('ventajas que se enseñan', () => {
  it('cada tropa gana a una y pierde con otra', () => {
    const base = ['aldeano', 'soldado', 'jinete', 'arquero', 'catapulta'] as const
    expect(matchupOf('soldado', base)).toEqual({ strong: ['jinete'], breaker: false, weak: ['arquero'] })
    expect(matchupOf('arquero', base).strong).toEqual(['soldado'])
    expect(matchupOf('arquero', base).weak).toContain('jinete')
    expect(matchupOf('jinete', base).strong).toContain('arquero')
    expect(matchupOf('jinete', base).weak).toContain('soldado')
    expect(matchupOf('catapulta', base).breaker).toBe(true)
  })

  it('lo que una gana, la otra lo pierde', () => {
    for (const a of UNIT_TYPES) for (const b of UNIT_TYPES) expect(against(a).strong.includes(b)).toBe(against(b).weak.includes(a))
  })

  it('lo que promete la ficha se cumple con ejércitos del mismo precio', { timeout: 60_000 }, () => {
    for (const a of FIGHTERS) {
      for (const b of matchupOf(a, FIGHTERS).strong) {
        const won = [14, -14, 18, -18, 22, -22].filter((gap) => wins(crowd(a), crowd(b), gap))
        expect(won.length, `${a} contra ${b}`).toBeGreaterThanOrEqual(5)
      }
    }
  })

  it('un ejército solo de catapultas pierde contra uno variado, por grande que sea', { timeout: 60_000 }, () => {
    const budget = 3000
    const mixed = [...crowd('soldado', budget / 2), ...crowd('arquero', budget / 4), ...crowd('jinete', budget / 4)]
    const won = [14, -14, 18, -18, 22, -22].filter((gap) => wins(mixed, crowd('catapulta', budget), gap))
    expect(won.length).toBeGreaterThanOrEqual(5)
  })

  it('quien no lleva armas no es fuerte contra nadie', () => {
    for (const type of ['carreta', 'explorador'] as const) {
      expect(against(type).strong, type).toEqual([])
      expect(against(type).breaker, type).toBe(false)
    }
  })

  it('una coraza que para el golpe quita la ventaja', () => {
    // El arquero hace más daño a la infantería, pero el escudo del legionario se lo come.
    expect(against('arquero').strong).toContain('berserker')
    expect(against('arquero').strong).not.toContain('legionario')
  })

  it('solo nombra a las que se puede encontrar enfrente', () => {
    expect(matchupOf('legionario', ['soldado', 'jinete']).strong).toEqual(['soldado'])
    expect(matchupOf('legionario', ['berserker', 'jinete']).strong).toEqual(['berserker'])
    expect(matchupOf('legionario', []).strong).toEqual([])
  })
})

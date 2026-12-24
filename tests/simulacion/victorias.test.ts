import { describe, expect, it } from 'vitest'
import { DIFFICULTIES, LEVELS } from '../../src/sim/ai/levels.ts'
import { TICKS } from '../../src/sim/simulation.ts'
import { finish, start } from './partida-real.ts'

describe('partidas enteras entre rivales automáticos', () => {
  it.each(DIFFICULTIES)('en %s sale a atacar y acaba con quien no se defiende', { timeout: 60_000 }, (level) => {
    const sim = start('acabar', [level, 'nadie'])
    const { minuto } = LEVELS[level].ataque
    let first = 0
    while (sim.winner < 0 && sim.tick < 40 * 60 * TICKS) {
      sim.step()
      if (!first && sim.events.some((event) => event.kind === 'hurt' && event.player === 1)) first = sim.tick / TICKS / 60
    }
    expect(sim.winner).toBe(0)
    expect(first).toBeGreaterThan(minuto * 0.9)
    expect(first).toBeLessThan(minuto + 5)
  })

  it('con varios bandos va acabando con todos', { timeout: 60_000 }, () => {
    const sim = start('varios', ['nadie', 'dificil', 'nadie'])
    expect(finish(sim, 40)).toBe(1)
    expect(sim.economy.players.map(({ fallen }) => fallen)).toEqual([true, false, true])
  })

  it('el difícil gana al fácil', { timeout: 60_000 }, () => {
    expect(finish(start('escala', ['facil', 'dificil']), 40)).toBe(1)
  })
})

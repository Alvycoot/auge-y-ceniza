import type { Difficulty } from '../../src/sim/ai/levels.ts'
import { START } from '../../src/sim/economy/rules.ts'
import { generateMap } from '../../src/sim/map/generate.ts'
import { normalizeSettings } from '../../src/sim/map/settings.ts'
import type { MapType } from '../../src/sim/map/types.ts'
import { InstantPaths, type PathSource } from '../../src/sim/paths/service.ts'
import type { WalkGrid } from '../../src/sim/paths/walk-grid.ts'
import { Simulation, TICKS } from '../../src/sim/simulation.ts'

type Player = Difficulty | 'nadie'

/** Una partida de verdad: un mapa generado y, en cada base, un rival o alguien que no hace nada. */
export function start(semilla: string, players: Player[], paths: (grid: WalkGrid) => PathSource = (grid) => new InstantPaths(grid), tipo: MapType = 'llanura'): Simulation {
  const map = generateMap(normalizeSettings({ semilla, tipo, tamano: 'pequeno', jugadores: players.length }))
  const rivals = Object.fromEntries(players.flatMap((level, player) => (level === 'nadie' ? [] : [[player, level]])))
  const sim = new Simulation(map, paths, { fog: true, rivals })
  for (const { jugador, x, y } of map.bases) {
    sim.found('centro', jugador, x, y)
    sim.spawn(jugador, Array.from({ length: START.aldeanos }, () => 'aldeano'), x + 0.5, y + 4.6)
  }
  sim.begin()
  return sim
}

/** Avanza hasta que gana alguien o pasan esos minutos. */
export function finish(sim: Simulation, minutes: number): number {
  while (sim.winner < 0 && sim.tick < minutes * 60 * TICKS) sim.step()
  return sim.winner
}

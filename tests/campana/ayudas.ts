import type { Difficulty } from '../../src/sim/ai/levels.ts'
import { generateMap } from '../../src/sim/map/generate.ts'
import type { GameMap } from '../../src/sim/map/types.ts'
import { MISSIONS, rivalsOf, type Mission, type MissionId } from '../../src/sim/missions/mission.ts'
import { InstantPaths, type PathSource } from '../../src/sim/paths/service.ts'
import type { WalkGrid } from '../../src/sim/paths/walk-grid.ts'
import { Simulation } from '../../src/sim/simulation.ts'

const maps = new Map<MissionId, GameMap>()

/** Una misión sin empezar. Su mapa solo se genera una vez. */
export function create(id: MissionId, difficulty: Difficulty, paths: (grid: WalkGrid) => PathSource = (grid) => new InstantPaths(grid)): Simulation {
  const { mapa, bandos } = MISSIONS[id]
  const map = maps.get(id) ?? generateMap(mapa)
  maps.set(id, map)
  return new Simulation(map, paths, { fog: true, rivals: rivalsOf({ id, difficulty }), civs: map.bases.map((_, player) => bandos[player]?.civ ?? null), mission: { id, difficulty } })
}

/** Una misión de verdad, recién empezada. */
export function begin(id: MissionId, difficulty: Difficulty, paths?: (grid: WalkGrid) => PathSource): Simulation {
  const sim = create(id, difficulty, paths)
  sim.begin()
  return sim
}

/** Una misión inventada para una prueba. Lo que no se diga queda vacío. */
export function invent(parts: Partial<Mission>): MissionId {
  const id = 'prueba' as MissionId
  MISSIONS[id] = { nombre: 'Prueba', lema: '', resumen: [], final: { dice: 'marcia', texto: '' }, minutos: 1, huella: '', version: 1, bandos: [{ civ: 'romanos' }, { civ: 'vikingos' }], sitios: {}, inicio: [], objetivos: [], sucesos: [], ...parts } as Mission
  return id
}

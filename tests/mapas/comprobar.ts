import { describe, expect, it } from 'vitest'
import { generateMap } from '../../src/sim/map/generate.ts'
import type { MapSettings, MapSizeId, MapType } from '../../src/sim/map/types.ts'
import { problemsOf } from './problemas.ts'

export const EXTREMES: Partial<MapSettings>[] = [
  {},
  { agua: 0, bosques: 0, riqueza: 0 },
  { agua: 100, bosques: 100, riqueza: 100 },
  { agua: 100, bosques: 0, riqueza: 0 },
  { agua: 0, bosques: 100, riqueza: 100 },
]

const SEEDS = ['ceniza', 'auge', '42']

/**
 * Comprueba un tipo de mapa con todos los jugadores y ajustes extremos.
 * Cada combinación de tipo y tamaño va en su archivo para que corran a la vez.
 */
export function checkMaps(tipo: MapType, tamano: MapSizeId) {
  describe(`${tipo}, tamaño ${tamano}`, () => {
    it.each([2, 3, 4])('%i jugadores: bases conectadas y recursos equilibrados', (jugadores) => {
      for (const semilla of SEEDS) {
        for (const extreme of EXTREMES) {
          const settings: MapSettings = { semilla, tipo, tamano, jugadores, agua: 35, bosques: 50, riqueza: 50, ...extreme }
          expect({ settings, problems: problemsOf(generateMap(settings)) }).toEqual({ settings, problems: [] })
        }
      }
    }, 60_000)
  })
}

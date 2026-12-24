import { Color } from 'three/webgpu'
import { describe, expect, it } from 'vitest'
import { weatherAt } from '../../src/app/weather.ts'
import ambientes from '../../src/data/ambientes.json'
import { Daylight } from '../../src/render/daylight.ts'
import type { Ambience } from '../../src/render/terrain.ts'
import { MISSION_IDS, MISSIONS } from '../../src/sim/missions/mission.ts'

const AMBIENCES = Object.values(ambientes) as Ambience[]

describe('amanecer', () => {
  it('toda partida empieza al amanecer y en unos minutos es de día', () => {
    expect(weatherAt(0, null)).toEqual({ dawn: 1, mist: 0 })
    expect(weatherAt(300, null)).toEqual({ dawn: 0, mist: 0 })
    let last = 1
    for (let second = 0; second <= 300; second += 5) {
      const { dawn } = weatherAt(second, null)
      expect(dawn).toBeLessThanOrEqual(last)
      last = dawn
    }
  })

  it('la niebla de una misión no se levanta', () => {
    for (const id of MISSION_IDS) {
      const mission = { id, difficulty: 'normal' } as const
      expect(weatherAt(600, mission).mist).toBe(MISSIONS[id].niebla ?? 0)
      // Con más de esto taparía a las tropas.
      expect(weatherAt(600, mission).mist).toBeLessThanOrEqual(2)
    }
    expect(MISSIONS.martillos.niebla).toBeGreaterThan(1)
  })

  it('en todos los paisajes hay más niebla al amanecer que de día', () => {
    for (const { niebla } of AMBIENCES) {
      expect(niebla.dia).toBeGreaterThanOrEqual(0)
      expect(niebla.alba).toBeGreaterThan(niebla.dia)
      expect(niebla.alba).toBeLessThanOrEqual(1)
    }
  })

  it('el sol sale bajo y acaba con la luz del mapa', () => {
    for (const ambience of AMBIENCES) {
      const light = new Daylight(ambience, 96)
      const { haze, above } = light
      light.set(1)
      const low = light.sun.position.y
      expect(haze.getHexString()).toBe(new Color(ambience.luz.alba.bruma).getHexString())
      light.set(0)
      expect(light.sun.position.y).toBeGreaterThan(low * 1.5)
      expect(light.sun.intensity).toBe(ambience.luz.intensidad)
      // El agua y la bruma guardan estos mismos objetos: no se pueden cambiar por otros.
      expect(light.haze).toBe(haze)
      expect(light.above).toBe(above)
      expect(haze.getHexString()).toBe(new Color(ambience.luz.bruma).getHexString())
      expect(above.getHexString()).toBe(new Color(ambience.luz.cielo).getHexString())
      light.dispose()
    }
  })
})

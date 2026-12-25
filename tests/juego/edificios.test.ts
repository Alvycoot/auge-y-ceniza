import { readFileSync } from 'node:fs'
import { PerspectiveCamera } from 'three/webgpu'
import { describe, expect, it } from 'vitest'
import camara from '../../src/data/camara.json'
import type { BuildingFile, BuildingModel } from '../../src/render/buildings/building-file.ts'
import { BuildingView, type BuildingLook } from '../../src/render/buildings/building-view.ts'
import { Effects } from '../../src/render/effects.ts'
import { TeamColors } from '../../src/render/liveries.ts'
import { unpackLists } from '../../src/render/lists.ts'
import { CIV_IDS } from '../../src/sim/civs.ts'
import { BUILDING_TYPES, BUILDINGS, isWalkable, type BuildingType } from '../../src/sim/economy/rules.ts'

const bytes = readFileSync(new URL('../../public/assets/edificios.bin', import.meta.url))
const file = unpackLists(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer) as BuildingFile

const TYPES = BUILDING_TYPES.filter((type) => !isWalkable(type))
/** Los modelos de cada edificio: de casas hay dos por pueblo. */
const MODELS = CIV_IDS.flatMap((civ) => [...TYPES, 'casa_b'].map((name) => ({ civ, name: `${name}_${civ}`, type: name.replace('_b', '') as BuildingType, model: file.models[`${name}_${civ}`]! })))

/** Lo que mide un modelo, y las máscaras de color que usa en un nivel de detalle. */
function measure({ position, paint, index, levels }: BuildingModel, level: number) {
  const { start, count } = levels[level]!
  const masks = new Set<number>()
  let [reach, low, high] = [0, Infinity, -Infinity]
  for (let k = start; k < start + count; k++) {
    const v = index[k]!
    reach = Math.max(reach, Math.abs(position[v * 3]!), Math.abs(position[v * 3 + 2]!))
    low = Math.min(low, position[v * 3 + 1]!)
    high = Math.max(high, position[v * 3 + 1]!)
    masks.add(Math.round((paint[v * 4 + 3]! / 65535) * 8))
  }
  return { reach, low, high, masks }
}

describe('archivo de edificios', () => {
  it('cada pueblo trae todos los suyos, y no sobra ninguno', () => {
    const needed = [...MODELS.map(({ name }) => name), ...CIV_IDS.map((civ) => `aspas_${civ}`)]
    expect(Object.keys(file.models).toSorted()).toEqual(needed.toSorted())
  })

  it('de lejos se dibujan con menos triángulos', () => {
    for (const { name, model } of MODELS) {
      const [near, far] = model.levels.map(({ count }) => count / 3) as [number, number]
      expect(near, name).toBeLessThan(4500)
      expect(far, name).toBeLessThan(near * 0.75)
      expect(Math.max(...model.index), name).toBeLessThan(model.position.length / 3)
    }
  })

  it('de cerca y de lejos se ven los dos colores del bando', () => {
    for (const { name, model } of MODELS) for (const level of [0, 1]) expect([...measure(model, level).masks], `${name}, detalle ${level}`).toEqual(expect.arrayContaining([8, 2]))
  })

  it('caben en su solar y no se pasan de altos', () => {
    for (const { name, type, model } of MODELS) {
      const { lado, alto } = BUILDINGS[type]
      const { reach, low, high } = measure(model, 0)
      expect(reach, name).toBeLessThan(lado / 2 + 0.3)
      expect(high, name).toBeLessThan(alto + 0.7)
      expect(high, name).toBeGreaterThan(alto * 0.5)
      expect(low, name).toBeLessThanOrEqual(0.05)
    }
  })

  it('las aspas giran sobre su molino y el fuego arde en el centro urbano y en la torre', () => {
    expect(Object.keys(file.hubs).toSorted()).toEqual(CIV_IDS.map((civ) => `molino_${civ}`).toSorted())
    for (const civ of CIV_IDS) {
      const [x, y, z] = file.hubs[`molino_${civ}`]!
      const { reach } = measure(file.models[`aspas_${civ}`]!, 0)
      // Dan la vuelta entera sin rozar el suelo.
      expect(y - reach, civ).toBeGreaterThan(0)
      expect(Math.hypot(x, z), civ).toBeLessThan(BUILDINGS.molino.lado / 2 + 0.3)
      for (const type of ['centro', 'torre'] as const) {
        const fires = file.fires[`${type}_${civ}`]!
        expect(fires.length, `${type}_${civ}`).toBeGreaterThan(0)
        for (const [fx, fy, fz] of fires) {
          expect(Math.max(Math.abs(fx), Math.abs(fz)), `${type}_${civ}`).toBeLessThan(BUILDINGS[type].lado / 2 + 0.1)
          expect(fy, `${type}_${civ}`).toBeLessThan(BUILDINGS[type].alto + 0.5)
        }
      }
    }
  })
})

describe('dibujo de los edificios', () => {
  it('solo hay resplandor si alguna llama sale en la imagen, aunque el edificio se dibuje por su sombra', () => {
    const view = new BuildingView(file, new TeamColors())
    view.dress([{ civ: 'romanos', primary: '#c9302c', secondary: '#edbd2e' }])
    const { lado: side, vida } = BUILDINGS.centro
    const centre: BuildingLook = { id: 1, type: 'centro', player: 0, x: 0, y: 0, side, work: 1, effort: 1, done: true, solid: true, health: vida, strength: vida }
    const camera = new PerspectiveCamera(camara.campoVision, 16 / 9, 1, 400)
    const effects = new Effects()
    /** Qué pasa mirando a tantas casillas al oeste del edificio. */
    const look = (away: number) => {
      const [x, z] = [side / 2 - away, side / 2]
      camera.position.set(x, 30, z + 26)
      camera.lookAt(x, 0, z)
      camera.updateMatrixWorld()
      view.update({ buildings: [centre], ghosts: [], rallies: [], seconds: 0, dt: 0, effects, onBurn() {} }, camera, 1080, () => 0)
      return { drawn: view.group.children.some(({ name, visible }) => visible && name.startsWith('centro')), burning: view.burning }
    }
    const seen = Array.from({ length: 60 }, (_, away) => look(away))
    expect(seen[0]).toEqual({ drawn: true, burning: true })
    expect(seen.filter(({ drawn, burning }) => drawn && !burning).length).toBeGreaterThan(2)
    expect(seen.at(-1)).toEqual({ drawn: false, burning: false })
    view.dispose()
  })
})

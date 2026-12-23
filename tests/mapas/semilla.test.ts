import { afterEach, describe, expect, it, vi } from 'vitest'
import { generateMap } from '../../src/sim/map/generate.ts'
import { DEFAULT_SETTINGS, normalizeSettings, settingsFromQuery, settingsToQuery } from '../../src/sim/map/settings.ts'
import { MAP_TYPES, RESOURCES, type GameMap, type MapSettings } from '../../src/sim/map/types.ts'

const make = (change: Partial<MapSettings> = {}) => generateMap({ ...DEFAULT_SETTINGS, ...change })
const wood = (map: GameMap) => map.nodes.kind.reduce((n, k) => n + (RESOURCES[k] === 'madera' ? 1 : 0), 0)
const total = (map: GameMap, id: string) => map.nodes.kind.reduce((n, k, i) => n + (RESOURCES[k] === id ? map.nodes.amount[i]! : 0), 0)

afterEach(() => vi.restoreAllMocks())

describe('misma semilla, mismo mapa', () => {
  it.each(MAP_TYPES)('%s: repite el mapa casilla a casilla', (tipo) => {
    expect(make({ tipo, jugadores: 3 })).toEqual(make({ tipo, jugadores: 3 }))
  })

  it('otra semilla da otro mapa', () => {
    const codes = ['a', 'b', 'c', '1', '2', 'ceniza', 'Ceniza'].map((semilla) => make({ semilla }).report.fingerprint)
    expect(new Set(codes).size).toBe(codes.length)
  })

  it('no usa el azar ni el reloj del navegador', () => {
    const forbidden = () => {
      throw new Error('fuente de azar prohibida')
    }
    vi.spyOn(Math, 'random').mockImplementation(forbidden)
    vi.spyOn(Date, 'now').mockImplementation(forbidden)
    vi.spyOn(performance, 'now').mockImplementation(forbidden)
    for (const tipo of MAP_TYPES) expect(make({ tipo }).report.fingerprint).toMatch(/^[0-9A-F]{4}-[0-9A-F]{4}$/)
  })
})

describe('los ajustes hacen lo que dicen', () => {
  it.each(MAP_TYPES)('%s: más agua, más bosque y más riqueza', (tipo) => {
    const low = make({ tipo, agua: 0, bosques: 0, riqueza: 0 })
    const mid = make({ tipo })
    const high = make({ tipo, agua: 100, bosques: 100, riqueza: 100 })
    expect(low.report.waterPercent).toBe(0)
    expect(low.hasWater).toBe(false)
    expect(mid.report.waterPercent).toBeGreaterThan(0)
    expect(high.report.waterPercent).toBeGreaterThan(mid.report.waterPercent)
    expect(wood(mid)).toBeGreaterThan(wood(low))
    expect(total(high, 'oro')).toBeGreaterThan(total(low, 'oro'))
    expect(total(high, 'piedra')).toBeGreaterThan(total(low, 'piedra'))
  })

  it('más bosque da más árboles con el mismo terreno', () => {
    expect(wood(make({ tipo: 'bosque', bosques: 90 }))).toBeGreaterThan(wood(make({ tipo: 'bosque', bosques: 30 })) * 1.4)
  })
})

describe('ajustes', () => {
  it('sobreviven al viaje por un enlace', () => {
    const settings: MapSettings = { semilla: 'Río & peña 7', tipo: 'paso', tamano: 'grande', jugadores: 4, agua: 0, bosques: 100, riqueza: 73 }
    expect(settingsFromQuery(settingsToQuery(settings))).toEqual(settings)
  })

  it('corrige los valores imposibles', () => {
    expect(normalizeSettings({ semilla: '   ', tipo: 'luna', tamano: 7, jugadores: 99, agua: -5, bosques: 'x', riqueza: 1e9 })).toEqual({
      ...DEFAULT_SETTINGS,
      jugadores: 4,
      agua: 0,
      riqueza: 100,
    })
    expect(settingsFromQuery('')).toEqual(DEFAULT_SETTINGS)
  })
})

/**
 * Huellas de referencia. Si cambian sin querer, las partidas guardadas y los
 * enlaces compartidos dejarían de dar el mismo mapa. En GitHub se comprueban en
 * Linux, así que también vigilan que el mapa no dependa del equipo.
 * Tras un cambio voluntario del generador: `npx vitest run -u`.
 */
describe('huellas de referencia', () => {
  it.each(MAP_TYPES)('%s', (tipo) => {
    const codes = [2, 3, 4].map((jugadores) => make({ tipo, jugadores, agua: 45, bosques: 60 }).report.fingerprint)
    expect(codes).toMatchSnapshot()
  })
})

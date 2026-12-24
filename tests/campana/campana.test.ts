import { afterEach, describe, expect, it, vi } from 'vitest'
import { addFeat, extrasOf, featOf, isOpen, missionAfter, missionSides, missionsWon, nextMission, normalizeProgress, type Feat, type Progress } from '../../src/app/campaign.ts'
import { ACTION_NAMES } from '../../src/app/keys.ts'
import { loadProgress, saveProgress } from '../../src/app/storage.ts'
import { CIV_IDS, traitsOf } from '../../src/sim/civs.ts'
import { CAMPAIGN, MISSION_IDS, MISSIONS } from '../../src/sim/missions/mission.ts'
import { UNIT_TYPES } from '../../src/sim/units.ts'
import { create } from './ayudas.ts'

afterEach(() => vi.unstubAllGlobals())

const feat = (difficulty: Feat['difficulty'], seconds: number, ...extras: string[]): Feat => ({ difficulty, seconds, extras })
const [first, second, third] = MISSION_IDS as [(typeof MISSION_IDS)[number], (typeof MISSION_IDS)[number], (typeof MISSION_IDS)[number]]

describe('el progreso de la campaña', () => {
  it('cada misión se abre al ganar la anterior, y las ganadas no se cierran', () => {
    expect(MISSION_IDS.map((id) => isOpen({}, id))).toEqual([true, false, false, false, false, false])
    expect(nextMission({})).toBe(first)
    const one: Progress = { [first]: feat('normal', 600) }
    expect(MISSION_IDS.map((id) => isOpen(one, id))).toEqual([true, true, false, false, false, false])
    expect(nextMission(one)).toBe(second)
    expect(isOpen({ [third]: feat('facil', 1) }, third)).toBe(true)
    const all = Object.fromEntries(MISSION_IDS.map((id) => [id, feat('facil', 1)])) as Progress
    expect([nextMission(all), missionsWon(all)]).toEqual([null, 6])
    expect([missionAfter(first), missionAfter(MISSION_IDS.at(-1)!)]).toEqual([second, null])
  })

  it('de cada misión se queda con lo mejor de todas las veces', () => {
    const [a, b] = extrasOf(first).map(({ id }) => id) as [string, string]
    const once = addFeat({}, first, feat('normal', 700, b))
    expect(once[first]).toEqual(feat('normal', 700, b))
    // Más fácil y más despacio, pero con el que faltaba.
    const twice = addFeat(once, first, feat('facil', 900, a))
    expect(twice[first]).toEqual(feat('normal', 700, a, b))
    expect(addFeat(twice, first, feat('dificil', 650))[first]).toEqual(feat('dificil', 650, a, b))
    expect(once[first]!.extras, 'lo de antes no se toca').toEqual([b])
  })

  it('se guarda en el navegador, y lo que no se entienda se descarta', () => {
    const kept = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) })
    expect(loadProgress()).toEqual({})
    const mine = addFeat({}, first, feat('dificil', 512, extrasOf(first)[0]!.id))
    saveProgress(mine)
    expect(loadProgress()).toEqual(mine)
    for (const rubbish of ['nada', '7', '[]', 'null', '{"luna":{"seconds":3}}']) {
      kept.set([...kept.keys()][0]!, rubbish)
      expect(loadProgress(), rubbish).toEqual({})
    }
    expect(normalizeProgress({ [first]: { difficulty: 'imposible', extras: ['inventado', 3], seconds: 'mucho' } })).toEqual({ [first]: feat('facil', 0) })
  })

  it('al ganar se apuntan los secundarios cumplidos', () => {
    const script = create('vado', 'dificil').script!
    const extras = extrasOf('vado').map(({ id }) => id)
    expect(featOf(script, 99)).toEqual(feat('dificil', 99))
    script.goals.get(extras[1]!)!.state = 'hecho'
    expect(featOf(script, 99)).toEqual(feat('dificil', 99, extras[1]!))
  })
})

describe('los bandos de cada misión', () => {
  it.each(MISSION_IDS)('%s: quien juega lleva sus colores, y la Hueste, los suyos', (id) => {
    const { bandos, eligeCiv } = MISSIONS[id]
    const sides = missionSides(id, { civ: 'egipcios', primary: '#2b6cb0', secondary: '#f2f2f2' }, 'vikingos')
    expect(sides).toHaveLength(bandos.length)
    expect(sides[0]).toMatchObject({ civ: eligeCiv ? 'vikingos' : bandos[0]!.civ, primary: '#2b6cb0', secondary: '#f2f2f2' })
    expect(sides[1]).toMatchObject({ civ: bandos[1]!.civ, ...CAMPAIGN.hueste })
    // Sin nada elegido también tiene que salir algo que se distinga de la ceniza.
    for (const civ of CIV_IDS) expect(missionSides(id, undefined, civ)[1]).toMatchObject(CAMPAIGN.hueste)
  })

  it('se sabe qué tropas les da la misión, para tenerlas preparadas', () => {
    expect(missionSides('paso')[0]!.gifts).toContain('carreta')
    for (const id of MISSION_IDS) {
      const { units } = create(id, 'dificil')
      const sides = missionSides(id)
      for (const one of units.all) {
        const [player, type] = [units.data.Unit.player[one]!, UNIT_TYPES[units.data.Unit.type[one]!]!]
        const own = Object.values(traitsOf(sides[player]!.civ).trains).flat().map((k) => UNIT_TYPES[k])
        expect([...own, ...sides[player]!.gifts!, 'aldeano'], id).toContain(type)
      }
    }
  })
})

describe('los textos', () => {
  it('solo nombran teclas que existen', () => {
    for (const { objetivos, inicio, sucesos, resumen, final } of Object.values(MISSIONS)) {
      const lines = [...inicio, ...sucesos.flatMap(({ hacer }) => hacer)].flatMap((deed) => ('dice' in deed ? [deed.texto] : []))
      for (const text of [...lines, ...objetivos.map(({ ayuda = '' }) => ayuda)]) for (const [, key] of text.matchAll(/\{(\w*)\}/g)) expect(Object.keys(ACTION_NAMES)).toContain(key)
      // Los que se leen fuera de la partida no las cambian por nada.
      for (const text of [...resumen, final.texto, ...objetivos.map(({ texto }) => texto)]) expect(text).not.toContain('{')
    }
  })
})

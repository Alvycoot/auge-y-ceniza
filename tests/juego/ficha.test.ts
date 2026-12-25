import { describe, expect, it } from 'vitest'
import { Match } from '../../src/app/match.ts'
import { figuresOf, figuresOfBuilding, lifeOf } from '../../src/app/sheet.ts'
import { PLAYER, resolveSides } from '../../src/app/sides.ts'
import { loadsOf, villagerText, workOf } from '../../src/app/work.ts'
import { traitsOf } from '../../src/sim/civs.ts'
import { damageOf } from '../../src/sim/combat/weapons.ts'
import { BUILDING_TYPES, BUILDINGS, LOAD, type BuildingType } from '../../src/sim/economy/rules.ts'
import { generateMap } from '../../src/sim/map/generate.ts'
import { normalizeSettings } from '../../src/sim/map/settings.ts'
import { RESOURCES, type ResourceId } from '../../src/sim/map/types.ts'
import { InstantPaths } from '../../src/sim/paths/service.ts'
import { UNIT_STATS, UNIT_TYPES, type UnitType } from '../../src/sim/units.ts'

type Civ = Parameters<typeof traitsOf>[0]
const sheet = (type: UnitType, civ: Civ = null) => figuresOf(traitsOf(civ), UNIT_TYPES.indexOf(type))
const value = (type: UnitType, id: string, civ?: Civ) => sheet(type, civ).find((figure) => figure.id === id)?.value

describe('cifras de una tropa', () => {
  it('salen de sus datos, escritas para leerlas', () => {
    expect(sheet('soldado').map(({ name, value: shown }) => [name, shown])).toEqual([
      ['Ataque', '7'],
      ['Cadencia', '1,3 s'],
      ['Alcance', 'cerca'],
      ['Armadura', '1'],
      ['Ante flechas', '0'],
      ['Velocidad', '2,2'],
      ['Visión', '8'],
    ])
    expect(value('arquero', 'alcance')).toBe('6,5')
    expect(value('catapulta', 'alcance'), 'tan cerca no puede darle').toBe('4 a 10')
  })

  it('quien no pelea no tiene cifras de ataque', () => {
    expect(sheet('carreta').map(({ id }) => id)).toEqual(['armadura', 'flechas', 'velocidad', 'vision'])
    expect(value('aldeano', 'ataque'), 'un aldeano sí se defiende').toBe('3')
  })

  it('cuentan las ventajas de su civilización y dicen cuál es', () => {
    const boosts = (type: UnitType, civ: Civ) => sheet(type, civ).flatMap(({ id, value: shown, boost }) => (boost ? [[id, shown, boost]] : []))
    expect(boosts('soldado', 'romanos')).toEqual([['flechas', '1', 'Escudos en alto']])
    expect(boosts('arquero', 'egipcios')).toEqual([['alcance', '7,5', 'Arcos largos']])
    expect(boosts('jinete', 'romanos')).toEqual([])
    expect(boosts('arquero', 'vikingos')).toEqual([])
    for (const type of UNIT_TYPES) expect(boosts(type, null)).toEqual([])
  })

  it('el ataque explica lo que quita de verdad a cada uno', () => {
    const bare = { filo: 0, flecha: 0, piedra: 0 }
    const names = { civil: 'los aldeanos', infanteria: 'la infantería', caballeria: 'la caballería', arqueria: 'los arqueros', asedio: 'las catapultas' }
    for (const [k, { arma }] of UNIT_STATS.entries()) {
      if (arma.dano === 0) continue
      const { means } = sheet(UNIT_TYPES[k]!)[0]!
      for (const [target, name] of Object.entries(names) as [keyof typeof names, string][]) {
        const hit = damageOf(arma, target, bare)
        if (hit === arma.dano) expect(means).not.toContain(name)
        else expect(means).toContain(`${name} (${hit})`)
      }
    }
  })
})

describe('cifras de un edificio', () => {
  const rows = (type: BuildingType) => figuresOfBuilding(type).map(({ name, value: shown }) => [name, shown])

  it('las de los que disparan son como las de una tropa, con las flechas que lanzan de una vez y sin velocidad', () => {
    expect(rows('torre')).toEqual([
      ['Ataque', '7'],
      ['Disparo', '2 flechas'],
      ['Cadencia', '1,75 s'],
      ['Alcance', '8,5'],
      ['Armadura', '5'],
      ['Ante flechas', '20'],
      ['Visión', '12'],
    ])
    expect(rows('centro').slice(0, 4)).toEqual([
      ['Ataque', '6'],
      ['Disparo', '4 flechas'],
      ['Cadencia', '2,25 s'],
      ['Alcance', '7,5'],
    ])
  })

  it('los demás no tienen', () => {
    for (const type of BUILDING_TYPES) {
      const { arma } = BUILDINGS[type]
      expect(rows(type).length > 0, type).toBe(arma !== undefined)
      // El texto habla de flechas: si algún día un edificio lanza otra cosa, hay que cambiarlo.
      if (arma) expect(arma.tipo, type).toBe('flecha')
    }
  })
})

const map = generateMap(normalizeSettings({ semilla: 'pruebas', tipo: 'llanura', tamano: 'pequeno', jugadores: 2 }))
const free = { primary: null, secondary: null }
const sides = resolveSides([{ civ: 'romanos', ...free }, { civ: 'vikingos', ...free }], 2, 'pruebas')

describe('vida y carga', () => {
  const start = () => new Match(map, (grid) => new InstantPaths(grid), { sides })
  const mine = (match: Match) => match.units.all.filter(match.isMine)
  /** Deja pasar el tiempo hasta que ocurra algo. */
  function until(match: Match, happens: () => boolean, seconds = 60): void {
    for (let k = 0; k < seconds * 60 && !happens(); k++) match.advance(1 / 60)
    expect(happens()).toBe(true)
  }
  /** Manda a unos aldeanos al recurso de un tipo que tengan más cerca. */
  function send(match: Match, ids: readonly number[], id: ResourceId): void {
    const { nodes, base } = match
    const far = (k: number) => Math.hypot(nodes.x[k]! - base!.x, nodes.y[k]! - base!.y)
    const best = [...nodes.kind.keys()].filter((k) => nodes.kind[k] === RESOURCES.indexOf(id)).reduce((a, b) => (far(b) < far(a) ? b : a))
    match.selection.set(ids)
    match.command({ kind: 'node', id: best }, 0, 0)
    match.advance(0.1)
  }

  it('la vida de varias se suma, con la que les queda y la que tendrían enteras', () => {
    const match = start()
    const [soldier, rider] = match.simulation.spawn(PLAYER, ['soldado', 'jinete'], match.base!.x, match.base!.y + 8)
    match.units.data.Health.now[soldier!] = 41
    expect(lifeOf(match.units, [soldier!])).toEqual({ now: 41, whole: 60 })
    expect(lifeOf(match.units, [soldier!, rider!])).toEqual({ now: 41 + 95, whole: 60 + 95 })
  })

  it('de un aldeano se sabe qué hace, qué lleva y cuánto le cabe', () => {
    const match = start()
    const [one] = mine(match)
    const { load } = match.units.data.Job
    expect(villagerText(match, one!)).toBe('Sin trabajo')
    expect(loadsOf(match, [one!]), 'vacío, pero se ve lo que le cabe').toEqual([{ kind: -1, load: 0, room: LOAD }])
    send(match, [one!], 'madera')
    expect(villagerText(match, one!)).toBe(`Recoge madera: 0 / ${LOAD}`)
    until(match, () => load[one!] === 4)
    expect(villagerText(match, one!)).toBe(`Recoge madera: 4 / ${LOAD}`)
    expect(loadsOf(match, [one!])).toEqual([{ kind: 1, load: 4, room: LOAD }])
    until(match, () => load[one!] === LOAD && match.units.data.Job.home[one!] !== 0)
    expect(villagerText(match, one!)).toBe(`Va a guardar madera: ${LOAD} / ${LOAD}`)
  })

  it('si cambia de tarea con algo encima, se dice lo que hace y lo que lleva', () => {
    const match = start()
    const [one] = mine(match)
    const { load } = match.units.data.Job
    send(match, [one!], 'madera')
    until(match, () => load[one!] === 3)
    const { x, y } = match.base!
    const spot = [6, 7, 8, 9].flatMap((r) => [-r, r].map((dy) => ({ x, y: y + dy }))).find((at) => match.economy.site(PLAYER, 'casa', at.x, at.y).problem === null)!
    expect(match.build('casa', spot.x, spot.y, false)).toBe(true)
    match.advance(0.1)
    expect(workOf(match, one!)).toBe('Construye: casa')
    expect(villagerText(match, one!)).toBe(`Construye: casa. Lleva madera: 3 / ${LOAD}`)
    expect(loadsOf(match, [one!])).toEqual([{ kind: 1, load: 3, room: LOAD }])
  })

  it('lo que llevan entre varios se suma por recursos, sin contar a quien no lleva nada', () => {
    const match = start()
    const [a, b, c, d] = mine(match)
    const { load } = match.units.data.Job
    send(match, [a!, b!], 'madera')
    send(match, [c!], 'comida')
    until(match, () => load[a!]! > 1 && load[b!]! > 1 && load[c!]! > 1)
    expect(loadsOf(match, [a!, b!, c!, d!])).toEqual([
      { kind: 0, load: load[c!], room: LOAD },
      { kind: 1, load: load[a!]! + load[b!]!, room: 2 * LOAD },
    ])
  })
})

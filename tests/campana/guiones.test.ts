import { describe, expect, it } from 'vitest'
import { ACTION_NAMES } from '../../src/app/keys.ts'
import { DIFFICULTIES } from '../../src/sim/ai/levels.ts'
import { BUILDINGS } from '../../src/sim/economy/rules.ts'
import { generateMap } from '../../src/sim/map/generate.ts'
import { normalizeSettings } from '../../src/sim/map/settings.ts'
import { amountAt, CAMPAIGN, CHARACTERS, MISSION_IDS, MISSIONS, type Amount, type Deed, type Duty, type Mission, type MissionId, type Spot, type When } from '../../src/sim/missions/mission.ts'
import { UNIT_STATS, UNIT_TYPES, type UnitType } from '../../src/sim/units.ts'
import { begin } from './ayudas.ts'

const MAPS = Object.fromEntries(MISSION_IDS.map((id) => [id, generateMap(MISSIONS[id].mapa)])) as Record<MissionId, ReturnType<typeof generateMap>>

const listOf = <T>(value: T | readonly T[] | undefined): readonly T[] => (value === undefined ? [] : Array.isArray(value) ? (value as readonly T[]) : [value as T])

/** Todo lo que hace una misión: al empezar y en sus sucesos. */
const deedsOf = ({ inicio, sucesos }: Mission): readonly Deed[] => [...inicio, ...sucesos.flatMap(({ hacer }) => hacer)]

/** Todas las condiciones, también las que van dentro de otras. */
function whensOf({ objetivos, sucesos }: Mission): When[] {
  const inside = (when: When): When[] => [when, ...(when.no ? inside(when.no) : []), ...(when.alguna ?? []).flatMap(inside)]
  return [...objetivos.flatMap(({ hecho, falla }) => [hecho, falla]), ...sucesos.map(({ cuando }) => cuando)].flatMap((when) => (when ? inside(when) : []))
}

const dutiesOf = (mission: Mission): Duty[] => deedsOf(mission).flatMap((deed) => ('orden' in deed && deed.orden ? [deed.orden] : []))

/** Sitios a los que tiene que poder llegar andando alguien. */
const goalsOf = (mission: Mission): Spot[] => [
  ...dutiesOf(mission).flatMap((duty) => ('ataca' in duty ? [duty.ataca, ...(duty.por ?? [])] : 'va' in duty ? [duty.va] : 'ronda' in duty ? duty.ronda : [])),
  ...deedsOf(mission).flatMap((deed) => ('salen' in deed ? [deed.en] : [])),
  ...whensOf(mission).flatMap(({ llega }) => (llega ? [llega.a] : [])),
]

/** Todos los sitios que menciona. */
const spotsOf = (mission: Mission): Spot[] => [
  ...goalsOf(mission),
  ...deedsOf(mission).flatMap((deed) => ('pon' in deed ? [deed.en] : 'descubre' in deed ? [deed.descubre] : 'salen' in deed && deed.hacia ? [deed.hacia] : 'dice' in deed && deed.mira ? [deed.mira] : [])),
  ...mission.objetivos.flatMap(({ marca }) => (marca ? [marca] : [])),
]

const groupsOf = (mission: Mission) => new Set(deedsOf(mission).flatMap((deed) => ('grupo' in deed && deed.grupo ? [deed.grupo] : [])))

function placeOf(id: MissionId, spot: Spot): { x: number; y: number } {
  if (typeof spot === 'string') {
    const site = MISSIONS[id].sitios[spot]
    if (site) return { x: site[0]!, y: site[1]! }
    const base = MAPS[id].bases.find(({ jugador }) => spot === `base${jugador}`)
    if (!base) throw new Error(`${id} no tiene el sitio «${spot}»`)
    return base
  }
  const [first, ...rest] = spot
  if (typeof first === 'number') return { x: first, y: Number(rest[0]) }
  const { x, y } = placeOf(id, first!)
  return { x: x + Number(rest[0]), y: y + Number(rest[1]) }
}

/** Casillas a las que se llega andando desde donde empieza quien juega, con todo ya colocado. */
function reachable(id: MissionId): (x: number, y: number) => boolean {
  const { grid, map } = begin(id, 'normal')
  const { size, blocked } = grid
  const seen = new Uint8Array(size * size)
  const start = MISSIONS[id].inicio.find((deed) => 'salen' in deed && !deed.bando) as Extract<Deed, { salen: unknown }>
  const { x, y } = placeOf(id, start.en)
  const open = [Math.floor(y) * map.size + Math.floor(x)]
  for (let cell = open.pop(); cell !== undefined; cell = open.pop()) {
    if (blocked[cell] || seen[cell]) continue
    seen[cell] = 1
    if (cell % size > 0) open.push(cell - 1)
    if (cell % size < size - 1) open.push(cell + 1)
    if (cell >= size) open.push(cell - size)
    if (cell < size * (size - 1)) open.push(cell + size)
  }
  return (tx, ty) => seen[Math.floor(ty) * size + Math.floor(tx)] === 1
}

describe('campaña', () => {
  it('son seis misiones, cada una con su mapa', () => {
    expect(MISSION_IDS).toHaveLength(6)
    expect(new Set(MISSION_IDS.map((id) => MISSIONS[id].mapa.semilla)).size).toBe(6)
    expect(new Set(MISSION_IDS.map((id) => MISSIONS[id].nombre)).size).toBe(6)
    expect(CAMPAIGN.nombre.length).toBeGreaterThan(3)
  })

  it('se juega con las tres civilizaciones', () => {
    expect(new Set(MISSION_IDS.map((id) => MISSIONS[id].bandos[0]!.civ)).size).toBe(3)
  })
})

describe.each(MISSION_IDS)('misión %s', (id) => {
  const mission = MISSIONS[id]
  const deeds = deedsOf(mission)
  const whens = whensOf(mission)
  const goals = new Set(mission.objetivos.map((one) => one.id))
  const happenings = new Set(mission.sucesos.map((one) => one.id))
  const groups = groupsOf(mission)

  it('su mapa es el mismo que cuando se escribió', () => {
    expect(normalizeSettings(mission.mapa)).toEqual(mission.mapa)
    expect(MAPS[id].report.fingerprint).toBe(mission.huella)
    expect(mission.bandos.length).toBeLessThanOrEqual(MAPS[id].bases.length)
  })

  it('no repite nombres ni menciona nada que no exista', () => {
    expect(goals.size).toBe(mission.objetivos.length)
    expect(happenings.size).toBe(mission.sucesos.length)
    // Comparten el recuerdo de cuándo pasó cada cosa.
    expect([...goals].filter((name) => happenings.has(name))).toEqual([])
    const known = new Set([...goals, ...happenings])
    for (const { tras } of [...mission.objetivos.map(({ tras: after }) => ({ tras: after && [after] })), ...whens]) if (tras) expect(known, tras[0]).toContain(tras[0])
    for (const { hecho, fallado, acabado, caen, ve, llega } of whens) {
      for (const name of [...listOf(hecho), ...listOf(fallado)]) expect(goals, name).toContain(name)
      for (const name of [...listOf(acabado), ...Object.keys(caen ?? {}), ...listOf(ve), ...listOf(llega?.quien)]) expect(groups, name).toContain(name)
    }
    for (const deed of deeds) {
      if ('objetivo' in deed) expect(goals).toContain(deed.objetivo)
      if ('manda' in deed) expect(groups).toContain(deed.manda)
      if ('para' in deed) expect(groups).toContain(deed.para)
      if ('entrega' in deed) expect(groups).toContain(deed.entrega)
      if ('dice' in deed) expect(Object.keys(CHARACTERS)).toContain(deed.dice)
      if ('bando' in deed) expect(mission.bandos[deed.bando!], JSON.stringify(deed)).toBeDefined()
      if ('salen' in deed) for (const type of Object.keys(deed.salen)) expect(UNIT_TYPES).toContain(type)
      if ('pon' in deed) expect(Object.keys(BUILDINGS)).toContain(deed.pon)
    }
    expect(Object.keys(CHARACTERS)).toContain(mission.final.dice)
  })

  it('todos los objetivos se llegan a ver y se pueden cumplir', () => {
    const shown = new Set(deeds.flatMap((deed) => ('objetivo' in deed ? [deed.objetivo] : [])))
    for (const { id: name, oculto, hecho, falla, aguanta, antes, alFinal, secundario, derrota } of mission.objetivos) {
      expect(!oculto || shown.has(name), `${name} no se enseña nunca`).toBe(true)
      expect(Boolean(hecho || aguanta || alFinal), `${name} no se cumple nunca`).toBe(true)
      expect(Boolean(alFinal), `${name}: lo que se cumple al final es no fallar`).toBe(Boolean(falla) && !hecho)
      if (!secundario && (falla || antes)) expect(derrota, `${name} hace perder sin decir por qué`).toBeTruthy()
    }
    expect(mission.objetivos.some(({ secundario }) => !secundario)).toBe(true)
    expect(mission.objetivos.some(({ secundario }) => secundario)).toBe(true)
  })

  it('en difícil nunca es más fácil', () => {
    const order = (amount: Amount, up: boolean, what: string) => {
      if (typeof amount !== 'number') expect(amount, what).toHaveLength(DIFFICULTIES.length)
      const values = DIFFICULTIES.map((difficulty) => amountAt(amount, difficulty))
      expect(values, what).toEqual(values.toSorted((a, b) => (up ? a - b : b - a)))
      for (const value of values) expect(Number.isInteger(value) && value >= 0, what).toBe(true)
    }
    for (const deed of deeds) {
      if ('salen' in deed) for (const [type, amount] of Object.entries(deed.salen)) order(amount, Boolean(deed.bando), `${deed.grupo ?? 'sin nombre'}: ${type}`)
      if ('pon' in deed && deed.cuantos) order(deed.cuantos, Boolean(deed.bando), `${deed.grupo ?? 'sin nombre'}: ${deed.pon}`)
      if ('para' in deed) order(deed.segundos, true, deed.para)
      if ('da' in deed) for (const [kind, amount] of Object.entries(deed.da)) order(amount, false, kind)
    }
    for (const { id: name, antes, aguanta } of mission.objetivos) {
      if (antes) order(antes, false, name)
      if (aguanta) order(aguanta, true, name)
    }
    for (const [side, { edad, reserva }] of mission.bandos.entries()) {
      if (edad) order(edad, side > 0, `edad del bando ${side}`)
      for (const [kind, amount] of Object.entries(reserva ?? {})) order(amount, side > 0, `${kind} del bando ${side}`)
    }
    for (const { rival } of mission.bandos) if (rival) expect(rival.map((level) => DIFFICULTIES.indexOf(level))).toEqual(rival.map((level) => DIFFICULTIES.indexOf(level)).toSorted())
  })

  it('los textos caben, están bien escritos y nombran teclas que existen', () => {
    const texts: [string, number][] = [
      [mission.nombre, 32],
      [mission.lema, 80],
      ...mission.resumen.map((text): [string, number] => [text, 330]),
      [mission.final.texto, 330],
      ...deeds.flatMap((deed): [string, number][] => ('dice' in deed ? [[deed.texto, 190]] : [])),
      ...mission.objetivos.flatMap(({ texto, ayuda, derrota }): [string, number][] => [[texto, 62], [ayuda ?? 'Nada', 210], [derrota ?? 'Nada', 90]]),
    ]
    for (const [text, most] of texts) {
      expect(text.length, text).toBeLessThanOrEqual(most)
      expect(text).toBe(text.trim())
      expect(text, text).toMatch(/^[¡¿«A-ZÁÉÍÓÚÑ]/)
      expect(text).not.toMatch(/ {2}|"|\.\.\./)
      for (const [, key] of text.matchAll(/\{(\w+)\}/g)) expect(Object.keys(ACTION_NAMES), text).toContain(key)
      expect(text.replace(/\{\w+\}/g, '')).not.toMatch(/[{}]/)
    }
    for (const { texto } of mission.objetivos) expect(texto).not.toMatch(/\.$/)
  })

  it('los sitios existen y se puede llegar a ellos', () => {
    const { size } = MAPS[id]
    const reach = reachable(id)
    for (const spot of spotsOf(mission)) {
      if (typeof spot === 'string' && groups.has(spot) && !mission.sitios[spot]) continue
      const { x, y } = placeOf(id, spot)
      expect(x >= 1 && y >= 1 && x < size - 1 && y < size - 1, JSON.stringify(spot)).toBe(true)
    }
    for (const spot of goalsOf(mission)) {
      const { x, y } = placeOf(id, spot)
      // Un sitio puede estar ocupado por un edificio: entonces basta con llegar a su lado.
      const near = [-3, -2, -1, 0, 1, 2, 3].some((dy) => [-3, -2, -1, 0, 1, 2, 3].some((dx) => reach(x + dx, y + dy)))
      expect(near, `no se llega a ${JSON.stringify(spot)}`).toBe(true)
    }
    const used = new Set(spotsOf(mission).map((spot) => (typeof spot === 'string' ? spot : spot[0])))
    expect(Object.keys(mission.sitios).filter((name) => !used.has(name))).toEqual([])
  })

  it.each(DIFFICULTIES)('en %s, todo lo del principio cabe en su sitio', (difficulty) => {
    const sim = begin(id, difficulty)
    const reach = reachable(id)
    const { Unit, Position } = sim.units.data
    const starting = mission.inicio.flatMap((deed) => ('salen' in deed ? [deed] : []))
    const wanted = starting.flatMap(({ salen }) => Object.values(salen)).reduce<number>((sum, amount) => sum + amountAt(amount, difficulty), 0)
    expect(sim.units.all).toHaveLength(wanted)
    for (const unit of sim.units.all) expect(reach(Position.x[unit]!, Position.y[unit]!), `${UNIT_TYPES[Unit.type[unit]!]} encerrado en ${Position.x[unit]}, ${Position.y[unit]}`).toBe(true)
    // Ni unos encima de otros, ni desperdigados.
    for (const a of sim.units.all) {
      for (const b of sim.units.all) {
        if (b <= a) continue
        const gap = Math.hypot(Position.x[a]! - Position.x[b]!, Position.y[a]! - Position.y[b]!)
        expect(gap, `${UNIT_TYPES[Unit.type[a]!]} y ${UNIT_TYPES[Unit.type[b]!]} en ${Position.x[a]}, ${Position.y[a]}`).toBeGreaterThan(Unit.radius[a]! + Unit.radius[b]! - 0.05)
      }
    }
    const placed = [...sim.economy.buildings.all]
    const asked = mission.inicio.flatMap((deed) => ('pon' in deed ? Array.from({ length: amountAt(deed.cuantos ?? 1, difficulty) }, () => deed) : []))
    expect(placed).toHaveLength(asked.length)
    for (const [k, { pon, en }] of asked.entries()) {
      const { type, x, y, side, done } = placed[k]!
      expect(type).toBe(pon)
      expect(done).toBe(true)
      const spot = placeOf(id, en)
      expect(Math.hypot(x + side / 2 - spot.x - 0.5, y + side / 2 - spot.y - 0.5), `${pon} en ${JSON.stringify(en)}, puesto en ${x}, ${y}`).toBeLessThan(4)
    }
  })

  it('quien juega solo tiene lo que le toca a su edad', () => {
    const [side] = mission.bandos
    const { inicio } = mission
    for (const deed of inicio) {
      // El primer centro urbano es de todos, y puede quedar en pie alguna torre vieja.
      if ('pon' in deed && !deed.bando && deed.pon !== 'centro' && deed.pon !== 'torre') expect(BUILDINGS[deed.pon].edad, deed.pon).toBeLessThanOrEqual(amountAt(side!.edad ?? 0, 'facil'))
      if ('salen' in deed && !deed.bando) for (const type of Object.keys(deed.salen) as UnitType[]) expect(UNIT_STATS[UNIT_TYPES.indexOf(type)]!.civilizacion ?? side!.civ, type).toBe(side!.civ)
    }
  })
})

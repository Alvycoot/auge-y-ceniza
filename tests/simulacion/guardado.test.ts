import { describe, expect, it } from 'vitest'
import type { CivId } from '../../src/sim/civs.ts'
import { START } from '../../src/sim/economy/rules.ts'
import { generateMap } from '../../src/sim/map/generate.ts'
import { normalizeSettings } from '../../src/sim/map/settings.ts'
import type { GameMap } from '../../src/sim/map/types.ts'
import { InstantPaths, type PathSource } from '../../src/sim/paths/service.ts'
import type { WalkGrid } from '../../src/sim/paths/walk-grid.ts'
import { Simulation, TICKS, type Rules } from '../../src/sim/simulation.ts'
import { MAX_UNITS } from '../../src/sim/units.ts'
import { run, SlowPaths } from './ayudas.ts'

const CIVS: CivId[] = ['romanos', 'vikingos', 'egipcios']
const RULES: Rules = { fog: true, rivals: { 0: 'dificil', 1: 'normal', 2: 'dificil' }, civs: CIVS }
const instant = (grid: WalkGrid): PathSource => new InstantPaths(grid)

const mapOf = (semilla: string): GameMap => generateMap(normalizeSettings({ semilla, tipo: 'bosque', tamano: 'pequeno', jugadores: 3 }))

/** Tres rivales automáticos, cada uno con su civilización. */
function begin(map: GameMap, paths = instant): Simulation {
  const sim = new Simulation(map, paths, RULES)
  for (const { jugador, x, y } of map.bases) {
    sim.found('centro', jugador, x, y)
    sim.spawn(jugador, Array.from({ length: START.aldeanos }, () => 'aldeano'), x + 0.5, y + 4.6)
  }
  sim.begin()
  return sim
}

function reload(sim: Simulation, paths = instant, saved = sim.save()): Simulation {
  const copy = new Simulation(sim.map, paths, RULES)
  copy.load(saved)
  return copy
}

/** Se calcula en cada paso, o es de otra pieza que ya se compara aparte. */
const WORKING = new Set(
  [
    'nextX nextY moving steer pushed walled cramped cellStart cellOf sorted pairs pairCount',
    'count first next besieger crowd hurt hurtBy hurtFrom wounded shaken to from',
    'camp purse sources busy started version events',
    // Las rutas ya contestadas esperan en otro sitio, y las zonas pueden llevar otros números.
    'source paths early regions stale world numbers',
  ].flatMap((names) => names.split(' ')),
)

/** Compara dos partidas por dentro, campo a campo y también los privados. Devuelve dónde se diferencian. */
function differences(a: unknown, b: unknown, alive: readonly number[], path = '', seen = new Set<unknown>()): string[] {
  if (Object.is(a, b) || typeof a === 'function') return []
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return [`${path}: ${String(a)} y ${String(b)}`]
  if (seen.has(a)) return []
  seen.add(a)
  if (ArrayBuffer.isView(a)) {
    const [one, other] = [a as Uint8Array, b as Uint8Array]
    const places = one.length === MAX_UNITS ? alive : one.keys()
    for (const k of places) if (!Object.is(one[k], other[k])) return [`${path}[${k}]: ${one[k]} y ${other[k]}`]
    return one.length === other.length ? [] : [`${path}: ${one.length} y ${other.length} valores`]
  }
  if (a instanceof Map || a instanceof Set) return differences([...a], [...(b as Set<unknown>)], alive, path, seen)
  const names = new Set([...Object.keys(a), ...Object.keys(b)])
  const own = !Array.isArray(a) && Object.getPrototypeOf(a) !== Object.prototype
  return [...names].flatMap((name) => (own && WORKING.has(name) && !(path.endsWith('warband') && name === 'next') ? [] : differences(a[name as never], b[name as never], alive, `${path}.${name}`, seen)))
}

const compare = (a: Simulation, b: Simulation) => {
  expect(b.units.all).toEqual(a.units.all)
  return differences(a, b, a.units.all)
}

/** ¿Hay en las dos los mismos grupos de casillas comunicadas, aunque se llamen de otra forma? */
function sameRegions(a: Simulation, b: Simulation): boolean {
  const ground = (sim: Simulation) => (sim as unknown as { ground: { regionOf(cell: number): number } }).ground
  const names = new Map<number, number>()
  const back = new Map<number, number>()
  for (let cell = 0; cell < a.grid.blocked.length; cell++) {
    const [one, other] = [ground(a).regionOf(cell), ground(b).regionOf(cell)]
    if ((names.get(one) ?? other) !== other || (back.get(other) ?? one) !== one) return false
    names.set(one, other)
    back.set(other, one)
  }
  return true
}

describe('guardar una partida', () => {
  it('al recuperarla sigue paso a paso igual que si no se hubiera parado', { timeout: 120_000 }, () => {
    const original = begin(mapOf('guardada'))
    const seen = { units: 0, shots: 0, fields: 0, attacks: 0 }
    for (const minute of [1, 6, 11, 14]) {
      run(original, minute * 60 - original.tick / TICKS)
      const saved = original.save()
      const copy = reload(original, instant, saved)
      expect(compare(original, copy), `minuto ${minute}, recién cargada`).toEqual([])
      expect(sameRegions(original, copy)).toBe(true)
      seen.units = Math.max(seen.units, saved.units.ids.length)
      seen.shots += saved.combat.shots.length
      seen.fields += saved.routes.routes.filter(({ query }) => query.kind === 'field').length
      seen.attacks += saved.rivals.filter(({ warband }) => warband.phase === 'atacar').length
      for (let second = 0; second < 30; second++) {
        run(original, 1)
        run(copy, 1)
        expect(copy.hash(), `minuto ${minute} y ${second + 1} segundos`).toBe(original.hash())
      }
      expect(compare(original, copy), `minuto ${minute}, 30 segundos después`).toEqual([])
    }
    // La prueba solo vale si había de todo que guardar.
    expect(seen.units).toBeGreaterThan(120)
    for (const [what, count] of Object.entries(seen)) expect(count, what).toBeGreaterThan(0)
  })

  it('en cualquier paso, también con órdenes sin cumplir, rutas de camino y flechas en el aire', { timeout: 120_000 }, () => {
    const original = begin(mapOf('cualquiera'))
    // Se busca un momento de pelea, con cosas por el aire.
    while (original.combat.shots.length < 3) original.step()
    let copy = reload(original)
    let shots = 0
    let waiting = 0
    let orders = 0
    // Se guarda y se carga en cada paso: ningún momento es especial.
    for (let step = 0; step < 12 * TICKS; step++) {
      original.step()
      copy.step()
      const saved = copy.save()
      shots += saved.combat.shots.length
      waiting += saved.routes.waiting.length
      orders += saved.commands.length
      copy = reload(copy, instant, saved)
      expect(copy.hash(), `paso ${step}`).toBe(original.hash())
    }
    expect(compare(original, copy)).toEqual([])
    expect(orders).toBeGreaterThan(5)
    expect(waiting).toBeGreaterThan(20)
    expect(shots).toBeGreaterThan(20)
  })

  it('lo guardado no cambia aunque se siga jugando, y se puede cargar varias veces', { timeout: 60_000 }, () => {
    const sim = begin(mapOf('copia'))
    run(sim, 4 * 60)
    const saved = sim.save()
    const before = structuredClone(saved)
    const first = reload(sim, instant, saved)
    run(first, 60)
    run(sim, 60)
    expect(saved).toEqual(before)
    const second = reload(sim, instant, saved)
    run(second, 60)
    expect(second.hash()).toBe(first.hash())
    expect(sim.hash()).toBe(first.hash())
  })

  it('si se guarda con prisa, antes de que lleguen las rutas, se piden otra vez', { timeout: 60_000 }, () => {
    const map = mapOf('prisas')
    const sim = begin(map, (grid) => new SlowPaths(grid))
    let hurried = 0
    while (hurried < 8) {
      if (!sim.ready) continue
      sim.step()
      if (sim.settled) continue
      const saved = sim.save()
      if (saved.routes.waiting.every(({ answer }) => answer)) continue
      hurried++
      const copy = reload(sim, instant, saved)
      expect(copy.settled).toBe(true)
      expect(() => run(copy, 10)).not.toThrow()
      expect(copy.units.all.length).toBeGreaterThanOrEqual(sim.units.all.length)
    }
  })

  it('cuando ya ha ganado alguien, también', () => {
    const map = mapOf('final')
    const sim = begin(map)
    run(sim, 20)
    for (const building of sim.economy.buildings.all) if (building.player > 0) sim.order({ kind: 'demolish', player: building.player, building: building.id })
    run(sim, 1)
    expect(sim.winner).toBe(0)
    const copy = reload(sim)
    expect(copy.winner).toBe(0)
    expect(compare(sim, copy)).toEqual([])
    run(sim, 20)
    run(copy, 20)
    expect(copy.hash()).toBe(sim.hash())
  })
})

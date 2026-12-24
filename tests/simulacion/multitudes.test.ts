import { describe, expect, it } from 'vitest'
import { generateMap } from '../../src/sim/map/generate.ts'
import { normalizeSettings } from '../../src/sim/map/settings.ts'
import type { Simulation } from '../../src/sim/simulation.ts'
import { anyInsideWall, flatMap, position, run, simulate, squad, walking, worstOverlap } from './ayudas.ts'

const EAST = { x: 1, y: 0 }
const WEST = { x: -1, y: 0 }

/** Avanza hasta que se paran todas y devuelve los segundos que han tardado, o `Infinity` si se pasan de `most`. */
function untilStill(sim: Simulation, most: number, each?: () => void): number {
  for (let t = 1; t <= most; t++) {
    run(sim, 1, each)
    if (walking(sim) === 0) return t
  }
  return Infinity
}

/** Cuántas se mueven algo en dos segundos. */
function restless(sim: Simulation): number {
  const before = sim.units.all.map((id) => position(sim, id))
  run(sim, 2)
  return sim.units.all.filter((id, i) => Math.hypot(position(sim, id).x - before[i]!.x, position(sim, id).y - before[i]!.y) > 0.02).length
}

// En GitHub cada una puede tardar varios segundos.
describe('multitudes', { timeout: 60_000 }, () => {
  // Un muro con un hueco de una casilla justo enfrente y un paso de seis más abajo.
  const twoWays = () => simulate(flatMap(64, [[30, 0, 32, 31], [30, 33, 32, 47], [30, 54, 32, 63]]))
  const inGap = (sim: Simulation) => sim.units.all.some((id) => Math.floor(position(sim, id).y) === 32 && Math.abs(position(sim, id).x - 31.5) < 1.5)

  it('un ejército rodea por el paso ancho y quien va solo ataja por el hueco', () => {
    for (const [amount, most] of [[150, 60], [1, 20]] as const) {
      const sim = twoWays()
      const units = sim.spawn(0, squad(amount, 'soldado', 'arquero'), 14, 32.5, EAST)
      sim.order({ kind: 'move', player: 0, units, x: 50, y: 32.5 })
      let shortcut = false
      expect(untilStill(sim, most, () => (shortcut ||= inGap(sim)))).toBeLessThan(most)
      expect(shortcut).toBe(amount === 1)
      for (const id of units) expect(position(sim, id).x).toBeGreaterThan(33)
    }
  })

  it('si solo hay un hueco de una casilla, pasan todas de una en una y nadie se rinde', () => {
    const sim = simulate(flatMap(64, [[30, 0, 32, 31], [30, 33, 32, 63]]))
    const units = sim.spawn(0, squad(300, 'soldado', 'arquero', 'jinete'), 14, 32.5, EAST)
    sim.order({ kind: 'move', player: 0, units, x: 50, y: 32.5 })
    expect(untilStill(sim, 240)).toBeLessThan(240)
    expect(units.filter((id) => position(sim, id).x < 33)).toEqual([])
    expect(worstOverlap(sim)).toBeLessThan(0.05)
  })

  it('dos grupos que se cruzan por un pasillo de una casilla llegan enteros', () => {
    const sim = simulate(flatMap(64, [[22, 0, 41, 31], [22, 33, 41, 63]]))
    const west = sim.spawn(0, squad(60, 'soldado', 'jinete'), 12, 32.5, EAST)
    const east = sim.spawn(0, squad(60, 'soldado', 'jinete'), 52, 32.5, WEST)
    sim.order({ kind: 'move', player: 0, units: west, x: 52.5, y: 32.5 })
    sim.order({ kind: 'move', player: 0, units: east, x: 11.5, y: 32.5 })
    expect(untilStill(sim, 55)).toBeLessThan(55)
    for (const id of west) expect(position(sim, id).x).toBeGreaterThan(42)
    for (const id of east) expect(position(sim, id).x).toBeLessThan(22)
    expect(worstOverlap(sim)).toBeLessThan(0.03)
  })

  it('con un muro en medio de la formación no se intercambian los sitios sin parar', () => {
    const sim = simulate(flatMap(44, [[30, 14, 30, 26]]))
    const units = sim.spawn(0, squad(40, 'soldado'), 9, 20, EAST)
    sim.order({ kind: 'move', player: 0, units, x: 29.5, y: 25.5 })
    expect(untilStill(sim, 30)).toBeLessThan(30)
  })

  it('en la boca de un embudo nadie se queda encajado', () => {
    // De campo abierto a tres casillas de ancho y luego a una: el sitio perfecto para formar un arco.
    const sim = simulate(flatMap(48, [[0, 20, 18, 20], [22, 20, 47, 20], [0, 21, 19, 21], [21, 21, 47, 21]]))
    const units = sim.spawn(0, squad(40, 'soldado'), 20.5, 9.5)
    sim.order({ kind: 'move', player: 0, units, x: 20.5, y: 40.5 })
    expect(untilStill(sim, 40)).toBeLessThan(40)
    expect(units.filter((id) => position(sim, id).y < 22)).toEqual([])
  })

  it('ni a empujones se cuela nadie entre dos rocas que solo se tocan por la esquina', () => {
    const sim = simulate(flatMap(40, [[20, 19, 20, 19], [19, 20, 19, 20]]))
    const [front, behind] = sim.spawn(0, ['jinete', 'jinete'], 10, 10)
    // Una está pegada a la esquina y la otra, encima, la empuja hacia el otro lado.
    const { Position } = sim.units.data
    Position.x[front!] = Position.y[front!] = 19.95
    Position.x[behind!] = Position.y[behind!] = 19.5
    let crossed = false
    run(sim, 3, () => (crossed ||= position(sim, front!).x > 20 && position(sim, front!).y > 20))
    expect(crossed).toBe(false)
  })

  it('dos grupos enviados al mismo punto no comparten sitios', () => {
    const sim = simulate(flatMap(48))
    const first = sim.spawn(0, squad(30, 'soldado', 'jinete'), 8, 24, EAST)
    const second = sim.spawn(0, squad(30, 'soldado', 'jinete'), 40, 24, WEST)
    sim.order({ kind: 'move', player: 0, units: first, x: 24.5, y: 24.5 })
    run(sim, 2)
    sim.order({ kind: 'move', player: 0, units: second, x: 24.5, y: 24.5 })
    run(sim, 1)
    const { Post, Unit } = sim.units.data
    for (const a of first) for (const b of second) expect(Math.hypot(Post.x[a]! - Post.x[b]!, Post.y[a]! - Post.y[b]!)).toBeGreaterThan(Unit.radius[a]! + Unit.radius[b]!)
    expect(untilStill(sim, 30)).toBeLessThan(30)
    expect(worstOverlap(sim)).toBeLessThan(0.03)
  })

  for (const tipo of ['llanura', 'bosque', 'desierto', 'paso'] as const) {
    it(`500 unidades cruzan el mapa, se colocan y se quedan quietas: ${tipo}`, () => {
      const map = generateMap(normalizeSettings({ semilla: 'multitud', tipo, tamano: 'mediano', jugadores: 2 }))
      const sim = simulate(map)
      const [from, to] = map.bases
      const units = sim.spawn(0, squad(500, 'soldado', 'arquero', 'jinete', 'soldado', 'aldeano'), from!.x + 0.5, from!.y + 5)
      sim.order({ kind: 'move', player: 0, units, x: to!.x + 0.5, y: to!.y + 5 })
      let inside = false
      expect(untilStill(sim, 240, () => (inside ||= anyInsideWall(sim)))).toBeLessThan(240)
      expect(inside).toBe(false)
      run(sim, 40)
      expect(worstOverlap(sim)).toBeLessThan(0.15)
      expect(restless(sim)).toBe(0)
    })
  }
})

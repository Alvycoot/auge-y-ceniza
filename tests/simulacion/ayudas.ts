import type { GameMap } from '../../src/sim/map/types.ts'
import { InstantPaths, type PathAnswer, type PathQuery, type PathSource } from '../../src/sim/paths/service.ts'
import { NORMAL, passWidths, type WalkGrid } from '../../src/sim/paths/walk-grid.ts'
import { createRng } from '../../src/sim/random.ts'
import { Simulation, TICKS } from '../../src/sim/simulation.ts'
import type { UnitType } from '../../src/sim/units.ts'

/** Convierte un dibujo en rejilla: `#` bloquea. */
export function draw(...rows: string[]): WalkGrid {
  const size = rows.length
  const blocked = Uint8Array.from(rows.join(''), (c) => (c === '#' ? 1 : 0))
  return { size, blocked, cost: new Uint8Array(size * size).fill(NORMAL), width: passWidths(size, blocked) }
}

type Wall = [x0: number, y0: number, x1: number, y1: number]

/** Mapa llano y sin bases, con los muros que se digan. */
export function flatMap(size: number, walls: Wall[] = []): GameMap {
  const blocked = new Uint8Array(size * size)
  for (const [x0, y0, x1, y1] of walls) for (let y = y0; y <= y1; y++) blocked.fill(1, y * size + x0, y * size + x1 + 1)
  return { size, blocked, ground: new Uint8Array(size * size), bases: [] } as unknown as GameMap
}

export const simulate = (map: GameMap) => new Simulation(map, (grid) => new InstantPaths(grid))

/** Lista de unidades repitiendo los tipos dados. */
export const squad = (amount: number, ...types: UnitType[]): UnitType[] => Array.from({ length: amount }, (_, i) => types[i % types.length]!)

export function run(sim: Simulation, seconds: number, each?: () => void): void {
  for (let t = 0; t < seconds * TICKS; t++) {
    sim.step()
    each?.()
  }
}

export const position = (sim: Simulation, id: number) => ({ x: sim.units.data.Position.x[id]!, y: sim.units.data.Position.y[id]! })

export const walking = (sim: Simulation) => sim.units.all.filter((id) => sim.units.isMoving(id)).length

/** Cuánto se pisan, como mucho, dos unidades. */
export function worstOverlap(sim: Simulation): number {
  const { radius } = sim.units.data.Unit
  let worst = 0
  for (const a of sim.units.all) {
    for (const b of sim.units.all) {
      if (b <= a) continue
      const p = position(sim, a)
      const q = position(sim, b)
      worst = Math.max(worst, radius[a]! + radius[b]! - Math.hypot(p.x - q.x, p.y - q.y))
    }
  }
  return worst
}

/** ¿Está alguna unidad con los pies en una casilla prohibida? */
export function anyInsideWall(sim: Simulation): boolean {
  const { size, blocked } = sim.grid
  return sim.units.all.some((id) => {
    const { x, y } = position(sim, id)
    return blocked[Math.floor(y) * size + Math.floor(x)] === 1
  })
}

/** Rutas que tardan en llegar, unas más que otras, como las de un hilo de verdad. */
export class SlowPaths implements PathSource {
  private readonly inner: InstantPaths
  private readonly rng = createRng('lentitud')
  private readonly late = new Map<number, number>()

  constructor(grid: WalkGrid) {
    this.inner = new InstantPaths(grid)
  }

  request(id: number, query: PathQuery): void {
    this.inner.request(id, query)
    this.late.set(id, this.rng.int(0, 9))
  }

  /** Cada pregunta acerca un poco la respuesta. */
  has(id: number): boolean {
    const left = this.late.get(id)!
    this.late.set(id, left - 1)
    return left <= 0
  }

  take(id: number): PathAnswer {
    this.late.delete(id)
    return this.inner.take(id)
  }
}

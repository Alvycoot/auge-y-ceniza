import { describe, expect, it } from 'vitest'
import { STEP, UNREACHED, walkDistance } from '../../src/sim/grid.ts'
import { NO_STEP, PathFinder, STEP_X, STEP_Y } from '../../src/sim/paths/finder.ts'
import { clearLine, labelRegions, nearestInRegion, NORMAL, OPEN, passWidths, type WalkGrid } from '../../src/sim/paths/walk-grid.ts'
import { createRng } from '../../src/sim/random.ts'
import { draw } from './ayudas.ts'

/** Rejilla al azar, con la semilla que se diga. */
function noisy(seed: string, size: number, share: number): WalkGrid {
  const rng = createRng(seed)
  const blocked = Uint8Array.from({ length: size * size }, () => (rng.next() < share ? 1 : 0))
  return { size, blocked, cost: new Uint8Array(size * size).fill(NORMAL), width: passWidths(size, blocked) }
}

const RADIUS = 0.3

describe('rutas', () => {
  it('el mapa de flechas mide lo mismo que la búsqueda completa y siempre baja hacia la meta', () => {
    for (const seed of ['a', 'b', 'c']) {
      const grid = noisy(seed, 48, 0.28)
      const goal = grid.blocked.indexOf(0, 48 * 24)
      const { dist, next } = new PathFinder(grid).field(goal)
      const exact = walkDistance(grid.blocked, 48, [goal])
      for (let i = 0; i < dist.length; i++) {
        expect(dist[i]).toBe(exact[i] === UNREACHED ? UNREACHED : (exact[i]! / STEP) * NORMAL)
        if (dist[i] === UNREACHED || i === goal) expect(next[i]).toBe(NO_STEP)
        else expect(dist[i + STEP_X[next[i]!]! + STEP_Y[next[i]!]! * 48]).toBeLessThan(dist[i]!)
      }
    }
  })

  it('A* encuentra caminos tan cortos como los mejores posibles', () => {
    const grid = noisy('atajos', 48, 0.25)
    const finder = new PathFinder(grid)
    const rng = createRng('parejas')
    const free = [...grid.blocked.keys()].filter((i) => !grid.blocked[i])
    let compared = 0
    for (let k = 0; k < 60; k++) {
      const from = free[rng.int(0, free.length - 1)]!
      const to = free[rng.int(0, free.length - 1)]!
      const best = walkDistance(grid.blocked, 48, [to])[from]!
      const found = finder.path(from, to, RADIUS)
      expect(found.complete).toBe(best !== UNREACHED)
      if (!found.complete) continue
      expect(found.corners.at(-1)).toBe(to)
      // En línea recta entre giros nunca se anda más que por casillas.
      let length = 0
      let at = from
      for (const corner of found.corners) {
        length += Math.hypot((corner % 48) - (at % 48), Math.floor(corner / 48) - Math.floor(at / 48))
        at = corner
      }
      expect(length).toBeLessThanOrEqual(best / STEP + 0.05 * (best / STEP))
      compared++
    }
    expect(compared).toBeGreaterThan(30)
  })

  it('los tramos rectos no atraviesan nada', () => {
    const grid = noisy('recto', 40, 0.22)
    const finder = new PathFinder(grid)
    const free = [...grid.blocked.keys()].filter((i) => !grid.blocked[i])
    const rng = createRng('tramos')
    for (let k = 0; k < 40; k++) {
      let at = free[rng.int(0, free.length - 1)]!
      const start = at
      for (const corner of finder.path(at, free[rng.int(0, free.length - 1)]!, RADIUS).corners) {
        const step = Math.max(Math.abs((corner % 40) - (at % 40)), Math.abs(Math.floor(corner / 40) - Math.floor(at / 40)))
        if (step > 1) expect({ start, at, corner, clear: clearLine(grid, (at % 40) + 0.5, Math.floor(at / 40) + 0.5, (corner % 40) + 0.5, Math.floor(corner / 40) + 0.5, RADIUS) }).toMatchObject({ clear: true })
        at = corner
      }
    }
  })

  it('si no se puede llegar, se acerca todo lo posible', () => {
    const grid = draw('.......', '.......', '...###.', '...#.#.', '...###.', '.......', '.......')
    const { corners, complete } = new PathFinder(grid).path(0, 3 * 7 + 4, RADIUS)
    expect(complete).toBe(false)
    const end = corners.at(-1)!
    expect(Math.max(Math.abs((end % 7) - 4), Math.abs(Math.floor(end / 7) - 3))).toBe(2)
  })

  it('prefiere dejar aire con las paredes si no hay que dar un rodeo', () => {
    const grid = draw(...Array.from({ length: 9 }, () => '.........'))
    for (let x = 0; x < 9; x++) grid.cost[x] = 13
    const { dist } = new PathFinder(grid).field(8)
    // Ir y volver a la fila de al lado cuesta menos que recorrer todo el borde.
    expect(dist[0]).toBeLessThan(8 * 13)
  })
})

describe('pasos estrechos', () => {
  it('mide el ancho de cada paso, también en diagonal', () => {
    const { width } = draw('.........', '.........', '.........', '.........', '####.####', '####.####', '.........', '#..######', '.........')
    const at = (x: number, y: number) => width[y * 9 + x]
    expect(at(4, 4)).toBe(1)
    expect(at(0, 4)).toBe(0)
    expect(at(1, 7)).toBe(2)
    expect(at(6, 6)).toBeLessThan(3)
    // Una hilera de rocas en diagonal con un solo hueco también estrecha.
    const slope = draw(...Array.from({ length: 12 }, (_, y) => Array.from({ length: 12 }, (_, x) => (x + y === 8 || x + y === 11 ? '#' : '.')).join('')))
    expect(slope.width[4 * 12 + 5]).toBeLessThan(3)
    expect(draw(...Array.from({ length: 12 }, () => '.'.repeat(12))).width[6 * 12 + 6]).toBe(OPEN)
  })

  it('un ejército rodea por donde cabe; una unidad suelta va por lo más corto', () => {
    // Muro en x = 10 con un hueco de una casilla en y = 10 y otro de seis más abajo.
    const grid = draw(...Array.from({ length: 24 }, (_, y) => Array.from({ length: 24 }, (_, x) => (x === 10 && y !== 10 && (y < 15 || y > 20) ? '#' : '.')).join('')))
    const crossing = (crowd: number) => {
      const { next } = new PathFinder(grid).field(10 * 24 + 18, crowd)
      let cell = 10 * 24 + 3
      while (cell % 24 !== 10) cell += STEP_X[next[cell]!]! + STEP_Y[next[cell]!]! * 24
      return Math.floor(cell / 24)
    }
    expect(crossing(1)).toBe(10)
    expect(crossing(200)).toBeGreaterThanOrEqual(15)
  })
})

describe('adónde va quien explora', () => {
  const size = 32
  const cell = (x: number, y: number) => y * size + x
  const open = () => noisy('campo', size, 0)
  /** Sitios con lo que se gana en cada uno; ir cuesta lo que se ande y diez casillas más. */
  const list = (...places: [x: number, y: number, worth: number][]) => ({ places: places.map(([x, y]) => cell(x, y)), worth: places.map(([, , worth]) => worth), extra: places.map(() => 100) })
  const survey = (grid: WalkGrid, wishes: ReturnType<typeof list>[], avoid: number[] = [], from = cell(4, 16)) => new PathFinder(grid).survey({ from, radius: RADIUS, wishes, near: 1, avoid })
  /** Lo cerca que pasa un camino de un punto. */
  function nearest(corners: ArrayLike<number>, x: number, y: number, from = cell(4, 16)): number {
    let least = Infinity
    let at = from
    for (const corner of Array.from(corners)) {
      const [ax, ay, bx, by] = [at % size, Math.floor(at / size), corner % size, Math.floor(corner / size)]
      for (let k = 0; k <= 50; k++) least = Math.min(least, Math.hypot(ax + ((bx - ax) * k) / 50 + 0.5 - x, ay + ((by - ay) * k) / 50 + 0.5 - y))
      at = corner
    }
    return least
  }

  it('al sitio donde más gana por lo que cuesta llegar', () => {
    const [near, far] = [[8, 16, 100], [28, 16, 100]] as const
    expect(survey(open(), [list([...far], [...near])])).toMatchObject({ place: cell(8, 16), list: 0, worth: 100 })
    expect(survey(open(), [list([28, 16, 400], [...near])]).place, 'lejos, pero mucho más').toBe(cell(28, 16))
  })

  it('rodea lo peligroso, y si no hay por dónde, no va', () => {
    const goal = [list([28, 16, 100])]
    expect(nearest(survey(open(), goal).corners, 16, 16.5)).toBeLessThan(1)
    const around = survey(open(), goal, [16, 16.5, 8])
    expect(around.place).toBe(cell(28, 16))
    expect(nearest(around.corners, 16, 16.5)).toBeGreaterThan(7.5)
    const walled = { ...open(), blocked: Uint8Array.from({ length: size * size }, (_, k) => (k % size === 16 && Math.abs(Math.floor(k / size) - 16) > 2 ? 1 : 0)) }
    expect(survey(walled, goal).place).toBe(cell(28, 16))
    expect(survey(walled, goal, [18, 16.5, 5])).toMatchObject({ place: -1, list: -1 })
  })

  it('lo de la segunda lista, solo si no puede ir a nada de la primera', () => {
    const lists = [list([28, 16, 10]), list([6, 16, 900])]
    expect(survey(open(), lists)).toMatchObject({ place: cell(28, 16), list: 0 })
    expect(survey(open(), lists, [28, 16.5, 6])).toMatchObject({ place: cell(6, 16), list: 1 })
    expect(survey(open(), [list(), lists[1]!])).toMatchObject({ place: cell(6, 16), list: 1 })
  })

  it('de un mal sitio sale por lo más corto, aunque no tenga adónde ir', () => {
    const { place, corners } = survey(open(), [list()], [6, 16.5, 8], cell(11, 16))
    expect(place).toBe(-1)
    expect(corners.at(-1)! % size).toBe(14)
    expect(survey(open(), [list()]).corners, 'a salvo no se mueve').toHaveLength(0)
  })

  it('no huye pasando por delante de quien le ataca, aunque lo que quiera ver esté detrás', () => {
    const from = cell(11, 16)
    const { place, corners } = survey(open(), [list([28, 16, 900])], [16.5, 16.5, 9], from)
    expect(place).toBe(cell(28, 16))
    // Empieza a cinco casillas del medio, y de ahí solo se aleja.
    expect(nearest(corners, 16.5, 16.5, from)).toBeGreaterThan(4.9)
  })

  it('si no hay dónde ponerse a salvo, va a donde menos peligro haya', () => {
    const { place, corners } = survey(open(), [list([28, 16, 900])], [4.5, 16.5, 60])
    expect(place).toBe(-1)
    expect(corners.at(-1)! % size).toBe(size - 1)
  })
})

describe('línea de paso', () => {
  const grid = draw('......', '......', '..##..', '..##..', '......', '......')

  it('tiene en cuenta el grosor', () => {
    expect(clearLine(grid, 0.5, 1.8, 5.5, 1.8, 0.1)).toBe(true)
    expect(clearLine(grid, 0.5, 1.8, 5.5, 1.8, 0.3)).toBe(false)
    expect(clearLine(grid, 0.5, 0.5, 5.5, 5.5, 0.3)).toBe(false)
    expect(clearLine(grid, 0.5, 4.5, 5.5, 4.5, 0.3)).toBe(true)
  })

  it('fuera del mapa no hay paso', () => expect(clearLine(grid, 0.5, 0.5, 0.5, -1, 0.1)).toBe(false))
})

describe('zonas', () => {
  const grid = draw('..#..', '..#..', '###..', '.....', '.....')
  const region = labelRegions(grid)

  it('separa lo que no está unido', () => {
    expect(region[0]).toBe(region[6])
    expect(region[0]).not.toBe(region[3])
    expect(region[3]).toBe(region[15])
    expect(region[2]).toBe(0)
  })

  it('busca la casilla alcanzable más cercana', () => {
    expect(nearestInRegion(region, 5, region[3]!, 1.5, 1.6)).toBe(3 * 5 + 1)
    expect(nearestInRegion(region, 5, region[0]!, 4.5, 0.5)).toBe(1)
    expect(nearestInRegion(region, 5, 99, 2, 2)).toBe(-1)
  })
})

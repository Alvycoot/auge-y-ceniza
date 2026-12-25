import { describe, expect, it } from 'vitest'
import { NOWHERE, routeOf } from '../../src/app/route.ts'
import { drawDigits } from '../../src/render/units/digits.ts'
import type { Marks } from '../../src/render/units/marks.ts'
import { drawRoute, FRONT, type Route } from '../../src/render/units/route.ts'
import type { Errand, Squad } from '../../src/sim/chains.ts'

type Loose<S> = S extends { turn: number } ? Omit<S, 'turn'> : never
/** Un grupo que cumple esas órdenes, desde la que hace el número `from`. */
const squad = (ids: number[], from: number, ...steps: Loose<Errand>[]): Squad => {
  const [doing, ...pending] = steps.map((step, k) => ({ ...step, turn: from + k })) as Errand[]
  return { ids, x: 0, y: 0, radius: 0, player: 0, crowd: ids.length, doing: doing!, pending, chained: true, since: 0 }
}
const go = (x: number, y: number) => ({ kind: 'move', x, y }) as const
const unseen = () => null
const turns = ({ stops }: Route) => stops.map(({ turn }) => turn)

describe('el camino de unas órdenes en fila', () => {
  it('pone un número en cada parada y las une en orden', () => {
    const route = routeOf([squad([4, 5], 1, go(10, 10), go(20, 10), go(20, 30))], [4, 5], unseen)
    expect(route.stops).toMatchObject([{ turn: 1, x: 10, z: 10 }, { turn: 2, x: 20, z: 10 }, { turn: 3, x: 20, z: 30 }])
    expect(route.legs.map(({ from, to }) => [from.turn, to.turn])).toEqual([[1, 2], [2, 3]])
    expect(route.starts).toMatchObject([{ ids: [4, 5], to: { turn: 1 } }])
  })

  it('una orden suelta, sin mayúsculas, no se dibuja', () => {
    expect(routeOf([{ ...squad([4], 1, go(10, 10)), chained: false }], [4], unseen)).toEqual(NOWHERE)
  })

  it('si el grupo se ha partido, las paradas que comparten salen una sola vez', () => {
    const [a, b, c] = [go(10, 10), go(20, 10), go(20, 30)]
    const route = routeOf([squad([4], 1, a, b, c), squad([5, 6], 2, b, c)], [4, 5, 6], unseen)
    expect(turns(route)).toEqual([1, 2, 3])
    expect(route.legs).toHaveLength(2)
    expect(route.starts.map(({ ids, to }) => [ids, to.turn])).toEqual([[[4], 1], [[5, 6], 2]])
  })

  it('dos grupos con rutas distintas enseñan las dos, y solo cuentan las elegidas', () => {
    const route = routeOf([squad([4, 9], 1, go(10, 10), go(20, 10)), squad([5], 1, go(40, 40), go(50, 40))], [4, 5], unseen)
    expect(turns(route)).toEqual([1, 2, 1, 2])
    expect(route.starts.map(({ ids }) => ids)).toEqual([[4], [5]])
  })

  it('en un edificio o un recurso el número va delante, y no encima', () => {
    const site = { kind: 'work', building: 3, site: true, x: 11.5, y: 11.5, side: 3 } as const
    const { stops } = routeOf([squad([4], 1, site, { kind: 'gather', node: 8, x: 30.5, y: 20.5 }, go(1, 1))], [4], unseen)
    expect(stops[0]).toMatchObject({ x: 11.5, z: 11.5, side: 3, front: 1.5 + FRONT, foe: false })
    expect(stops[1]!.side).toBe(0)
    expect(stops[1]!.front).toBeGreaterThan(FRONT)
    expect(stops[2]!.front).toBe(0)
  })

  it('la señal sigue al rival mientras se ve; si no, se queda donde estaba', () => {
    const steps = [{ kind: 'attack', foe: 7, x: 10, y: 10, side: 0 }, { kind: 'attack', foe: 8, x: 20, y: 10, side: 0 }, { kind: 'attack', foe: -2, x: 30, y: 10, side: 4 }] as const
    const { stops } = routeOf([squad([4], 1, ...steps)], [4], (unit) => (unit === 7 ? 0.5 : null))
    expect(stops).toMatchObject([{ unit: 7, radius: 0.5 }, { unit: -1, radius: 0, x: 20 }, { unit: -1, side: 4 }])
    expect(stops.every(({ foe }) => foe)).toBe(true)
  })

  it('explorar cuenta como una orden más, pero no lleva número en el suelo ni líneas', () => {
    const explore = { kind: 'explore', x: 0, y: 0 } as const
    const way = [{ x: 8, y: 9 }, { x: 30, y: 9 }]
    const wayOf = (unit: number) => (unit === 4 ? way : [])
    const after = routeOf([squad([4], 1, go(10, 10), explore, go(40, 40))], [4], unseen, wayOf)
    expect(turns(after)).toEqual([1, 3])
    expect([after.count, after.legs, after.ways], 'aún no explora').toEqual([3, [], []])
    expect(after.starts).toMatchObject([{ ids: [4], to: { turn: 1 } }])
    const now = routeOf([squad([4], 1, explore, go(40, 40))], [4], unseen, wayOf)
    expect([now.count, now.starts, now.legs]).toEqual([2, [], []])
    expect(now.ways).toEqual([{ unit: 4, points: [{ x: 8, z: 9 }, { x: 30, z: 9 }] }])
    // Con el botón, sin nada más en fila, solo se ve por dónde va; y de las que no están elegidas, nada.
    expect(routeOf([{ ...squad([4, 5], 1, explore), chained: false }], [4, 5], unseen, wayOf)).toEqual({ ...NOWHERE, ways: now.ways })
    expect(routeOf([{ ...squad([4], 1, explore), chained: false }], [5], unseen, wayOf)).toEqual(NOWHERE)
  })

  it('al ir y volver entre dos puntos, los números no se tapan', () => {
    const { stops } = routeOf([squad([4], 1, go(10, 10), go(20, 10), go(10.3, 10), go(20, 10.2), go(10, 10))], [4], unseen)
    expect(stops.map(({ shift }) => shift)).toEqual([0, 0, 1, 1, 2])
  })
})

/** Apunta lo que se pinta en el suelo en vez de pintarlo. */
function paint(route: Route, far = 50, seconds = 0) {
  const drawn: { kind: string; at: number[] }[] = []
  const kinds = ['number', 'bead', 'ring', 'frame'] as const
  const marks = Object.fromEntries(kinds.map((kind) => [kind, (...at: unknown[]) => drawn.push({ kind, at: at.filter((value) => typeof value === 'number') })]))
  drawRoute(marks as unknown as Marks, route, { x: [5, 5, 5, 5, 5, 5, 5], z: [10, 10, 10, 10, 10, 10, 10] }, seconds, far)
  return (kind: (typeof kinds)[number]) => drawn.filter((mark) => mark.kind === kind).map(({ at }) => at)
}

describe('cómo se dibuja en el suelo', () => {
  it('la próxima parada se pinta la última: si se tapan, es la que se ve', () => {
    const drawn = paint(routeOf([squad([4], 3, go(10, 10), go(20, 10), go(30, 10))], [4], unseen))
    expect(drawn('number').map((at) => at.at(-1))).toEqual([5, 4, 3])
  })

  it('las cuentas van de la tropa a la primera parada y de cada una a la siguiente, sin pisar los discos', () => {
    const drawn = paint(routeOf([squad([4], 1, go(20, 10), go(20, 30))], [4], unseen))
    const beads = drawn('bead')
    const disc = drawn('number')[0]![2]!
    expect(beads.some(([x, z]) => z === 10 && x! > 5 && x! < 20)).toBe(true)
    expect(beads.some(([x, z]) => x === 20 && z! > 10 && z! < 30)).toBe(true)
    expect(beads.every(([x, z]) => (z === 10 && x! > 5 && x! < 20) || (x === 20 && z! > 10 && z! < 30))).toBe(true)
    for (const [x, z] of beads) for (const [cx, cz] of [[20, 10], [20, 30]]) expect(Math.hypot(x! - cx!, z! - cz!)).toBeGreaterThan(disc)
  })

  it('el camino de quien explora sale de él y dobla cada esquina sin cortarse', () => {
    const way = { ...NOWHERE, ways: [{ unit: 4, points: [{ x: 20, z: 10 }, { x: 20, z: 30 }] }] }
    const drawn = paint(way)
    const beads = drawn('bead')
    expect(drawn('number')).toEqual([])
    expect(beads.every(([x, z]) => (z === 10 && x! > 5 && x! <= 20) || (x === 20 && z! >= 10 && z! < 30))).toBe(true)
    const along = beads.map(([x, z]) => x! - 5 + z! - 10)
    const gaps = along.slice(1).map((at, k) => at - along[k]!)
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThan(1e-6)
    expect(along.at(-1)).toBeGreaterThan(30)
  })

  it('avanzan con el tiempo', () => {
    const route = routeOf([squad([4], 1, go(20, 10), go(20, 30))], [4], unseen)
    const first = (seconds: number) => paint(route, 50, seconds)('bead')[0]![1]!
    expect(first(0.2)).toBeGreaterThan(first(0))
  })

  it('un camino larguísimo no llena el suelo de cuentas: hay un límite de señales para todo', () => {
    const steps = Array.from({ length: 41 }, (_, k) => go(k % 2 ? 180 : 10, 10 + k * 4))
    const count = paint(routeOf([squad([4], 1, ...steps)], [4], unseen), 20)('bead').length
    expect(count).toBeGreaterThan(500)
    expect(count).toBeLessThan(1100)
  })

  it('de lejos, los números crecen para que se lean', () => {
    const route = routeOf([squad([4], 1, go(20, 10), go(20, 30))], [4], unseen)
    const size = (far: number) => paint(route, far)('number')[0]![2]!
    expect(size(10)).toBe(size(20))
    expect(size(90)).toBeGreaterThan(size(50) * 1.5)
  })
})

describe('las cifras', () => {
  const { data, width, height } = drawDigits()
  const wide = width / 10
  const digit = (n: number) => Array.from({ length: height }, (_, y) => data.slice(y * width + n * wide, y * width + (n + 1) * wide))

  it('las diez son distintas y ocupan una parte parecida de su hueco', () => {
    const shapes = Array.from({ length: 10 }, (_, n) => digit(n).map((row) => [...row].map((value) => (value > 127 ? '#' : '.')).join('')).join('\n'))
    expect(new Set(shapes).size).toBe(10)
    for (const shape of shapes) {
      const part = shape.split('#').length / shape.length
      expect(part).toBeGreaterThan(0.08)
      expect(part).toBeLessThan(0.45)
    }
  })

  it('ninguna toca el borde de su hueco: asomaría en la de al lado', () => {
    for (let n = 0; n < 10; n++) {
      const rows = digit(n)
      const edge = [...rows[0]!, ...rows.at(-1)!, ...rows.map((row) => row[0]!), ...rows.map((row) => row.at(-1)!)]
      expect(Math.max(...edge), `cifra ${n}`).toBeLessThan(100)
    }
  })
})

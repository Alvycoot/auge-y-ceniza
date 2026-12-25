/**
 * Prueba de resistencia del movimiento: juega muchas partidas con 500 unidades y cuenta
 * las que no llegan, se pisan, no paran quietas o acaban donde no deben.
 *
 * Uso: node tools/try-marches.ts <marcha|revuelo|fila> [mapas por terreno] [prefijo de las semillas]
 *   marcha   todo el ejército cruza el mapa tres veces
 *   revuelo  cinco grupos reciben órdenes al azar durante dos minutos y se cruzan entre sí
 *   fila     cinco grupos reciben de una vez cuatro puntos al azar, y todas tienen que pasar por los cuatro
 *
 * No hay rivales: uno plantado en un hueco de una casilla cierra el paso, y no sería un fallo.
 */
import { availableParallelism } from 'node:os'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'
import { generateMap } from '../src/sim/map/generate.ts'
import { normalizeSettings } from '../src/sim/map/settings.ts'
import { MAP_TYPES, type MapType } from '../src/sim/map/types.ts'
import { InstantPaths } from '../src/sim/paths/service.ts'
import { labelRegions } from '../src/sim/paths/walk-grid.ts'
import { createRng } from '../src/sim/random.ts'
import { Simulation, TICKS } from '../src/sim/simulation.ts'
import type { UnitType } from '../src/sim/units.ts'

interface Job {
  mode: string
  tipo: MapType
  semilla: string
  jugadores: number
}

interface Result {
  job: Job
  /** Segundos hasta que se paran todas, en el peor caso. */
  slowest: number
  /** Lo que no debería pasar, contado por unidades. */
  faults: Record<'andan' | 'lejos' | 'se pisan' | 'inquietas' | 'atrapadas' | 'en un muro' | 'sin pasar', number>
  /** Milisegundos por paso. */
  cost: number
}

const ARMY: Partial<Record<UnitType, number>> = { soldado: 250, arquero: 125, jinete: 75, aldeano: 50 }
const GROUPS = [200, 120, 80, 60, 40]
/** Puntos que recibe cada grupo en `fila`. */
const STOPS = 4
/** Segundos que se espera, como mucho, a que se paren todas. */
const LIMIT = 400
/** Segundos después de llegar en los que ya no debería moverse nadie. */
const REST = 40

function play(job: Job): Result {
  const { mode, tipo, semilla, jugadores } = job
  const map = generateMap(normalizeSettings({ semilla, tipo, tamano: 'mediano', jugadores }))
  const simulation = new Simulation(map, (grid) => new InstantPaths(grid))
  const { Position, Unit } = simulation.units.data
  const [from, to] = map.bases
  const types = (Object.entries(ARMY) as [UnitType, number][]).flatMap(([type, length]) => Array.from({ length }, () => type))
  const army = simulation.spawn(0, types, from!.x + 0.5, from!.y + 7)
  const cellOf = (id: number) => Math.floor(Position.y[id]!) * map.size + Math.floor(Position.x[id]!)
  const region = labelRegions(simulation.grid)
  const home = region[cellOf(army[0]!)]
  const free = [...region.keys()].filter((cell) => region[cell] === home)
  const rng = createRng(semilla)

  const groups = mode === 'marcha' ? [army] : GROUPS.map((size, i) => army.slice(GROUPS.slice(0, i).reduce((a, b) => a + b, 0)).slice(0, size))
  const goals = groups.map(() => ({ x: 0, y: 0 }))
  const send = (group: number, x: number, y: number) => {
    goals[group] = { x, y }
    simulation.order({ kind: 'move', player: 0, units: groups[group]!, x, y })
  }

  const faults: Result['faults'] = { andan: 0, lejos: 0, 'se pisan': 0, inquietas: 0, atrapadas: 0, 'en un muro': 0, 'sin pasar': 0 }
  let slowest = 0
  let spent = 0
  let steps = 0
  const step = () => {
    const start = performance.now()
    simulation.step()
    spent += performance.now() - start
    if (++steps % 10 === 0) for (const id of army) faults['en un muro'] += simulation.grid.blocked[cellOf(id)]!
  }

  const settle = (each = () => {}, legs = 1) => {
    let t = 0
    do {
      step()
      each()
    } while (++t < LIMIT * legs * TICKS && (t < 10 || army.some((id) => simulation.units.isMoving(id))))
    slowest = Math.max(slowest, t / TICKS)
    faults.andan += army.filter((id) => simulation.units.isMoving(id)).length
    for (let k = 0; k < REST * TICKS; k++) step()
    const before = army.map((id) => ({ x: Position.x[id]!, y: Position.y[id]! }))
    for (let k = 0; k < 2 * TICKS; k++) step()
    army.forEach((a, i) => {
      if (Math.hypot(Position.x[a]! - before[i]!.x, Position.y[a]! - before[i]!.y) > 0.02) faults.inquietas++
      if (region[cellOf(a)] !== home) faults.atrapadas++
      for (const b of army) if (a < b && Unit.radius[a]! + Unit.radius[b]! - Math.hypot(Position.x[a]! - Position.x[b]!, Position.y[a]! - Position.y[b]!) > 0.05) faults['se pisan']++
    })
    groups.forEach((ids, g) => {
      // Lejos de su grupo: mucho más que nueve de cada diez.
      const far = ids.map((id) => Math.hypot(Position.x[id]! - goals[g]!.x, Position.y[id]! - goals[g]!.y)).sort((a, b) => a - b)
      const most = far[Math.floor(far.length * 0.9)]! * 1.5 + 8
      faults.lejos += far.filter((distance) => distance > most).length
    })
  }

  if (mode === 'marcha') {
    for (const { x, y } of [to!, { x: map.size / 2, y: map.size / 2 - 6 }, from!]) {
      send(0, x + 0.5, y + 6.5)
      settle()
    }
  } else if (mode === 'fila') {
    // Lo que ocupa cada grupo al formar en cada punto, y lo más cerca que ha pasado cada unidad.
    const stops = groups.map(() => Array.from({ length: STOPS }, () => free[rng.int(0, free.length - 1)]!).map((cell) => ({ x: (cell % map.size) + 0.5, y: Math.floor(cell / map.size) + 0.5, radius: 0 })))
    const nearest = new Map(army.map((id) => [id, Array.from({ length: STOPS }, () => Infinity)]))
    for (const [g, units] of groups.entries()) for (const [k, { x, y }] of stops[g]!.entries()) simulation.order({ kind: 'move', player: 0, units, x, y, later: k > 0 })
    stops.forEach((places, g) => (goals[g] = places.at(-1)!))
    settle(() => {
      for (const [g, units] of groups.entries()) {
        for (const { doing, radius } of simulation.squadsOf(units)) for (const stop of stops[g]!) if (doing.x === stop.x && doing.y === stop.y) stop.radius = Math.max(stop.radius, radius)
        for (const id of units) for (const [k, { x, y }] of stops[g]!.entries()) nearest.get(id)![k] = Math.min(nearest.get(id)![k]!, Math.hypot(Position.x[id]! - x, Position.y[id]! - y))
      }
    }, STOPS)
    for (const [g, units] of groups.entries()) faults['sin pasar'] += units.filter((id) => stops[g]!.some(({ radius }, k) => nearest.get(id)![k]! > radius * 1.2 + 2)).length
  } else {
    const next = groups.map(() => 0)
    for (let t = 0; t < 120 * TICKS; t++) {
      for (let g = 0; g < groups.length; g++) {
        if (t < next[g]!) continue
        const cell = free[rng.int(0, free.length - 1)]!
        send(g, (cell % map.size) + 0.5, Math.floor(cell / map.size) + 0.5)
        next[g] = t + rng.int(5 * TICKS, 35 * TICKS)
      }
      step()
    }
    settle()
  }
  return { job, slowest, faults, cost: spent / steps }
}

function report(name: string, results: Result[]): void {
  const total = (fault: keyof Result['faults']) => results.reduce((sum, { faults }) => sum + faults[fault], 0)
  const times = results.map(({ slowest }) => slowest).sort((a, b) => a - b)
  const cost = results.reduce((sum, r) => sum + r.cost, 0) / results.length
  const faults = (Object.keys(results[0]!.faults) as (keyof Result['faults'])[]).map((fault) => `${fault} ${total(fault)}`).join(', ')
  console.log(`${name.padEnd(9)} ${results.length} mapas; quietas a los ${times[times.length >> 1]} s, la que más ${times.at(-1)}; ${faults}; ${cost.toFixed(2)} ms por paso`)
}

if (isMainThread) {
  const [mode = 'marcha', amount = '6', prefix = 'aguante'] = process.argv.slice(2)
  const jobs = MAP_TYPES.flatMap((tipo) => Array.from({ length: Number(amount) }, (_, k): Job => ({ mode, tipo, semilla: `${prefix}-${k}`, jugadores: 2 + (k % 3) })))
  const results: Result[] = []
  const pending = jobs.values()
  // Con la mitad de los núcleos: así el equipo sigue sirviendo para otra cosa.
  const line = async () => {
    for (const job of pending) {
      results.push(
        await new Promise<Result>((resolve, reject) => {
          new Worker(new URL(import.meta.url), { workerData: job }).once('message', resolve).once('error', reject)
        }),
      )
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, availableParallelism() >> 1) }, line))
  console.log(mode)
  for (const tipo of MAP_TYPES) report(tipo, results.filter(({ job }) => job.tipo === tipo))
  report('todos', results)
  for (const { job, slowest, faults } of results) {
    const wrong = Object.entries(faults).filter(([, count]) => count > 0)
    if (wrong.length > 0) console.log(`  ${job.tipo} ${job.semilla}, ${job.jugadores} jugadores: ${wrong.map(([fault, count]) => `${fault} ${count}`).join(', ')}; ${slowest} s`)
  }
} else {
  parentPort!.postMessage(play(workerData as Job))
}

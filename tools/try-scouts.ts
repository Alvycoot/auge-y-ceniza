/**
 * Exploradores por su cuenta en muchos mapas a la vez: cuánto han visto a cada minuto, cuántos
 * caen y cuánto rato pasan parados.
 *
 * Uso: node tools/try-scouts.ts [bandos] [mapas de cada tamaño y terreno] [minutos]
 *   node tools/try-scouts.ts normal-nadie 3 5
 *   node tools/try-scouts.ts dificil-dificil 2 10
 * Con `nadie` enfrente se ve lo deprisa que descubren el mapa; con otro rival, además, si
 * vuelven vivos de mirar.
 */
import { availableParallelism } from 'node:os'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'
import type { Difficulty } from '../src/sim/ai/levels.ts'
import { SCOUT } from '../src/sim/economy/rules.ts'
import { generateMap } from '../src/sim/map/generate.ts'
import { normalizeSettings } from '../src/sim/map/settings.ts'
import { MAP_SIZES, MAP_TYPES, type MapSizeId, type MapType } from '../src/sim/map/types.ts'
import { InstantPaths } from '../src/sim/paths/service.ts'
import { Simulation, TICKS } from '../src/sim/simulation.ts'

/** Minutos en los que se apunta cuánto han visto. */
const MARKS = [0.5, 1, 2, 3, 5, 7, 10]
/** Cada cuántos pasos mira si está parado. */
const GLANCE = TICKS / 2

interface Job {
  tamano: MapSizeId
  tipo: MapType
  semilla: string
  players: string[]
  minutes: number
}

interface Side {
  /** Parte del suelo por el que se puede andar que ha visto en cada marca. */
  seen: number[]
  lost: number
  /** Parte del tiempo que ha tenido parado al explorador. */
  still: number
}

interface Result {
  job: Job
  sides: Side[]
}

function play(job: Job): Result {
  const map = generateMap(normalizeSettings({ semilla: job.semilla, tipo: job.tipo, tamano: job.tamano, jugadores: job.players.length }))
  const playing = [...job.players.keys()].filter((player) => job.players[player] !== 'nadie')
  const sim = new Simulation(map, (grid) => new InstantPaths(grid), { fog: true, rivals: Object.fromEntries(playing.map((player) => [player, job.players[player] as Difficulty])) })
  for (const base of map.bases) sim.settle(base)
  sim.begin()
  const { Unit } = sim.units.data
  const walkable = [...map.blocked.keys()].filter((cell) => !map.blocked[cell])
  const sides = playing.map((): Side => ({ seen: [], lost: 0, still: 0 }))
  const steps = job.minutes * 60 * TICKS
  for (let tick = 1; tick <= steps; tick++) {
    if (sim.winner < 0) sim.step()
    for (const [k, player] of playing.entries()) {
      const side = sides[k]!
      // Cuando un bando se rinde, los suyos caen sin que nadie los derribe.
      if (sim.winner < 0) side.lost += sim.events.filter((event) => event.kind === 'died' && event.player === player && event.type === SCOUT && event.from >= 0).length
      if (tick % GLANCE === 0) {
        const scout = sim.units.all.find((id) => Unit.player[id] === player && Unit.type[id] === SCOUT)
        if (scout !== undefined && !sim.units.isMoving(scout)) side.still += GLANCE / steps
      }
      if (MARKS.some((mark) => mark * 60 * TICKS === tick)) side.seen.push(walkable.filter((cell) => sim.sight.ever[player]![cell]).length / walkable.length)
    }
  }
  return { job, sides }
}

if (isMainThread) {
  const [players = 'normal-nadie', amount = '3', minutes = '5'] = process.argv.slice(2)
  const jobs = MAP_SIZES.flatMap((tamano) =>
    MAP_TYPES.flatMap((tipo) => Array.from({ length: Number(amount) }, (_, k): Job => ({ tamano, tipo, semilla: `explora-${k}`, players: players.split('-'), minutes: Number(minutes) }))),
  )
  const results: Result[] = []
  // Primero los mapas grandes, que son los que más tardan.
  const pending = jobs.toReversed().values()
  const line = async () => {
    for (const job of pending) {
      results.push(
        await new Promise<Result>((resolve, reject) => {
          new Worker(new URL(import.meta.url), { workerData: job }).once('message', resolve).once('error', reject)
        }),
      )
    }
  }
  // Con la mitad de los núcleos: así el equipo sigue sirviendo para otra cosa.
  await Promise.all(Array.from({ length: Math.max(1, availableParallelism() >> 1) }, line))

  const percent = (share: number) => `${Math.round(share * 100)} %`.padStart(6)
  const meanOf = (list: readonly number[]) => list.reduce((a, b) => a + b, 0) / list.length
  const marks = MARKS.filter((mark) => mark <= Number(minutes))
  console.log(`${'visto al minuto'.padEnd(16)}${marks.map((mark) => String(mark).padStart(6)).join('')}  parado  caídos`)
  const show = (name: string, chosen: readonly Result[]) => {
    const sides = chosen.flatMap((result) => result.sides)
    console.log(`${name.padEnd(16)}${marks.map((_, k) => percent(meanOf(sides.map(({ seen }) => seen[k]!)))).join('')}  ${percent(meanOf(sides.map(({ still }) => still)))}  ${String(sides.reduce((sum, { lost }) => sum + lost, 0)).padStart(6)}`)
  }
  for (const size of MAP_SIZES) show(size, results.filter(({ job }) => job.tamano === size))
  for (const type of MAP_TYPES) show(type, results.filter(({ job }) => job.tipo === type))
  show('todos', results)
  const least = ({ sides }: Result) => Math.min(...sides.map(({ seen }) => seen.at(-1)!))
  console.log('Donde menos han visto al acabar:')
  for (const result of results.toSorted((a, b) => least(a) - least(b)).slice(0, 3)) console.log(`  ${result.job.tamano} ${result.job.tipo} ${result.job.semilla}${percent(least(result))}`)
} else {
  parentPort!.postMessage(play(workerData as Job))
}

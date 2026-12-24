/**
 * Partidas enteras entre rivales automáticos: comprueba que todas acaban, que nadie se queda
 * parado y que cada dificultad gana a la que tiene debajo.
 *
 * Uso: node tools/try-matches.ts [duelos] [mapas por terreno] [prefijo de las semillas] [minutos] [tamaño]
 *   node tools/try-matches.ts dificil-normal,normal-facil 4
 */
import { availableParallelism } from 'node:os'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'
import type { Difficulty } from '../src/sim/ai/levels.ts'
import { START, VILLAGER } from '../src/sim/economy/rules.ts'
import { generateMap } from '../src/sim/map/generate.ts'
import { normalizeSettings } from '../src/sim/map/settings.ts'
import { MAP_TYPES, type MapType } from '../src/sim/map/types.ts'
import { InstantPaths, type PathQuery } from '../src/sim/paths/service.ts'
import { Simulation, TICKS } from '../src/sim/simulation.ts'
import { Task } from '../src/sim/units.ts'

interface Job {
  tipo: MapType
  semilla: string
  tamano: string
  minutes: number
  /** Quién juega en cada base; `nadie` se queda quieto. */
  players: (Difficulty | 'nadie')[]
}

interface Result {
  job: Job
  winner: number
  minute: number
  /** Minuto del primer golpe a cada bando, y habitantes de cada uno cada cinco minutos. */
  hurt: number[]
  growth: string[]
  ages: number[][]
  tally: string[]
  idle: number
  cost: number
  worst: number
}

/** Cuenta aparte lo que cuestan las rutas: en el juego van en otro hilo y no frenan los pasos. */
class TimedPaths extends InstantPaths {
  spent = 0

  override request(id: number, query: PathQuery): void {
    const start = performance.now()
    super.request(id, query)
    this.spent += performance.now() - start
  }
}

function play(job: Job): Result {
  const map = generateMap(normalizeSettings({ semilla: job.semilla, tipo: job.tipo, tamano: job.tamano, jugadores: job.players.length }))
  const rivals = Object.fromEntries(job.players.flatMap((level, player) => (level === 'nadie' ? [] : [[player, level]])))
  let paths!: TimedPaths
  const sim = new Simulation(map, (grid) => (paths = new TimedPaths(grid)), { fog: true, rivals })
  for (const { jugador, x, y } of map.bases) {
    sim.found('centro', jugador, x, y)
    sim.spawn(jugador, Array.from({ length: START.aldeanos }, () => 'aldeano'), x + 0.5, y + 4.6)
  }
  sim.begin()
  const { Unit, Job: Work } = sim.units.data
  const hurt = job.players.map(() => NaN)
  const ages = job.players.map(() => [] as number[])
  const growth = job.players.map(() => '')
  const still = new Map<number, number>()
  let idle = 0
  let spent = 0
  let worst = 0
  const steps = job.minutes * 60 * TICKS
  while (sim.winner < 0 && sim.tick < steps) {
    const start = performance.now()
    paths.spent = 0
    sim.step()
    const cost = performance.now() - start - paths.spent
    spent += cost
    // Los primeros pasos incluyen la puesta en marcha del motor.
    if (sim.tick > 200) worst = Math.max(worst, cost)
    const minute = sim.tick / TICKS / 60
    for (const event of sim.events) {
      if (event.kind === 'hurt' && Number.isNaN(hurt[event.player])) hurt[event.player] = Math.round(minute * 10) / 10
      if (event.kind === 'aged') ages[event.player]!.push(Math.round(minute * 10) / 10)
    }
    if (sim.tick % TICKS) continue
    if (sim.tick % (300 * TICKS) === 0) for (const k of growth.keys()) growth[k] += ` ${sim.units.all.filter((id) => Unit.player[id] === k && Unit.type[id] === VILLAGER).length}+${sim.units.all.filter((id) => Unit.player[id] === k && Unit.type[id] !== VILLAGER).length}`
    for (const id of sim.units.all) {
      if (Unit.type[id] !== VILLAGER || Work.task[id] !== Task.None || sim.units.isMoving(id) || job.players[Unit.player[id]!] === 'nadie') still.delete(id)
      else {
        still.set(id, (still.get(id) ?? 0) + 1)
        if (still.get(id) === 30) idle++
      }
    }
  }
  const tally = sim.economy.players.map(({ tally: { trained, lost, killed, built, razed, gathered } }) => `${trained}e ${killed}/${lost} ${built}c ${razed}d ${gathered}r`)
  return { job, winner: sim.winner, minute: Math.round((sim.tick / TICKS / 60) * 10) / 10, hurt, growth, ages, tally, idle, cost: spent / sim.tick, worst }
}

if (isMainThread) {
  const [duels = 'dificil-normal,normal-facil,dificil-facil', amount = '2', prefix = 'duelo', minutes = '45', tamano = 'mediano'] = process.argv.slice(2)
  const jobs = duels.split(',').flatMap((duel) =>
    MAP_TYPES.flatMap((tipo) =>
      Array.from({ length: Number(amount) }, (_, k): Job => {
        const players = duel.split('-') as Job['players']
        // En la mitad de los mapas se cambian de sitio.
        return { tipo, semilla: `${prefix}-${k}`, tamano, minutes: Number(minutes), players: k % 2 ? players.toReversed() : players }
      }),
    ),
  )
  const results: Result[] = []
  const pending = jobs.values()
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
  results.sort((a, b) => a.job.players.toSorted().join().localeCompare(b.job.players.toSorted().join()) || MAP_TYPES.indexOf(a.job.tipo) - MAP_TYPES.indexOf(b.job.tipo) || a.job.semilla.localeCompare(b.job.semilla))
  const score = new Map<string, number>()
  for (const { job, winner, minute, hurt, growth, ages, tally, idle, cost, worst } of results) {
    const name = job.players.toSorted().join('-')
    const result = winner < 0 ? 'SIN ACABAR' : job.players[winner]!
    score.set(`${name}: ${result}`, (score.get(`${name}: ${result}`) ?? 0) + 1)
    console.log(`${job.tipo.padEnd(8)} ${job.semilla.padEnd(9)} ${name.padEnd(16)} gana ${String(result).padEnd(10)} min ${String(minute).padEnd(5)}${idle ? ` parados ${idle}` : ''} · ${cost.toFixed(2)} ms, peor ${worst.toFixed(0)}`)
    for (const [k, level] of job.players.entries()) console.log(`    ${level.padEnd(8)} edades ${ages[k]!.join(' ') || '—'} · primer golpe ${hurt[k]} · ${tally[k]} · gente${growth[k]}`)
  }
  for (const [name, count] of [...score].sort()) console.log(`${name} ${count}`)
} else {
  parentPort!.postMessage(play(workerData as Job))
}

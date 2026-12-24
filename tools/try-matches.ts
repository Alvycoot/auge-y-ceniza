/**
 * Partidas enteras entre rivales automáticos: comprueba que todas acaban, que nadie se queda
 * parado y que cada dificultad gana a la que tiene debajo.
 *
 * Uso: node tools/try-matches.ts [duelos] [mapas por terreno] [prefijo de las semillas] [minutos] [tamaño]
 *   node tools/try-matches.ts dificil-normal,normal-facil 4
 * Cada bando puede llevar su civilización, y `civs` enfrenta a todas con todas en difícil:
 *   node tools/try-matches.ts dificil:romanos-dificil:egipcios 4
 *   node tools/try-matches.ts civs 4 civ 26
 * Entre iguales casi nadie gana a tiempo: lo que dice quién va mejor es la parte de la riqueza
 * que tiene cada uno al final, contando tropas, edificios y reservas. Lo justo es un 50 %.
 */
import { availableParallelism } from 'node:os'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'
import type { Difficulty } from '../src/sim/ai/levels.ts'
import { CIV_IDS, type CivId } from '../src/sim/civs.ts'
import { BUILDING_COST, START, UNIT_COST, VILLAGER } from '../src/sim/economy/rules.ts'
import { generateMap } from '../src/sim/map/generate.ts'
import { normalizeSettings } from '../src/sim/map/settings.ts'
import { MAP_TYPES, type MapType } from '../src/sim/map/types.ts'
import { InstantPaths, type PathQuery } from '../src/sim/paths/service.ts'
import { Simulation, TICKS } from '../src/sim/simulation.ts'
import { Task, UNIT_TYPES } from '../src/sim/units.ts'

interface Job {
  tipo: MapType
  semilla: string
  tamano: string
  minutes: number
  /** Quién juega en cada base, con su civilización si la tiene; `nadie` se queda quieto. */
  players: string[]
}

interface Result {
  job: Job
  winner: number
  minute: number
  /** Minuto del primer golpe a cada bando, y habitantes de cada uno cada cinco minutos. */
  hurt: number[]
  growth: string[]
  ages: number[][]
  /** Parte de la riqueza de todos que tiene cada uno, y las tropas que ha entrenado. */
  share: number[]
  trained: string[]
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
  const sides = job.players.map((name) => name.split(':') as [Difficulty | 'nadie', CivId?])
  const rivals = Object.fromEntries(sides.flatMap(([level], player) => (level === 'nadie' ? [] : [[player, level]])))
  const civs = sides.map(([, civ]) => civ ?? null)
  let paths!: TimedPaths
  const sim = new Simulation(map, (grid) => (paths = new TimedPaths(grid)), { fog: true, rivals, civs })
  for (const { jugador, x, y } of map.bases) {
    sim.found('centro', jugador, x, y)
    sim.spawn(jugador, Array.from({ length: START.aldeanos }, () => 'aldeano'), x + 0.5, y + 4.6)
  }
  sim.begin()
  const { Unit, Job: Work } = sim.units.data
  const hurt = job.players.map(() => NaN)
  const ages = job.players.map(() => [] as number[])
  const growth = job.players.map(() => '')
  const trained = job.players.map(() => new Map<string, number>())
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
      if (event.kind === 'trained') trained[event.player]!.set(event.unit, (trained[event.player]!.get(event.unit) ?? 0) + 1)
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
  const total = (cost: readonly number[]) => cost.reduce((a, b) => a + b, 0)
  const wealth = sim.economy.players.map(({ stock }) => total(stock))
  for (const id of sim.units.all) wealth[Unit.player[id]!]! += total(UNIT_COST[Unit.type[id]!]!)
  for (const { player, type, done } of sim.economy.buildings.all) if (done) wealth[player]! += total(BUILDING_COST[type])
  const share = wealth.map((mine, k) => (sim.winner < 0 ? mine / total(wealth) : k === sim.winner ? 1 : 0))
  const tally = sim.economy.players.map(({ tally: { trained, lost, killed, built, razed, gathered } }) => `${trained}e ${killed}/${lost} ${built}c ${razed}d ${gathered}r`)
  return { job, winner: sim.winner, minute: Math.round((sim.tick / TICKS / 60) * 10) / 10, hurt, growth, ages, share, trained: trained.map((list) => UNIT_TYPES.flatMap((type) => (list.has(type) ? [`${type.slice(0, 3)} ${list.get(type)}`] : [])).join(' ')), tally, idle, cost: spent / sim.tick, worst }
}

if (isMainThread) {
  const [duels = 'dificil-normal,normal-facil,dificil-facil', amount = '2', prefix = 'duelo', minutes = '45', tamano = 'mediano'] = process.argv.slice(2)
  const everyone = CIV_IDS.flatMap((a, k) => CIV_IDS.slice(k + 1).map((b) => `dificil:${a}-dificil:${b}`))
  const jobs = (duels === 'civs' ? everyone : duels.split(',')).flatMap((duel) =>
    MAP_TYPES.flatMap((tipo) =>
      Array.from({ length: Number(amount) }, (_, k): Job => {
        const players = duel.split('-')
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
  const shares = new Map<string, number[]>()
  for (const { job, winner, minute, hurt, growth, ages, share, trained, tally, idle, cost, worst } of results) {
    const name = job.players.toSorted().join('-')
    const result = winner < 0 ? 'SIN ACABAR' : job.players[winner]!
    score.set(`${name}: ${result}`, (score.get(`${name}: ${result}`) ?? 0) + 1)
    console.log(`${job.tipo.padEnd(8)} ${job.semilla.padEnd(9)} ${name.padEnd(16)} gana ${String(result).padEnd(16)} min ${String(minute).padEnd(5)}${idle ? ` parados ${idle}` : ''} · ${cost.toFixed(2)} ms, peor ${worst.toFixed(0)}`)
    for (const [k, level] of job.players.entries()) console.log(`    ${level.padEnd(16)} edades ${ages[k]!.join(' ') || '—'} · primer golpe ${hurt[k]} · ${tally[k]} · gente${growth[k]} · ${trained[k]} · ${Math.round(share[k]! * 100)} %`)
    for (const [k, level] of job.players.entries()) shares.set(`${name}: ${level}`, [...(shares.get(`${name}: ${level}`) ?? []), share[k]!])
  }
  for (const [name, count] of [...score].sort()) console.log(`${name} ${count}`)
  console.log('Parte de la riqueza al final')
  for (const [name, list] of [...shares].sort()) {
    const mean = list.reduce((a, b) => a + b, 0) / list.length
    // Lo que puede bailar la media solo por la suerte.
    const luck = Math.sqrt(list.reduce((sum, x) => sum + (x - mean) ** 2, 0) / list.length / Math.max(1, list.length - 1))
    console.log(`${name} ${Math.round(mean * 100)} % ± ${Math.round(luck * 100)}`)
  }
} else {
  parentPort!.postMessage(play(workerData as Job))
}

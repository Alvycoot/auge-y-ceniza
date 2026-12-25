/**
 * Prueba de resistencia de la economía: un jugador automático recolecta, construye y pasa de
 * edad en muchos mapas, y se cuentan los aldeanos que se quedan atascados o metidos en un muro.
 *
 * Uso: node tools/try-economy.ts [mapas por terreno] [prefijo de las semillas] [minutos]
 *
 * Los tiempos sirven para ajustar costes y ritmos: son los de alguien ordenado, sin prisas.
 */
import { availableParallelism } from 'node:os'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'
import { plotsAround } from '../src/sim/ai/plots.ts'
import { distanceTo, type Building } from '../src/sim/economy/buildings.ts'
import { accepts, AGES, BUILDINGS, isWalkable, type BuildingType } from '../src/sim/economy/rules.ts'
import { generateMap } from '../src/sim/map/generate.ts'
import { normalizeSettings } from '../src/sim/map/settings.ts'
import { MAP_TYPES, RESOURCES, type MapType, type ResourceId } from '../src/sim/map/types.ts'
import { InstantPaths } from '../src/sim/paths/service.ts'
import { Simulation, TICKS } from '../src/sim/simulation.ts'
import { Task, UNIT_TYPES, type UnitType } from '../src/sim/units.ts'

interface Job {
  tipo: MapType
  semilla: string
  minutes: number
}

interface Result {
  job: Job
  /** Minuto en que se alcanza cada meta, o `NaN`. */
  goals: Record<string, number>
  stock: number[]
  population: number
  buildings: number
  faults: Record<'atascados' | 'en un muro' | 'parados', number>
  cost: number
}

const kindOf = (id: ResourceId) => RESOURCES.indexOf(id)
const typeOf = (type: UnitType) => UNIT_TYPES.indexOf(type)
/** Reparto de los aldeanos: comida, madera, oro y piedra. */
const SHARE = [0.52, 0.28, 0.15, 0.05]

/** Un almacén a menos de estas casillas de un recurso ya le sirve. */
const NEAR = 6

/** Jugador automático: cada segundo mira qué falta y da las órdenes que daría una persona. */
class Bot {
  readonly sim: Simulation
  readonly base: { x: number; y: number }
  /** A qué recurso se mandó a cada uno la última vez. Si sigue parado es que allí no cabía nadie más. */
  private readonly asked = new Map<number, number>()

  constructor(sim: Simulation, base: { x: number; y: number }) {
    this.sim = sim
    this.base = base
  }

  get mine(): Building[] {
    return [...this.sim.economy.buildings.all].filter(({ player }) => player === 0)
  }

  get villagers(): number[] {
    const { type, player } = this.sim.units.data.Unit
    return this.sim.units.all.filter((id) => player[id] === 0 && type[id] === typeOf('aldeano'))
  }

  think(): void {
    const { economy, units } = this.sim
    const me = economy.players[0]!
    const { mine, villagers } = this
    const { task } = units.data.Job
    const count = (type: BuildingType) => mine.filter((b) => b.type === type).length
    const center = mine.find(({ type }) => type === 'centro')!

    // Al llegar a cierto tamaño deja de gastar y ahorra para la edad siguiente.
    const saving = me.age + 1 < AGES.length && !me.advancing && villagers.length >= 20 + me.age * 12
    if (saving) this.sim.order({ kind: 'advance', player: 0, building: center.id })
    else if (villagers.length + center.queue.length < 45 && center.queue.length < 2) this.sim.order({ kind: 'train', player: 0, building: center.id, unit: 'aldeano' })

    const pending = mine.filter(({ done }) => !done)
    const builder = () => [this.closest(villagers.filter((id) => task[id] !== Task.Build), this.base)]
    if (pending.length < 2 && !(saving && me.stock[1]! < 150)) {
      const space = me.room - me.population
      const wanted: BuildingType | null =
        space <= 3 + villagers.length / 8 && !pending.some(({ type }) => type === 'casa') ? 'casa'
        : villagers.length >= 16 && !count('cuartel') ? 'cuartel'
        : me.age >= 1 && !count('galeria') ? 'galeria'
        : me.age >= 1 && !count('establo') ? 'establo'
        : me.age >= 2 && !count('taller') ? 'taller'
        : null
      if (wanted) this.raise(wanted, builder(), this.base, 8)
      for (const kind of [kindOf('madera'), kindOf('comida'), kindOf('oro'), kindOf('piedra')]) {
        const node = this.nearestNode(kind)
        if (node < 0 || villagers.length < 8) continue
        const at = this.nodeAt(node)
        if (mine.some((b) => accepts(b.type, kind) && distanceTo(b, at.x, at.y) < NEAR)) continue
        if (this.raise(kind === kindOf('comida') ? 'molino' : 'almacen', builder(), at, 2, NEAR)) break
      }
    }

    const working = [0, 0, 0, 0]
    const { Job } = units.data
    for (const id of villagers) {
      if (task[id] === Task.Gather) working[economy.nodes.kind[Job.target[id]!]!]!++
      else if (task[id] === Task.Farm) working[0]!++
    }
    const byLack = () => SHARE.map((share, kind) => ({ kind, lack: share * villagers.length - working[kind]! })).sort((a, b) => b.lack - a.lack)
    const idle = villagers.filter((id) => !task[id] && !units.isMoving(id))
    const spare = byLack().at(-1)!
    if (idle.length === 0 && spare.lack < -1.5) {
      // Sobra gente en un sitio: uno se cambia.
      const moved = villagers.find((id) => task[id] === Task.Gather && economy.nodes.kind[Job.target[id]!] === spare.kind && !Job.load[id])
      if (moved !== undefined) idle.push(moved)
      working[spare.kind]!--
    }
    for (const id of idle) {
      for (const { kind, lack } of byLack()) {
        // A quien ya trabajaba solo se le cambia si hace falta en otro sitio.
        if (task[id] && lack < 0.5) break
        const node = this.nearestNode(kind)
        const full = !task[id] && this.asked.get(id) === kind
        if (node >= 0 && !full) {
          this.sim.order({ kind: 'gather', player: 0, units: [id], node })
          this.asked.set(id, kind)
          working[kind]!++
          break
        }
        this.asked.delete(id)
        if (kind !== kindOf('comida')) continue
        const free = mine.find((b) => isWalkable(b.type) && b.done && b.farmer < 0)
        if (free) this.sim.order({ kind: 'work', player: 0, units: [id], building: free.id })
        else if (pending.filter(({ type }) => type === 'cultivo').length < 2 && me.stock[1]! >= BUILDINGS.cultivo.coste.madera!) this.plant([id], center)
        else continue
        working[kind]!++
        break
      }
    }

    for (const b of mine) {
      if (!b.done || b.queue.length || saving || villagers.length < 24) continue
      for (const unit of BUILDINGS[b.type].entrena ?? []) if (unit !== 'aldeano') this.sim.order({ kind: 'train', player: 0, building: b.id, unit })
    }
  }

  nodeAt(node: number) {
    const { x, y } = this.sim.economy.nodes
    return { x: x[node]! + 0.5, y: y[node]! + 0.5 }
  }

  /** El recurso de una clase más cercano a la base, si queda alguno a mano. */
  nearestNode(kind: number): number {
    const { nodes } = this.sim.economy
    let best = -1
    let nearest = 30
    for (let node = 0; node < nodes.count; node++) {
      if (nodes.kind[node] !== kind || !nodes.has(node)) continue
      const far = Math.hypot(nodes.x[node]! - this.base.x, nodes.y[node]! - this.base.y)
      if (far >= nearest) continue
      nearest = far
      best = node
    }
    return best
  }

  closest(ids: number[], { x, y }: { x: number; y: number }): number {
    const { Position } = this.sim.units.data
    return ids.toSorted((a, b) => Math.hypot(Position.x[a]! - x, Position.y[a]! - y) - Math.hypot(Position.x[b]! - x, Position.y[b]! - y))[0]!
  }

  /** Un cultivo más: pegado al centro, dos por lado, y cerca cuando ya no quepan. */
  plant(units: number[], center: Building): void {
    const plot = plotsAround(center).find(({ x, y }) => this.sim.economy.site(0, 'cultivo', x, y).problem === null)
    if (plot) this.sim.order({ kind: 'build', player: 0, units, type: 'cultivo', ...plot, later: false })
    else this.raise('cultivo', units, this.base, 3)
  }

  /** Construye lo más cerca posible de un punto, dejando un margen y sin irse muy lejos. ¿Ha encontrado sitio? */
  raise(type: BuildingType, units: number[], { x, y }: { x: number; y: number }, margin: number, reach = 28): boolean {
    const { economy } = this.sim
    if (units[0] === undefined || economy.refusesBuilding(0, type)) return false
    const half = BUILDINGS[type].lado / 2
    let best: { x: number; y: number } | null = null
    let nearest = reach
    for (let ty = Math.floor(y - 20); ty < y + 20; ty++) {
      for (let tx = Math.floor(x - 20); tx < x + 20; tx++) {
        const far = Math.hypot(tx + half - x, ty + half - y)
        // Cerca de casa, pero sin tapar los caminos de las minas.
        if (far < margin || far >= nearest || (type !== 'cultivo' && margin > 4 && (tx + ty) % 2)) continue
        if (economy.site(0, type, tx, ty).problem) continue
        nearest = far
        best = { x: tx, y: ty }
      }
    }
    if (best) this.sim.order({ kind: 'build', player: 0, units, type, ...best, later: false })
    return best !== null
  }
}

function play(job: Job): Result {
  const map = generateMap(normalizeSettings({ semilla: job.semilla, tipo: job.tipo, tamano: 'mediano', jugadores: 2 }))
  const sim = new Simulation(map, (grid) => new InstantPaths(grid))
  const base = map.bases[0]!
  sim.found('centro', 0, base.x, base.y)
  sim.spawn(0, Array.from({ length: 5 }, () => 'aldeano'), base.x, base.y + 4.6)
  const bot = new Bot(sim, base)
  const { Position, Job, Unit } = sim.units.data
  const goals: Record<string, number> = { '10 ald': NaN, '20 ald': NaN, '30 ald': NaN, [AGES[1]!.corto]: NaN, [AGES[2]!.corto]: NaN }
  const faults = { atascados: 0, 'en un muro': 0, parados: 0 }
  const seen = new Map<number, { x: number; y: number; load: number; job: number; since: number }>()
  let spent = 0
  const steps = job.minutes * 60 * TICKS
  for (let t = 1; t <= steps; t++) {
    if (t % TICKS === 0) bot.think()
    const start = performance.now()
    sim.step()
    spent += performance.now() - start
    if (t % TICKS) continue
    const reach = (name: string, done: boolean) => {
      if (done && Number.isNaN(goals[name])) goals[name] = Math.round((t / TICKS / 60) * 10) / 10
    }
    const villagers = bot.villagers.length
    reach('10 ald', villagers >= 10)
    reach('20 ald', villagers >= 20)
    reach('30 ald', villagers >= 30)
    reach(AGES[1]!.corto, sim.economy.players[0]!.age >= 1)
    reach(AGES[2]!.corto, sim.economy.players[0]!.age >= 2)
    for (const id of sim.units.all) {
      if (Unit.type[id] !== typeOf('aldeano')) continue
      const x = Position.x[id]!
      const y = Position.y[id]!
      const last = seen.get(id)
      const load = Job.load[id]!
      // Trabajando de verdad cambia de carga o levanta algo; de camino, se mueve.
      if (!last || Math.hypot(last.x - x, last.y - y) > 0.3 || last.load !== load || last.job !== Job.task[id] || (Job.busy[id] && Job.task[id] === Task.Build)) seen.set(id, { x, y, load, job: Job.task[id]!, since: t })
      else if (t - last.since === 15 * TICKS) faults[Job.task[id] ? 'atascados' : 'parados']++
      if (sim.grid.blocked[Math.floor(y) * map.size + Math.floor(x)] === 1) faults['en un muro']++
    }
  }
  const me = sim.economy.players[0]!
  return { job, goals, stock: me.stock, population: me.population, buildings: bot.mine.length, faults, cost: spent / steps }
}

if (isMainThread) {
  const [amount = '6', prefix = 'aguante', minutes = '15'] = process.argv.slice(2)
  const jobs = MAP_TYPES.flatMap((tipo) => Array.from({ length: Number(amount) }, (_, k): Job => ({ tipo, semilla: `${prefix}-${k}`, minutes: Number(minutes) })))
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
  results.sort((a, b) => MAP_TYPES.indexOf(a.job.tipo) - MAP_TYPES.indexOf(b.job.tipo) || a.job.semilla.localeCompare(b.job.semilla))
  for (const { job, goals, stock, population, buildings, faults, cost } of results) {
    const times = Object.entries(goals).map(([name, minute]) => `${name} ${Number.isNaN(minute) ? '—' : minute}`).join(' · ')
    const wrong = Object.entries(faults).filter(([, count]) => count > 0).map(([fault, count]) => `${fault} ${count}`).join(', ')
    console.log(`${job.tipo.padEnd(8)} ${job.semilla.padEnd(10)} ${times} · hab ${population} · edif ${buildings} · queda ${stock.join('/')} · ${cost.toFixed(2)} ms${wrong ? `  ← ${wrong}` : ''}`)
  }
} else {
  parentPort!.postMessage(play(workerData as Job))
}

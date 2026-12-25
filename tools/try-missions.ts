/**
 * Las misiones de la campaña, jugadas solas de principio a fin: dice cuántas se ganan, en qué
 * minuto y con qué objetivos.
 *
 * Uso: node tools/try-missions.ts [misiones] [dificultades] [partidas de cada una] [detalle]
 *   node tools/try-missions.ts vado,paso normal 6 detalle
 * Cada dificultad la juega quien le toca: la fácil, alguien que empieza; la normal, quien ya
 * conoce el juego; la difícil, quien juega bien. Con `dificil:medio` se cambia quién juega.
 *
 * No juegan como una persona: no explotan un paso estrecho ni guardan la partida. Sirven para
 * comparar cambios y para saber que cada misión se puede ganar.
 */
import { availableParallelism } from 'node:os'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'
import { FORT, gapBetween, middleOf, worthOf, type Board, type Point } from '../src/sim/ai/camp.ts'
import { DIFFICULTIES, LEVELS, type Difficulty, type Level } from '../src/sim/ai/levels.ts'
import { Rival } from '../src/sim/ai/rival.ts'
import { distanceTo } from '../src/sim/economy/buildings.ts'
import { VILLAGER } from '../src/sim/economy/rules.ts'
import { generateMap } from '../src/sim/map/generate.ts'
import { MISSION_IDS, MISSIONS, rivalsOf, type MissionId, type Objective, type When } from '../src/sim/missions/mission.ts'
import { InstantPaths } from '../src/sim/paths/service.ts'
import { createRng } from '../src/sim/random.ts'
import { Simulation, TICKS } from '../src/sim/simulation.ts'
import { CIVIL, UNIT_TYPES } from '../src/sim/units.ts'

type Player = 'novato' | 'medio' | 'experto'

/** Cómo juega cada uno. */
interface Skill {
  /** Lo que cambia de cómo lleva la casa el rival automático. */
  level: Level
  /** Tropa que junta por minuto, en soldados, y minuto en el que empieza a pensar en ello. */
  rate: number
  lag: number
  /** No sale hasta ser tantas veces más fuerte que lo que hay donde va. */
  margin: number
  /** Da media vuelta si lo que tiene delante es tantas veces más fuerte. */
  retreat: number
  /** Parte del ejército que deja en casa al salir. */
  guard: number
  /** Escolta con cuidado: limpia el camino antes de mover las carretas. */
  careful: boolean
}

const SKILLS: Record<Player, Skill> = {
  novato: {
    level: { ...LEVELS.facil, pausa: 5, aldeanos: [12, 18, 24], avance: [12, 17], edades: [5, 14], cuartel: 8, escuelas: [1, 2, 4], tropas: [14, 30, 55], torres: [0, 0, 0] },
    rate: 0.9,
    lag: 2.5,
    margin: 1.15,
    retreat: Infinity,
    guard: 0,
    careful: false,
  },
  medio: {
    level: { ...LEVELS.normal, pausa: 3, aldeanos: [18, 28, 38], avance: [15, 26], edades: [3, 9], cuartel: 10, escuelas: [1, 3, 5], tropas: [16, 34, 60] },
    rate: 1.7,
    lag: 2,
    margin: 1.4,
    retreat: 1.8,
    guard: 0.2,
    careful: true,
  },
  experto: {
    level: { ...LEVELS.dificil, tropas: [20, 60, 120], centros: 1 },
    rate: 2.6,
    lag: 1.5,
    margin: 1.4,
    retreat: 1.4,
    guard: 0.15,
    careful: true,
  },
}
const USUAL: Record<Difficulty, Player> = { facil: 'novato', normal: 'medio', dificil: 'experto' }

/** Casillas alrededor de un sitio que cuentan como suyas, y alrededor de la base. */
const PLACE = 16
const FIELD = 14
const HOME = 17
/** Los dos caminos de la escolta: qué carretas mueve en cada tramo y hasta dónde. La 0 está en la salida; la 1, en el lago; la 2, en la granja. */
type Leg = readonly [who: 'todas' | readonly number[], to: string | readonly [number, number]]
const ROADS: Record<string, readonly Leg[]> = {
  poniente: [[[2], 'salida'], [[1], 'bajada'], [[0, 2], 'bajada'], ['todas', 'puerta'], ['todas', [45, 66]], ['todas', 'revuelta'], ['todas', 'campamento']],
  levante: [[[1], 'salida'], [[2], 'granja'], [[0, 1], 'granja'], ['todas', 'levante'], ['todas', 'agua'], ['todas', 'cruce'], ['todas', 'vuelta'], ['todas', 'campamento']],
}

interface Job {
  mission: MissionId
  difficulty: Difficulty
  player: Player
  turn: number
}

interface Result {
  job: Job
  won: boolean | null
  reason: string
  minute: number
  extras: string[]
  /** Minuto en el que se cumple cada objetivo, y lo que pasa por el camino. */
  goals: string[]
  notes: string[]
  growth: string
  tally: string
}

/** Quien juega: la casa la lleva como el rival automático, y las salidas las decide mirando los objetivos. */
class Bot {
  private readonly sim: Simulation
  private readonly skill: Skill
  private readonly rival: Rival | null
  private readonly home: Point | null
  private readonly away = new Set<number>()
  private readonly road: readonly Leg[]
  private leg = 0
  /** Las carretas, por su orden; -1, la que ha caído. */
  private carts: number[] = []
  private fetched = false
  private readonly joined = new Set<number>()
  private quiet = 0
  private back = false
  private aim = ''
  /** En qué momento de cada dos segundos mira la partida. Sin esto, las escoltas por el mismo camino salían todas iguales. */
  private readonly phase: number
  private sent = 0
  /** Desde cuándo está abierto cada objetivo sin que se atreva. */
  private readonly since = new Map<string, number>()
  /** Lo que ha aprendido a golpes: la fuerza que cree que hace falta en cada sitio. */
  private readonly fear = new Map<string, number>()
  readonly notes: string[] = []

  constructor(sim: Simulation, skill: Skill, seed: string) {
    this.sim = sim
    const rng = createRng(seed)
    this.phase = Math.floor(createRng(`${seed}-fase`).next() * 2 * TICKS)
    // Dos personas que juegan igual de bien no hacen lo mismo.
    this.skill = { ...skill, rate: skill.rate * rng.range(0.85, 1.15), lag: skill.lag * rng.range(0.7, 1.3), margin: skill.margin * rng.range(0.85, 1.2) }
    this.road = ROADS[rng.next() < 0.5 ? 'poniente' : 'levante']!
    const base = sim.map.bases.find(({ jugador }) => jugador === 0)!
    const isSettled = [...sim.economy.buildings.all].some(({ player, type }) => player === 0 && type === 'centro')
    this.home = isSettled ? { x: base.x + 0.5, y: base.y + 0.5 } : null
    const { map, units, economy, sight } = sim
    const board: Board = { map, units, economy, sight, ground: Reflect.get(sim, 'ground') as Board['ground'], order: (command) => sim.order(command), isLed: (id) => this.away.has(id), moodOf: (id: number) => sim.moodOf(id) }
    this.rival = this.home && new Rival(board, 0, 'normal')
    if (!this.rival) return
    const { self, warband } = this.rival as unknown as { self: { level: Level }; warband: object }
    const people = rng.range(0.85, 1.1)
    self.level = { ...skill.level, aldeanos: skill.level.aldeanos.map((amount) => Math.round(amount * people)), edades: sim.script!.rules.id === 'lumbre' ? [99, 99] : skill.level.edades }
    Object.assign(this.rival, { every: Math.round(skill.level.pausa * rng.range(0.9, 1.4) * TICKS) })
    // Las salidas son cosa de aquí; el resto del ejército defiende la casa.
    Object.assign(warband, { prepare: () => {}, quota: (tick: number) => Math.max(0, tick / TICKS / 60 - this.skill.lag) * this.skill.rate })
    if (sim.script!.rules.id === 'vado' && skill.careful) Object.assign(warband, { muster: { ...sim.script!.placeOf(['vado', 1, -6])! } })
  }

  step(): void {
    const { sim } = this
    const { tick, script } = sim
    for (const event of sim.events) {
      if (event.kind !== 'died') continue
      this.away.delete(event.unit)
      this.joined.delete(event.unit)
      const cart = this.carts.indexOf(event.unit)
      if (cart >= 0) this.carts[cart] = -1
    }
    this.rival?.step(tick, sim.events)
    if (tick === 8 * TICKS && script!.awaits('camara')) sim.order({ kind: 'signal', player: 0, what: 'camara' })
    if ((tick + this.phase) % (2 * TICKS)) return
    if (this.home) this.campaign()
    else this.escort()
  }

  private note(text: string): void {
    this.notes.push(`${(this.sim.tick / TICKS / 60).toFixed(1)} ${text}`)
  }

  private worthNear(player: number, at: Point, reach: number): number {
    const { units, economy } = this.sim
    const { Unit, Position } = units.data
    const ids = units.all.filter((id) => Unit.player[id] === player && !CIVIL[Unit.type[id]!] && gapBetween({ x: Position.x[id]!, y: Position.y[id]! }, at) < reach)
    let sum = worthOf(units, ids)
    if (player) for (const { player: owner, type, done, ...building } of economy.buildings.all) if (owner === player && done && FORT[type] && distanceTo({ type, ...building } as never, at.x, at.y) < reach * 0.8) sum += FORT[type]!
    return sum
  }

  /** Los objetivos abiertos a los que hay que ir, con la fuerza que hace falta en cada uno. */
  private targets(): { id: string; x: number; y: number; need: number }[] {
    const script = this.sim.script!
    const open = script.mission.objetivos.filter(({ id }) => script.goals.get(id)!.state === 'abierto')
    return open.flatMap((objective) => this.placesOf(objective).map((at) => ({ id: objective.id, ...at, need: Math.max(4, (this.worthNear(1, at, PLACE) + this.towersNear(at) * (this.siege >= 2 ? 0 : 6) + this.helpFor(at)) * this.boldness(objective.id), this.fear.get(objective.id) ?? 0) })).map((target) => ({ ...target, need: Math.min(target.need, this.most) })))
  }

  /** Con el ejército casi al tope no hay a qué esperar. */
  private get most(): number {
    return this.skill.level.tropas[this.sim.economy.players[0]!.age]! * (1 - this.skill.guard) * 0.85
  }

  /** Sin catapultas, una torre cuesta mucho más de lo que vale. */
  private towersNear(at: Point): number {
    return [...this.sim.economy.buildings.all].filter((one) => one.player === 1 && one.type === 'torre' && distanceTo(one, at.x, at.y) < FIELD).length
  }

  /** Al lado de la base enemiga sale a defender todo el ejército. Quien empieza lo descubre al llegar. */
  private helpFor(at: Point): number {
    const { map, units, script } = this.sim
    const { Unit } = units.data
    if (!this.skill.careful || !map.bases.some((base) => base.jugador === 1 && gapBetween(base, at) < 32 && this.sim.economy.players[1]!.seated)) return 0
    return worthOf(units, units.all.filter((id) => Unit.player[id] === 1 && !CIVIL[Unit.type[id]!] && !script!.leads(id))) * 0.7
  }

  private get siege(): number {
    const { Unit } = this.sim.units.data
    return this.sim.units.all.filter((id) => Unit.player[id] === 0 && UNIT_TYPES[Unit.type[id]!] === 'catapulta').length
  }

  /** Cuanto más espera, menos fuerza le parece que hace falta. */
  private boldness(id: string): number {
    const { tick } = this.sim
    if (!this.since.has(id)) this.since.set(id, tick)
    const waited = (tick - this.since.get(id)!) / TICKS / 60
    return this.skill.margin * Math.max(0.55, 1 - Math.max(0, waited - 5) * 0.05)
  }

  private placesOf({ hecho }: Objective): Point[] {
    const script = this.sim.script!
    const places = ({ acabado, alguna, llega, caido }: When): Point[] => [
      ...(acabado === undefined ? [] : [acabado].flat().flatMap((name) => script.placeOf(name) ?? [])),
      ...(alguna ?? []).flatMap(places),
      ...(llega && llega.quien === undefined ? [script.placeOf(llega.a)!] : []),
      ...(caido === undefined ? [] : this.cityOf(caido)),
    ]
    return hecho ? places(hecho) : []
  }

  /** Lo que queda en pie de la ciudad enemiga: antes lo que está por el camino; el centro, cuando ya no hay quien lo defienda. */
  private cityOf(player: number): Point[] {
    const base = this.sim.map.bases.find(({ jugador }) => jugador === player)!
    return [{ x: base.x + 0.5, y: base.y + 0.5 }]
  }

  /** Salir, pelear y volver. */
  private campaign(): void {
    const { sim, skill, away } = this
    const { units } = sim
    const { Unit, Position, Fight } = units.data
    const home = this.home!
    const mine = units.all.filter((id) => Unit.player[id] === 0 && !CIVIL[Unit.type[id]!])
    const resting = mine.filter((id) => !away.has(id))
    const danger = this.worthNear(1, home, HOME)
    const targets = this.targets().toSorted((a, b) => a.need - b.need || gapBetween(a, home) - gapBetween(b, home))
    const members = [...away]
    if (members.length === 0) {
      // Si no ha vuelto nadie y aquello sigue en pie, la próxima vez hará falta más.
      if (this.aim && !this.back && targets.some(({ id }) => id === this.aim)) this.learn('los pierde a todos')
      this.aim = ''
      this.back = false
      const [next] = targets
      const strength = worthOf(units, resting) * (1 - skill.guard)
      if (!next || danger > 0 || strength < next.need) return
      const chosen = resting.slice(0, Math.ceil(resting.length * (1 - skill.guard)))
      for (const id of chosen) away.add(id)
      this.aim = next.id
      this.sent = worthOf(units, chosen)
      this.note(`sale a ${next.id} con ${worthOf(units, chosen).toFixed(0)} (hacen falta ${next.need.toFixed(0)})`)
      sim.order({ kind: 'assault', player: 0, units: chosen, x: next.x, y: next.y })
      return
    }
    const middle = middleOf(units, members)
    if (this.back) {
      if (gapBetween(middle, home) < 16 || members.every((id) => !units.isMoving(id))) away.clear()
      return
    }
    const theirs = this.worthNear(1, middle, FIELD)
    const ours = this.worthNear(0, middle, FIELD)
    const goBack = (why: string) => {
      this.note(`${why}: vuelve con ${worthOf(units, members).toFixed(0)}`)
      this.back = true
      sim.order({ kind: 'move', player: 0, units: members, x: home.x, y: home.y + 5 })
    }
    if (theirs > ours * skill.retreat) {
      this.learn('pierde')
      return goBack('se retira')
    }
    if (skill.guard > 0 && danger > worthOf(units, resting) * 1.2 + 5 && gapBetween(middle, home) > HOME) return goBack('atacan la base')
    const target = targets.find(({ id }) => id === this.aim) ?? targets.find(({ need }) => need <= worthOf(units, members))
    if (!target) return goBack('ya está')
    if (target.id !== this.aim) {
      this.aim = target.id
      this.sent = worthOf(units, members)
      this.note(`sigue a ${target.id} con ${worthOf(units, members).toFixed(0)}`)
      sim.order({ kind: 'assault', player: 0, units: members, x: target.x, y: target.y })
      return
    }
    // Los refuerzos salen juntos.
    const fresh = worthOf(units, resting) * (1 - skill.guard)
    if (skill.guard > 0 && danger === 0 && fresh > Math.max(8, worthOf(units, members) * 0.4)) for (const id of resting.slice(Math.ceil(resting.length * skill.guard))) away.add(id)
    const idle = [...away].filter((id) => !Fight.foe[id] && !units.isMoving(id))
    if (idle.length === 0) return
    // Lo que tenga a la vista cerca va primero; si no, el objetivo.
    const { sight, economy } = sim
    const near = [...economy.buildings.all].filter((one) => one.player === 1 && sight.known[0]!.has(one.id) && distanceTo(one, middle.x, middle.y) < FIELD).toSorted((a, b) => distanceTo(a, middle.x, middle.y) - distanceTo(b, middle.x, middle.y))[0]
    const foe = units.all.find((id) => Unit.player[id] === 1 && !CIVIL[Unit.type[id]!] && gapBetween({ x: Position.x[id]!, y: Position.y[id]! }, middle) < FIELD && sight.seesAt(0, Position.x[id]!, Position.y[id]!))
    const at = foe !== undefined ? { x: Position.x[foe]!, y: Position.y[foe]! } : gapBetween(middle, target) < 6 && near ? { x: near.x + near.side / 2, y: near.y + near.side / 2 } : target
    sim.order({ kind: 'assault', player: 0, units: idle, x: at.x, y: at.y })
  }

  private learn(why: string): void {
    this.fear.set(this.aim, Math.max(this.fear.get(this.aim) ?? 0, this.sent) * 1.5)
    this.note(`${why} en ${this.aim}`)
  }

  /** La tropa va a por cada carreta y las acompaña por el camino. Las carretas van detrás: primero se limpia cada tramo. */
  private escort(): void {
    const { sim, skill, road } = this
    const { units, sight } = sim
    const { Unit, Position, Fight } = units.data
    const at = (id: number) => ({ x: Position.x[id]!, y: Position.y[id]! })
    const { sitios } = sim.script!.mission
    const place = (spot: Leg[1]) => {
      const [x, y] = typeof spot === 'string' ? sitios[spot]! : spot
      return { x: x! + 0.5, y: y! + 0.5 }
    }
    if (this.leg === 0) {
      this.leg = 1
      this.carts = units.all.filter((id) => Unit.player[id] === 0 && UNIT_TYPES[Unit.type[id]!] === 'carreta')
      this.note(`por ${road === ROADS.poniente ? 'poniente' : 'levante'}`)
    }
    const [who, goal] = road[this.leg - 1]!
    const all = this.carts.filter((id) => id >= 0)
    if (all.length === 0) return
    const carts = who === 'todas' ? all : who.flatMap((k) => (this.carts[k]! >= 0 ? [this.carts[k]!] : []))
    const next = () => {
      if (this.leg >= road.length) return
      this.leg++
      this.fetched = false
      this.quiet = 0
      this.note(`${String(road[this.leg - 1]![1])}: ${worthOf(units, army).toFixed(0)} y ${all.length}`)
    }
    const army = units.all.filter((id) => Unit.player[id] === 0 && !CIVIL[Unit.type[id]!] && (this.joined.has(id) || this.leg === 1))
    // Quien guardaba cada carreta se une al pasar a por ella.
    if (this.leg === 1) for (const id of army) if (gapBetween(at(id), place('salida')) < 12) this.joined.add(id)
    const mine = army.filter((id) => this.joined.has(id))
    if (carts.length === 0) return next()
    const stop = place(goal)
    const cart = middleOf(units, carts)
    // Primero hay que llegar hasta la carreta.
    const target = this.fetched ? stop : cart
    const middle = mine.length ? middleOf(units, mine) : target
    const seen = units.all.filter((id) => Unit.player[id] === 1 && !CIVIL[Unit.type[id]!] && sight.seesAt(0, Position.x[id]!, Position.y[id]!) && Math.min(gapBetween(at(id), middle), gapBetween(at(id), cart)) < 15)
    if (seen.length && mine.length) {
      this.quiet = 0
      const foe = seen.reduce((best, id) => (gapBetween(at(id), cart) < gapBetween(at(best), cart) ? id : best))
      const idle = mine.filter((id) => !Fight.foe[id])
      if (idle.length) sim.order({ kind: 'assault', player: 0, units: idle, ...at(foe) })
      // Quien tiene cuidado aparta las carretas de la pelea.
      if (skill.careful && carts.some((id) => units.isMoving(id)) && gapBetween(at(foe), cart) < 12) sim.order({ kind: 'stop', player: 0, units: carts })
      return
    }
    this.quiet++
    const idle = mine.filter((id) => !Fight.foe[id] && !units.isMoving(id))
    const jail = sim.script!.goals.get('presos')!.state === 'abierto' && skill.careful && sim.script!.placeOf('carcel')
    // Una torre no se toma a espadazos: quien sabe pasa de largo.
    const tower = [...sim.economy.buildings.all].some((one) => one.player === 1 && one.type === 'torre' && sight.known[0]!.has(one.id) && distanceTo(one, middle.x, middle.y) < 14)
    if (jail && mine.length && goal === 'revuelta' && gapBetween(middle, jail) < 25) {
      const side = { x: jail.x - 3, y: jail.y - 4 }
      const near = gapBetween(middle, side) < 4
      if (tower && !near) sim.order({ kind: 'move', player: 0, units: mine, ...side })
      else if (idle.length) sim.order({ kind: 'assault', player: 0, units: idle, ...jail })
      return
    }
    const kind = tower && skill.careful ? 'move' : 'assault'
    const there = mine.length === 0 || (gapBetween(middle, target) < 7 && this.quiet > 1)
    if (!there && (idle.length || (kind === 'move' && mine.some((id) => (Fight.foe[id] ?? 0) < 0)))) sim.order({ kind, player: 0, units: kind === 'move' ? mine : idle, ...target })
    if (!this.fetched) {
      if (!there) return
      this.fetched = true
      for (const id of units.all) if (Unit.player[id] === 0 && !CIVIL[Unit.type[id]!] && gapBetween(at(id), cart) < 12) this.joined.add(id)
      if (mine.length) sim.order({ kind: 'assault', player: 0, units: mine, ...stop })
      return
    }
    if (carts.every((id) => gapBetween(at(id), stop) < 6)) return there ? next() : undefined
    if ((there || !skill.careful) && carts.some((id) => !units.isMoving(id))) sim.order({ kind: 'move', player: 0, units: carts, ...stop })
  }
}

function play(job: Job): Result {
  const { mission: id, difficulty, player } = job
  const { mapa, bandos, minutos, objetivos } = MISSIONS[id]
  const map = generateMap(mapa)
  const rules = { id, difficulty }
  const sim = new Simulation(map, (grid) => new InstantPaths(grid), { fog: true, rivals: rivalsOf(rules), civs: map.bases.map((_, k) => bandos[k]?.civ ?? null), mission: rules })
  sim.begin()
  const bot = new Bot(sim, SKILLS[player], `${id}-${difficulty}-${player}-${job.turn}`)
  const { Unit } = sim.units.data
  const goals: string[] = []
  let growth = ''
  const steps = Math.max(30, minutos * 2.5) * 60 * TICKS
  while (sim.winner < 0 && sim.tick < steps) {
    sim.step()
    bot.step()
    const minute = (sim.tick / TICKS / 60).toFixed(1)
    for (const event of sim.events) {
      if (event.kind === 'goal' && event.state !== 'oculto' && event.state !== 'abierto') goals.push(`${event.goal}${event.state === 'hecho' ? '' : ' NO'} ${minute}`)
      if (event.kind === 'aged' && event.player === 0) goals.push(`edad ${minute}`)
    }
    if (sim.tick % (180 * TICKS) === 0) {
      const mine = sim.units.all.filter((one) => Unit.player[one] === 0)
      const foes = sim.units.all.filter((one) => Unit.player[one] === 1 && !CIVIL[Unit.type[one]!])
      growth += ` ${mine.filter((one) => Unit.type[one] === VILLAGER).length}+${worthOf(sim.units, mine).toFixed(0)}/${worthOf(sim.units, foes).toFixed(0)}`
    }
  }
  const script = sim.script!
  const { trained, lost, killed, built, razed } = sim.economy.players[0]!.tally
  return {
    job,
    won: script.outcome?.won ?? null,
    reason: script.outcome?.reason ?? 'sin acabar',
    minute: Math.round((sim.tick / TICKS / 60) * 10) / 10,
    extras: objetivos.filter(({ id: goal, secundario }) => secundario && script.goals.get(goal)!.state === 'hecho').map(({ id: goal }) => goal),
    goals,
    notes: bot.notes,
    growth,
    tally: `${trained} entrenadas, ${killed}/${lost} bajas, ${built} obras, ${razed} derribos`,
  }
}

if (isMainThread) {
  const [missions = 'todas', levels = DIFFICULTIES.join(','), amount = '4', detail] = process.argv.slice(2)
  const jobs = (missions === 'todas' ? MISSION_IDS : (missions.split(',') as MissionId[])).flatMap((mission) =>
    levels.split(',').flatMap((level) => {
      const [difficulty, player] = level.split(':') as [Difficulty, Player?]
      return Array.from({ length: Number(amount) }, (_, turn): Job => ({ mission, difficulty, player: player ?? USUAL[difficulty], turn }))
    }),
  )
  const results: Result[] = []
  // Primero las más largas: así no se queda una sola para el final.
  const pending = jobs.toSorted((a, b) => MISSIONS[b.mission].minutos - MISSIONS[a.mission].minutos).values()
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
  for (const { mission, difficulty, player } of jobs.filter(({ turn }) => turn === 0)) {
    const list = results.filter(({ job }) => job.mission === mission && job.difficulty === difficulty && job.player === player).toSorted((a, b) => a.job.turn - b.job.turn)
    const won = list.filter((one) => one.won)
    const extras = MISSIONS[mission].objetivos.filter(({ secundario }) => secundario).map(({ id }) => `${id} ${list.filter((one) => one.extras.includes(id)).length}`)
    console.log(`${mission.padEnd(10)} ${difficulty.padEnd(8)} ${player.padEnd(8)} gana ${won.length} de ${list.length} · minutos ${list.map(({ minute, won: ok }) => `${minute}${ok ? '' : ok === null ? '?' : '✗'}`).join(' ')} · ${extras.join(', ')}`)
    if (!detail) continue
    for (const { goals, notes, growth, tally, reason } of list) console.log(`    ${reason ? `${reason} ` : ''}${tally}\n      ${goals.join(' · ')}\n      ${notes.join(' · ')}\n      cada 3 min:${growth}`)
  }
} else {
  parentPort!.postMessage(play(workerData as Job))
}

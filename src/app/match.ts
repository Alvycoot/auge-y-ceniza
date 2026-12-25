import tropas from '../data/tropas.json' with { type: 'json' }
import type { Stage } from '../render/view.ts'
import type { Difficulty } from '../sim/ai/levels.ts'
import { centerOf, seatOf, type Building } from '../sim/economy/buildings.ts'
import type { Economy, Refusal } from '../sim/economy/economy.ts'
import type { Site } from '../sim/economy/placement.ts'
import { ADVANCE, AGE_COST, BUILDING_COST, BUILDINGS, FOOD, isWalkable, MAX_QUEUE, queueTicks, SCOUT, START, VILLAGER, type BuildingType } from '../sim/economy/rules.ts'
import type { Player, Tally } from '../sim/economy/treasury.ts'
import type { GameEvent } from '../sim/events.ts'
import type { Mood } from '../sim/explorers.ts'
import { RESOURCES, type Base, type GameMap } from '../sim/map/types.ts'
import { CAMPAIGN, rivalsOf, type MissionRules, type Objective } from '../sim/missions/mission.ts'
import type { PathSource } from '../sim/paths/service.ts'
import type { WalkGrid } from '../sim/paths/walk-grid.ts'
import { Simulation, TICKS, type SavedSimulation } from '../sim/simulation.ts'
import { ARMED, CIVIL, Task, UNIT_TYPES, type UnitType } from '../sim/units.ts'
import { crowdOf } from './crowd.ts'
import { Lookout } from './lookout.ts'
import { ALARM_TEXT, eventText, goalText, refusalText, SITE_TEXT, trainingText, type Message } from './messages.ts'
import { NOWHERE, routeOf } from './route.ts'
import { Selection } from './selection.ts'
import { PLAYER, sideName, type Side } from './sides.ts'
import type { SoundName } from './sounds.ts'
import { Talk } from './talk.ts'
import { weatherAt } from './weather.ts'

/** Pasos de simulación que se recuperan como mucho tras un parón. */
const CATCH_UP = 4
/** Segundos que se ve el destino de una orden. */
const GOAL_TIME = 1
/** Segundos que se lee un aviso y cuántos hay a la vez. */
const MESSAGE_TIME = 5
const MESSAGES = 3
/** Segundos que se enseña al empezar cómo se gana. */
const WELCOME_TIME = 12
/** Un ataque a menos de estas casillas de otro es el mismo, y se da por acabado tras estos segundos de calma. */
const ALARM_REACH = 14
const ALARM_REST = 10
/** Segundos de partida sin repetir el mismo aviso de ataque: en una batalla larga cansaría. */
const HUSH = { tropa: 30, aldeano: 15, carreta: 15, explorador: 15, edificio: 15 }
/** Segundos de partida a partir de los que merece la pena guardarla, y preguntar antes de cerrar la pestaña. */
const STAKE = 30
/** Cada cuántos segundos de partida se apunta cómo va cada bando, para la gráfica del final. */
export const RECORD = 10
/** Segundos de partida que se deja a la vista un objetivo después de cumplirse o de perderse. */
const SETTLED = 8
/** Radio del aro que señala un objetivo, si no es un edificio. */
const BEACON = 1.8
/** Lo rápido que puede ir el tiempo. */
export const SPEEDS: readonly number[] = START.velocidades

type Goal = Stage['goals'][number]
type Source = PathSource & { dispose?(): void }
/** Lo que hay bajo el cursor, además del suelo. */
export type Target = { kind: 'unit' | 'building' | 'node'; id: number }

/** Un sitio donde han atacado a los de quien juega. */
export interface Alarm {
  x: number
  y: number
  /** Segundos desde que empezó, y desde el último golpe. */
  age: number
  calm: number
}

export interface Options {
  /** La civilización y los colores de cada bando, empezando por quien juega. */
  sides: readonly Side[]
  /** Lo bien que juegan los demás bandos. Si no se dice, no hacen nada. */
  difficulty?: Difficulty
  /** La misión de la campaña. Manda ella: qué hay al empezar, quién juega solo y cómo se gana. */
  mission?: MissionRules | null
  /** Se empieza con un ejército de tantos en vez de con unos aldeanos: es para medir. */
  army?: number
  /** Sigue una partida guardada en vez de empezar otra. */
  saved?: SavedMatch
}

/** Cómo le ha ido a cada bando: un apunte cada `RECORD` segundos, con un número por bando. */
export interface History {
  /** Tropas en pie, sin contar a quien no pelea. */
  army: readonly number[][]
  /** Recursos recogidos hasta entonces. */
  gathered: readonly number[][]
}

/** Lo que hace falta para seguir una partida, además de su mapa, sus bandos y su dificultad. */
export interface SavedMatch {
  simulation: SavedSimulation
  speed: number
  groups: (readonly number[])[]
  /** Los recursos que ha visto agotarse quien juega. */
  gone: number[]
  history: History
  /** En una misión, cuántas frases se habían leído. */
  read?: number
}

/** Reparte un número de tropas según el peso de cada tipo; lo que sobra va al primero. */
export function composeArmy(size: number, share: Partial<Record<UnitType, number>>): UnitType[] {
  const kinds = Object.entries(share) as [UnitType, number][]
  const total = kinds.reduce((sum, [, part]) => sum + part, 0)
  const counts = kinds.map(([, part]) => Math.floor((size * part) / total))
  counts[0]! += size - counts.reduce((a, b) => a + b, 0)
  return kinds.flatMap(([type], i) => Array.from({ length: counts[i]! }, () => type))
}

/** Pasos que le quedan a un edificio para acabar unas cosas de su cola, empezando por la primera. */
const waitFor = ({ started, spent }: Building, queue: readonly number[], age: number): number => queue.reduce((sum, item) => sum + queueTicks(item, age), started ? -spent : 0)

/** Una partida en marcha: hace avanzar la simulación y recuerda qué hay elegido. */
export class Match implements Stage {
  readonly simulation: Simulation
  /** Lo que ve quien juega. */
  readonly lookout: Lookout
  readonly selection = new Selection()
  readonly player = PLAYER
  readonly sides: readonly Side[]
  readonly difficulty: Difficulty | undefined
  /** La misión que se juega y quién habla en ella; en una partida rápida, nada. */
  readonly mission: MissionRules | null
  readonly talk: Talk | null
  readonly stepsPerSecond = TICKS
  between = 0
  speed = 1
  goals: Goal[] = []
  ghost: Stage['ghost'] = null
  hover: Stage['hover'] = null
  /** Dónde están los objetivos pendientes. */
  beacons: Stage['beacons'] = []
  paused = false
  /** Con el menú de pausa abierto también se para el tiempo, pero al cerrarlo queda como estuviera. */
  held = false
  /** Cómo le ha ido a quien juega, o `null` si sigue en la partida. */
  outcome: 'gana' | 'pierde' | null = null
  /** Las cuentas de cada bando al acabar, y el paso en el que fue. */
  report: readonly { player: number; tally: Tally }[] = []
  history: History = { army: [], gathered: [] }
  private ended = 0
  /** Hasta qué paso no se vuelve a dar cada aviso de ataque. */
  private readonly hushed = { tropa: 0, aldeano: 0, carreta: 0, explorador: 0, edificio: 0 }
  /** Ataques que está sufriendo, y el último que ha habido. */
  alarms: readonly Alarm[] = []
  lastAlarm: Alarm | null = null
  /** ¿Se ve ese punto en la pantalla? De lo que se está viendo no hace falta avisar. */
  onScreen: (x: number, y: number) => boolean = () => false
  /** Avisos que se están enseñando, del más viejo al más nuevo. */
  messages: readonly Message[] = []
  news: Stage['news'] = []
  onMessages: () => void = () => {}
  /** Algo que manda quien juega, o que tiene que saber ya, y con qué suena. */
  onCue: (sound: SoundName) => void = () => {}
  /** Se ha acabado: `outcome` dice cómo. */
  onFinish: () => void = () => {}
  /** El último camino que se ha preparado, y para qué. */
  private traced: { tick: number; queued: number; selected: readonly number[]; route: Stage['route'] } = { tick: -1, queued: 0, selected: [], route: NOWHERE }
  /** Pasos pendientes de dar. */
  private debt = 0
  /** A quiénes se acaba de mandar: en cuanto tengan sitio asignado, se enseña. */
  private sent: readonly number[] = []
  private written = 0
  private lastIdle = -1
  private readonly paths: Source

  constructor(map: GameMap, paths: (grid: WalkGrid) => Source, { sides, difficulty, mission = null, army, saved }: Options) {
    this.sides = sides
    this.mission = mission
    this.difficulty = mission?.difficulty ?? difficulty
    let source!: Source
    const others = difficulty ? Object.fromEntries(map.bases.filter(({ jugador }) => jugador !== PLAYER).map(({ jugador }) => [jugador, difficulty])) : {}
    // En una misión puede haber más bases en el mapa que bandos.
    const civs = map.bases.map(({ jugador }) => sides[jugador]?.civ ?? null)
    this.simulation = new Simulation(map, (grid) => (source = paths(grid)), { fog: true, rivals: mission ? rivalsOf(mission) : others, civs, mission })
    this.talk = this.simulation.script && new Talk(this.simulation.script, saved?.read)
    this.lookout = new Lookout(this.simulation, PLAYER)
    this.paths = source
    try {
      if (saved) this.resume(saved)
      else this.begin(map, army)
    } catch (error) {
      this.dispose()
      throw error
    }
  }

  /** En una misión, lo que hay al empezar lo dice su guion. */
  private begin(map: GameMap, army?: number): void {
    for (const base of this.mission ? [] : map.bases) {
      const { jugador, x, y } = base
      if (jugador !== PLAYER || army === undefined) {
        this.simulation.settle(base)
        continue
      }
      this.simulation.found('centro', jugador, x, y)
      this.simulation.spawn(jugador, composeArmy(army, tropas.ejercito), centerOf(seatOf(base)).x, y + 7)
    }
    this.simulation.begin()
    this.lookout.update()
    this.record()
    this.placeBeacons()
    if (!this.difficulty || this.mission) return
    const goal = map.bases.length > 2 ? 'Derriba los centros urbanos de tus rivales' : 'Derriba el centro urbano de tu rival'
    this.messages = [{ id: 0, text: `${goal} y protege el tuyo`, tone: 'bien', left: WELCOME_TIME }]
  }

  // --- Guardar ---

  /** ¿Se puede guardar ya sin que cambie nada de lo que vendrá? */
  get settled(): boolean {
    return this.simulation.settled
  }

  save(): SavedMatch {
    return { simulation: this.simulation.save(), speed: this.speed, groups: this.selection.saved, gone: [...this.gone], history: this.history, ...(this.talk && { read: this.talk.read }) }
  }

  /** Sigue donde se dejó. Empieza en pausa: da tiempo a recordar qué se estaba haciendo. */
  private resume({ simulation, speed, groups, gone, history }: SavedMatch): void {
    this.simulation.load(simulation)
    this.lookout.restore(gone)
    this.selection.restore(groups)
    this.history = history
    if (SPEEDS.includes(speed)) this.speed = speed
    this.placeBeacons()
    this.paused = true
  }

  // --- La misión ---

  private get script() {
    return this.simulation.script
  }

  /** Cómo se llama un bando. */
  nameOf = (player: number): string => (this.mission && player !== PLAYER ? CAMPAIGN.nombre : sideName(player, this.sides.length))

  /** ¿Juega de verdad ese bando? En una misión puede haber bandos sin centro urbano, y bases del mapa vacías. */
  private plays(player: number): boolean {
    return this.mission ? player < this.sides.length : this.economy.players[player]!.seated
  }

  /** Los objetivos que se conocen. Los que ya se han resuelto se quedan un rato, y con `all`, siempre. */
  objectives(all = false): Objective[] {
    const { script } = this
    if (!script) return []
    return script.mission.objetivos.filter(({ id }) => {
      const { state, since } = script.goals.get(id)!
      return state === 'abierto' || (state !== 'oculto' && (all || this.tick - since < SETTLED * TICKS))
    })
  }

  /** Dónde hay que ir para cumplir un objetivo, o `null` si da igual el sitio. */
  placeOf({ marca }: Objective): { x: number; y: number } | null {
    return marca === undefined ? null : this.script!.placeOf(marca)
  }

  /** Quien juega ha hecho en la pantalla algo que la misión puede estar esperando. */
  signal(what: string): void {
    if (this.script?.awaits(what)) this.simulation.order({ kind: 'signal', player: PLAYER, what })
  }

  /** Pasa a la frase siguiente, o repite lo último que se ha contado. */
  nextLine(): void {
    this.talk?.next()
    this.onMessages()
  }

  repeatLines(): void {
    this.talk?.again()
    this.onMessages()
  }

  private placeBeacons(): void {
    if (!this.mission) return
    this.beacons = this.objectives().flatMap((objective) => {
      const place = this.script!.goals.get(objective.id)!.state === 'abierto' ? this.placeOf(objective) : null
      if (!place) return []
      const { x, y } = place
      const building = this.buildings.all.find((one) => x >= one.x && y >= one.y && x < one.x + one.side && y < one.y + one.side)
      return [{ x, z: y, radius: building ? building.side * 0.75 : BEACON, main: !objective.secundario }]
    })
  }

  // --- Qué hay ---

  get units() {
    return this.simulation.units
  }

  get economy(): Economy {
    return this.simulation.economy
  }

  get nodes() {
    return this.economy.nodes
  }

  /** Los edificios que se ven o se recuerdan. */
  get buildings(): Lookout['buildings'] {
    return this.lookout.buildings
  }

  get gone(): readonly number[] {
    return this.lookout.gone
  }

  get veil(): Stage['veil'] {
    return this.lookout.veil
  }

  get weather(): Stage['weather'] {
    return weatherAt((this.tick + this.between) / TICKS, this.mission)
  }

  get shots(): Stage['shots'] {
    return this.simulation.combat.shots
  }

  get tick(): number {
    return this.simulation.tick
  }

  /** Órdenes que esperan a que siga el tiempo. */
  get queued(): number {
    return this.simulation.queued
  }

  /** Edificios encargados que se empezarán en cuanto siga el tiempo. */
  get planned(): Stage['planned'] {
    return this.simulation.planned(PLAYER).map(({ type, player, x, y }) => ({ type, player, x, y, allowed: true }))
  }

  /** De esas, las que ha dado quien juega. */
  get waiting(): number {
    return this.simulation.waiting(PLAYER)
  }

  /** Veces que va el tiempo más rápido de lo normal; en pausa, ninguna. */
  get pace(): number {
    return this.paused || this.held ? 0 : this.speed
  }

  /** Segundos de partida. */
  get seconds(): number {
    return Math.floor((this.outcome ? this.ended : this.tick) / TICKS)
  }

  shows = (id: number): boolean => this.lookout.shows(id)

  sees(x: number, z: number): boolean {
    return this.lookout.sees(x, z)
  }

  /** Las cuentas de quien juega. Lo que encarga con el tiempo parado ya está descontado. */
  get me(): Player {
    return this.simulation.foresee(PLAYER)?.mine ?? this.economy.players[PLAYER]!
  }

  /** La cola de un edificio propio, también con lo que se ha pedido o quitado con el tiempo parado. */
  queueOf({ id, queue }: Building): readonly number[] {
    return this.simulation.foresee(PLAYER)?.queues.get(id) ?? queue
  }

  get base(): Base | undefined {
    return this.simulation.map.bases.find((base) => base.jugador === PLAYER)
  }

  /** Dónde está el primer centro urbano que quede en pie. Si no hay ninguno, donde se empezó o, en una misión, donde esté casi toda la gente. */
  get home(): { x: number; y: number; building: Building | null } | null {
    for (const building of this.economy.buildings.all) if (building.player === PLAYER && building.type === 'centro' && building.done) return { ...centerOf(building), building }
    const crowd = this.mission && crowdOf(this.units, this.units.all.filter(this.isMine))
    if (crowd) return { ...crowd, building: null }
    return this.base ? { ...centerOf(seatOf(this.base)), building: null } : null
  }

  isMine = (id: number): boolean => this.units.has(id) && this.units.data.Unit.player[id] === PLAYER

  isVillager = (id: number): boolean => this.units.data.Unit.type[id] === VILLAGER

  /** Todas las tropas propias que pelean. */
  get army(): number[] {
    return this.units.all.filter((id) => this.isMine(id) && !CIVIL[this.units.data.Unit.type[id]!])
  }

  /** Aldeanos propios que no están haciendo nada. */
  get idle(): number[] {
    const { task } = this.units.data.Job
    return this.units.all.filter((id) => this.isMine(id) && this.isVillager(id) && task[id] === Task.None && !this.units.isMoving(id))
  }

  /** Cuántos aldeanos trabajan en cada recurso, en el orden de `RESOURCES`. */
  get workers(): number[] {
    const { Job } = this.units.data
    const counts = RESOURCES.map(() => 0)
    for (const id of this.units.all) {
      if (!this.isMine(id)) continue
      if (Job.task[id] === Task.Gather) counts[this.economy.nodes.kind[Job.target[id]!]!]!++
      else if (Job.task[id] === Task.Farm) counts[FOOD]!++
    }
    return counts
  }

  /** Cuánto falta para la edad siguiente, de 0 a 1, o `null` si no se está pasando. */
  get ageProgress(): number | null {
    if (!this.me.advancing) return null
    for (const { player, queue, spent, started } of this.economy.buildings.all) if (player === PLAYER && started && queue[0] === ADVANCE) return spent / queueTicks(ADVANCE, this.me.age)
    return 0
  }

  /** Las tropas que se puede encontrar enfrente un bando: las que saben entrenar los demás, si llevan armas. */
  foesOf(player: number): UnitType[] {
    const all = new Set(this.economy.players.flatMap(({ traits }, other) => (other !== player && this.plays(other) ? [...Object.values(traits.trains).flat(), ...(this.sides[other]!.gifts ?? []).map((gift) => UNIT_TYPES.indexOf(gift))] : [])))
    return UNIT_TYPES.filter((_, k) => all.has(k) && ARMED[k])
  }

  /** Cuántas hay de cada tipo, en el orden de `unidades.json`. */
  countTypes(ids: readonly number[]): { type: UnitType; count: number }[] {
    const counts = UNIT_TYPES.map((type) => ({ type, count: 0 }))
    for (const id of ids) counts[this.units.data.Unit.type[id]!]!.count++
    return counts.filter(({ count }) => count > 0)
  }

  /** Centro de un grupo de unidades, o `null` si no hay ninguna. */
  centerOf(ids: readonly number[]): { x: number; y: number } | null {
    if (ids.length === 0) return null
    const { x, y } = this.units.data.Position
    return { x: ids.reduce((sum, id) => sum + x[id]!, 0) / ids.length, y: ids.reduce((sum, id) => sum + y[id]!, 0) / ids.length }
  }

  // --- Lo elegido ---

  get selected(): readonly number[] {
    return this.selection.ids
  }

  /** Los edificios elegidos. Si son varios, son propios, están terminados y son del mismo tipo. */
  get chosen(): readonly Building[] {
    return this.selection.buildings.flatMap((id) => this.economy.buildings.get(id) ?? [])
  }

  /** ¿Lo elegido es de otro bando? Entonces solo se puede mirar. */
  get watching(): boolean {
    const [first] = this.selection.ids
    if (first !== undefined) return !this.isMine(first)
    return this.chosen.some(({ player }) => player !== PLAYER)
  }

  /** Los aldeanos propios que hay entre lo elegido. */
  get builders(): number[] {
    return this.selected.filter((id) => this.isMine(id) && this.isVillager(id))
  }

  /** Los exploradores propios que hay entre lo elegido. */
  get scouts(): number[] {
    return this.selected.filter((id) => this.isMine(id) && this.units.data.Unit.type[id] === SCOUT)
  }

  /** ¿Recorre alguno de ellos el mapa por su cuenta? También si se le ha mandado con el tiempo parado. */
  get exploring(): boolean {
    return this.simulation.squadsOf(this.scouts).some(({ doing }) => doing.kind === 'explore')
  }

  /** Cómo le va a quien explora por su cuenta, si es lo único elegido; si no, `null`. */
  get mood(): Mood | null {
    return this.selected.length === 1 && this.exploring ? (this.simulation.moodOf(this.selected[0]!) ?? 'explora') : null
  }

  /** ¿Puede ir ese edificio con otros elegidos? Solo van juntos los propios, terminados y del mismo tipo. */
  joins(id: number, type: BuildingType): boolean {
    const building = this.economy.buildings.get(id)
    return building?.type === type && building.done && building.player === PLAYER
  }

  /** De los edificios elegidos, los que obedecen: propios y terminados. */
  private get ready(): readonly Building[] {
    return this.chosen.filter(({ done, player }) => done && player === PLAYER)
  }

  /** De esos, al que le toca lo siguiente que se pida: el que antes acabe con su cola. Uno que la tenga llena, solo si lo están todas. */
  private get next(): Building | null {
    const { age } = this.me
    let next: Building | null = null
    let least = Infinity
    for (const building of this.ready) {
      const queue = this.queueOf(building)
      const wait = queue.length < MAX_QUEUE ? waitFor(building, queue, age) : Infinity
      if (next && wait >= least) continue
      next = building
      least = wait
    }
    return next
  }

  /** Adónde irá lo que salga de los edificios elegidos. Si van varios al mismo sitio, solo cuenta una vez. */
  get rallies(): Stage['rallies'] {
    const places = this.ready.flatMap(({ rally }) => (rally ? [{ x: rally.x, z: rally.y, player: PLAYER }] : []))
    return places.filter(({ x, z }, k) => places.findIndex((other) => other.x === x && other.z === z) === k)
  }

  /** El camino de las elegidas que tienen órdenes en fila o que exploran por su cuenta. Se rehace cuando cambian ellas, las órdenes o el paso. */
  get route(): Stage['route'] {
    const { tick, queued, selected, traced } = this
    if (tick !== traced.tick || queued !== traced.queued || selected !== traced.selected) {
      const { radius } = this.units.data.Unit
      this.traced = { tick, queued, selected, route: routeOf(this.commands ? this.simulation.squadsOf(selected) : [], selected, (id) => (this.shows(id) ? radius[id]! * 1.35 : null), (id) => this.simulation.wayOf(id)) }
    }
    return this.traced.route
  }

  /** El siguiente aldeano parado, o -1. Cada vez que se pide pasa a otro. */
  nextIdle(): number {
    const { idle } = this
    this.lastIdle = idle.find((id) => id > this.lastIdle) ?? idle[0] ?? -1
    return this.lastIdle
  }

  saveGroup(n: number): void {
    if (!this.watching) this.selection.saveGroup(n)
  }

  // --- Órdenes ---

  /** ¿Se perdería algo que merezca la pena si se cerrara ahora? */
  get atStake(): boolean {
    return this.outcome === null && this.seconds > STAKE
  }

  /** ¿Es de otro bando? */
  isFoe({ kind, id }: Target): boolean {
    if (kind === 'unit') return !this.isMine(id)
    return kind === 'building' && this.lookout.building(id)?.player !== PLAYER
  }

  /** ¿Hay elegidas unidades propias a las que mandar? */
  get commands(): boolean {
    return this.selected.length > 0 && !this.watching
  }

  /** ¿Hay entre ellas quien salga a pelear? Ni los aldeanos, ni las carretas, ni el explorador. */
  get fights(): boolean {
    return this.commands && this.selected.some((id) => !CIVIL[this.units.data.Unit.type[id]!])
  }

  /** ¿Y quien pueda hacer daño, aunque solo sea cuando se lo mandan? */
  get armed(): boolean {
    return this.commands && this.selected.some((id) => ARMED[this.units.data.Unit.type[id]!])
  }

  /** ¿Alguna de las elegidas no se puede mover por ahora? */
  get isStuck(): boolean {
    return this.selected.some((id) => this.script?.holdsBack(id))
  }

  /** Clic derecho: lo que haga falta según lo que haya en ese punto. Con `later`, cuando acaben lo que ya tengan mandado. */
  command(target: Target | null, x: number, y: number, later = false): void {
    const { nodes, ready } = this
    // El suelo que se ve detrás de un árbol no es donde está el árbol.
    const node = target?.kind === 'node' ? { x: nodes.x[target.id]! + 0.5, y: nodes.y[target.id]! + 0.5 } : null
    if (ready.length > 0) return this.setRally(ready, node?.x ?? x, node?.y ?? y)
    if (!this.commands) return
    if (target && this.isFoe(target)) return this.armed ? this.attack(target, later) : this.approach(target, later)
    const units = [...this.selected]
    const villagers = this.builders.length > 0
    if (node && villagers) {
      this.simulation.order({ kind: 'gather', player: PLAYER, units, node: target!.id, later })
      return this.point(later ? [] : units, node.x, node.y, 0.8)
    }
    const building = target?.kind === 'building' ? this.economy.buildings.get(target.id) : undefined
    if (building?.player === PLAYER && villagers) {
      this.simulation.order({ kind: 'work', player: PLAYER, units, building: building.id, later })
      const center = centerOf(building)
      return this.point(later ? [] : units, center.x, center.y, building.side * 0.62)
    }
    this.move(x, y, later)
  }

  move(x: number, y: number, later = false): void {
    this.march('move', x, y, later)
  }

  /** Ir a un sitio peleando con lo que se encuentre por el camino. */
  assault(x: number, y: number, later = false): void {
    this.march('assault', x, y, later)
  }

  private march(kind: 'move' | 'assault', x: number, y: number, later: boolean): void {
    if (!this.commands) return
    const units = [...this.selected]
    this.simulation.order({ kind, player: PLAYER, units, x, y, later })
    // Las que acaban antes otra cosa aún no tienen sitio que enseñar.
    this.point(later ? [] : units, x, y, 0.6, kind === 'assault')
  }

  /** A por alguien de otro bando, o a por un edificio suyo. */
  attack({ kind, id }: Target, later = false): void {
    if (!this.commands) return
    const units = [...this.selected]
    if (kind === 'unit') {
      const { Position, Unit } = this.units.data
      this.simulation.order({ kind: 'attack', player: PLAYER, units, foe: id, later })
      return this.point([], Position.x[id]!, Position.y[id]!, Unit.radius[id]! * 1.6, true)
    }
    const building = this.lookout.building(id)
    if (!building) return
    const { x, y } = centerOf(building)
    // Si es un recuerdo de algo que ya no está, van hasta allí y lo descubren.
    if (this.economy.buildings.get(id)) this.simulation.order({ kind: 'attack', player: PLAYER, units, foe: -id, later })
    else this.simulation.order({ kind: 'assault', player: PLAYER, units, x, y, later })
    this.point([], x, y, building.side * 0.62, true)
  }

  /** Quien no lleva con qué pegar va a mirar de cerca lo que le señalan de otro bando. */
  private approach({ kind, id }: Target, later: boolean): void {
    const { Position } = this.units.data
    const building = kind === 'building' ? this.lookout.building(id) : null
    const { x, y } = building ? centerOf(building) : { x: Position.x[id]!, y: Position.y[id]! }
    this.move(x, y, later)
  }

  /** Señala adónde se acaba de mandar a unas unidades; `foe` lo pinta como un ataque. */
  private point(units: readonly number[], x: number, y: number, radius: number, foe = false): void {
    this.sent = units
    this.goals = [{ x, z: y, radius, age: 0, foe }]
    this.onCue(foe ? 'ataque' : 'orden')
  }

  stop(): void {
    if (!this.commands) return
    this.simulation.order({ kind: 'stop', player: PLAYER, units: [...this.selected] })
    this.unpoint()
  }

  /** Los exploradores elegidos se ponen a recorrer el mapa por su cuenta o, si ya están en ello, lo dejan. */
  explore(later = false): void {
    const { scouts: units, exploring } = this
    if (units.length === 0 || (exploring && later)) return
    if (exploring) this.simulation.order({ kind: 'stop', player: PLAYER, units })
    else this.simulation.order({ kind: 'explore', player: PLAYER, units, later })
    this.unpoint()
  }

  /** Lo que se acaba de mandar no va a ningún sitio en concreto. */
  private unpoint(): void {
    this.goals = []
    this.sent = []
    this.onCue('orden')
  }

  private setRally(buildings: readonly Building[], x: number, y: number): void {
    if (!BUILDINGS[buildings[0]!.type].entrena) return
    for (const { id } of buildings) this.simulation.order({ kind: 'rally', player: PLAYER, building: id, x, y })
    this.goals = [{ x, z: y, radius: 0.6, age: 0 }]
    this.onCue('orden')
  }

  // Por qué no se puede pedir algo, contando lo que ya está encargado.
  refusesBuilding(type: BuildingType): Refusal | null {
    return this.economy.refusesBuilding(PLAYER, type, this.me)
  }

  /** En los edificios elegidos: basta con que pueda uno. */
  refusesTraining(unit: number): Refusal | null {
    const { next } = this
    return next && this.economy.refusesTraining(PLAYER, { ...next, queue: [...this.queueOf(next)] }, unit, this.me)
  }

  refusesAdvance(): Refusal | null {
    const { next } = this
    return next && this.economy.refusesAdvance(PLAYER, { ...next, queue: [...this.queueOf(next)] }, this.me)
  }

  /** ¿Cabe un edificio con la esquina noroeste en esa casilla? También tiene que caber junto a los encargados. */
  site(type: BuildingType, x: number, y: number): Site {
    const site = this.economy.site(PLAYER, type, x, y)
    if (site.problem) return site
    const { size } = this.simulation.map
    const { lado: side } = BUILDINGS[type]
    for (const plan of this.planned) {
      const { lado: other } = BUILDINGS[plan.type]
      const meets = (gap: number) => x < plan.x + other + gap && plan.x < x + side + gap && y < plan.y + other + gap && plan.y < y + side + gap
      if (meets(0)) {
        const taken = Array.from({ length: other * other }, (_, k) => (plan.y + Math.floor(k / other)) * size + plan.x + (k % other))
        return { problem: 'ocupado', taken }
      }
      if (!isWalkable(type) && !isWalkable(plan.type) && meets(1)) return { problem: 'pegado' }
    }
    return site
  }

  /** ¿Se puede empezar a colocar este edificio? Si no, dice por qué. */
  canPlace(type: BuildingType): boolean {
    if (this.builders.length === 0) return false
    const refusal = this.refusesBuilding(type)
    if (refusal) this.refuse(refusalText(refusal, this.me, BUILDING_COST[type], BUILDINGS[type].edad))
    return refusal === null
  }

  /** Empieza una obra con la esquina noroeste en una casilla. Con `later`, quien ya esté en otra la acaba antes. */
  build(type: BuildingType, x: number, y: number, later: boolean): boolean {
    if (!this.canPlace(type)) return false
    const { problem } = this.site(type, x, y)
    if (problem) {
      this.refuse(SITE_TEXT[problem])
      return false
    }
    this.simulation.order({ kind: 'build', player: PLAYER, units: this.builders, type, x, y, later })
    this.onCue('colocar')
    return true
  }

  /** Pone en cola una o varias unidades en lo que haya elegido. Con varios edificios se reparten: cada una va al que antes quede libre. */
  train(unit: UnitType, count = 1): void {
    const { next, me } = this
    const index = UNIT_TYPES.indexOf(unit)
    if (!next || !me.traits.trains[next.type].includes(index)) return
    const refusal = this.refusesTraining(index)
    if (refusal) return this.refuse(trainingText(refusal, me, index))
    this.onCue('clic')
    // De las pedidas, solo las que se puedan pagar. Las colas ya cuentan con lo que se acaba de pedir.
    for (let k = 0; k < count && !this.refusesTraining(index); k++) this.simulation.order({ kind: 'train', player: PLAYER, building: this.next!.id, unit })
  }

  /** Entrena lo que ocupa un puesto en la lista de los edificios elegidos: es la orden de las teclas. */
  trainHere(place: number, count: number): void {
    const { next } = this
    const index = next ? this.me.traits.trains[next.type][place] : undefined
    if (index !== undefined) this.train(UNIT_TYPES[index]!, count)
  }

  advanceAge(): void {
    const { next, me } = this
    if (!next || !BUILDINGS[next.type].avanza) return
    const refusal = this.refusesAdvance()
    if (refusal) return refusal === 'ya' && !me.advancing ? undefined : this.refuse(refusalText(refusal, me, AGE_COST[me.age + 1] ?? []))
    this.onCue('orden')
    this.simulation.order({ kind: 'advance', player: PLAYER, building: next.id })
  }

  /** Quita algo de la cola de uno de los edificios elegidos y recupera lo pagado. */
  cancel({ id }: Building, slot: number): void {
    if (this.ready.some((building) => building.id === id)) this.simulation.order({ kind: 'cancel', player: PLAYER, building: id, slot })
  }

  /** Quita una de las que esperan en los edificios elegidos, de las iguales: la que más iba a tardar en salir. */
  takeBack(item: number): void {
    const { age } = this.me
    let last: { building: Building; slot: number } | null = null
    let most = -Infinity
    for (const building of this.ready) {
      const queue = this.queueOf(building)
      const slot = queue.lastIndexOf(item)
      const wait = waitFor(building, queue.slice(0, slot + 1), age)
      if (slot < 0 || wait <= most) continue
      last = { building, slot }
      most = wait
    }
    if (last) this.cancel(last.building, last.slot)
  }

  /** Derriba el edificio elegido. De uno en uno: con varios sería demasiado fácil equivocarse. */
  demolish(): void {
    const [building, another] = this.chosen
    if (building?.player === PLAYER && !another) this.simulation.order({ kind: 'demolish', player: PLAYER, building: building.id })
  }

  // --- Avisos ---

  say(text: string, tone: Message['tone'], place?: Message['place']): void {
    // Repetido no se amontona: solo se alarga.
    this.messages = [...this.messages.filter((message) => message.text !== text), { id: ++this.written, text, tone, left: MESSAGE_TIME, place }].slice(-MESSAGES)
    this.onMessages()
  }

  /** Dice por qué no se puede hacer lo que se ha pedido. */
  refuse(text: string): void {
    this.say(text, 'mal')
    this.onCue('error')
  }

  /** Avisa de un ataque una sola vez, dure lo que dure. */
  private raiseAlarm({ what, x, y }: Extract<GameEvent, { kind: 'hurt' }>): void {
    const same = this.alarms.find((alarm) => (alarm.x - x) * (alarm.x - x) + (alarm.y - y) * (alarm.y - y) < ALARM_REACH * ALARM_REACH)
    if (same) {
      same.calm = 0
      return
    }
    this.lastAlarm = { x, y, age: 0, calm: 0 }
    this.alarms = [...this.alarms, this.lastAlarm]
    // De las tropas que se están viendo pelear no hace falta decir nada.
    if (this.tick < this.hushed[what] || (what === 'tropa' && this.onScreen(x, y))) return
    this.hushed[what] = this.tick + HUSH[what] * TICKS
    this.say(ALARM_TEXT[what], 'mal', { x, y })
    this.onCue('aviso')
  }

  /** Levanta la niebla, para mirar el mapa al acabar. */
  reveal(): void {
    this.lookout.open()
  }

  // --- El tiempo ---

  /** Avanza la partida lo que ha durado el último fotograma. */
  advance(dt: number): void {
    this.debt = Math.min(this.debt + dt * TICKS * this.pace, CATCH_UP)
    const news: GameEvent[] = []
    while (this.debt >= 1) {
      // Si falta una ruta por llegar se espera: saltársela daría una partida distinta.
      if (!this.simulation.ready) {
        this.debt = 1
        break
      }
      this.simulation.step()
      this.lookout.update()
      this.debt--
      this.markPosts()
      this.placeBeacons()
      this.tell()
      if (this.tick % (RECORD * TICKS) === 0 && !this.outcome) this.record()
      news.push(...this.simulation.events.filter((event) => this.lookout.notices(event)))
    }
    if (news.length > 0) this.news = news
    this.between = this.debt
    for (const goal of this.goals) goal.age += dt / GOAL_TIME
    if (this.goals.some((goal) => goal.age >= 1)) this.goals = this.goals.filter((goal) => goal.age < 1)
    for (const alarm of this.alarms) {
      alarm.age += dt
      alarm.calm += dt * this.pace
    }
    if (this.alarms.some(({ calm }) => calm > ALARM_REST)) this.alarms = this.alarms.filter(({ calm }) => calm <= ALARM_REST)
    for (const message of this.messages) message.left -= dt
    // Se lee al ritmo de quien juega, vaya la partida a la velocidad que vaya.
    if (this.pace > 0 && !this.outcome && this.talk?.advance(dt)) this.onMessages()
    if (this.messages.some(({ left }) => left <= 0)) {
      this.messages = this.messages.filter(({ left }) => left > 0)
      this.onMessages()
    }
  }

  /** Cuenta lo que ha pasado en el último paso y suelta lo que ya no está. */
  private tell(): void {
    const { events } = this.simulation
    if (events.length > 0) {
      const gone = new Set<number>()
      for (const event of events) {
        if (event.kind === 'died') gone.add(event.unit)
        else if (event.kind === 'hurt' && event.player === PLAYER) this.raiseAlarm(event)
        else if (event.kind === 'fallen' && event.player === PLAYER) this.finish('pierde')
        else if (event.kind === 'won' && (this.mission || event.player === PLAYER)) this.finish(event.player === PLAYER ? 'gana' : 'pierde')
        // Cuando ya ha acabado, lo que se derrumbe no es noticia.
        const message = this.outcome ? null : event.kind === 'goal' ? goalText(event, this.script!.mission) : eventText(event, PLAYER, this.sides, this.nameOf)
        if (message) this.say(message.text, message.tone)
        // También cuando un objetivo solo se enseña: el panel tiene que contarlo.
        else if (event.kind === 'goal') this.onMessages()
      }
      if (gone.size > 0) this.selection.drop(gone)
    }
    const { chosen, selection } = this
    if (chosen.length < selection.buildings.length) selection.setBuildings(chosen.map(({ id }) => id))
  }

  /** Apunta cómo va cada bando. */
  private record(): void {
    const { players } = this.economy
    const army = players.map(() => 0)
    const { player, type } = this.units.data.Unit
    for (const id of this.units.all) if (!CIVIL[type[id]!]) army[player[id]!]!++
    // Se hace una lista nueva cada vez: la de antes puede estar guardándose.
    this.history = { army: [...this.history.army, army], gathered: [...this.history.gathered, players.map(({ tally }) => tally.gathered)] }
  }

  private finish(outcome: 'gana' | 'pierde'): void {
    if (this.outcome) return
    this.outcome = outcome
    this.ended = this.tick
    this.record()
    this.report = this.economy.players.flatMap(({ tally }, player) => (this.plays(player) ? [{ player, tally: { ...tally } }] : []))
    this.messages = []
    this.beacons = []
    this.onMessages()
    this.onFinish()
  }

  /** Enseña dónde se va a colocar cada una. */
  private markPosts(): void {
    if (this.sent.length === 0) return
    const { Post, Unit, Job } = this.units.data
    // Las que tienen trabajo van a un árbol o a una obra: ya se ha señalado.
    for (const id of this.sent) if (this.units.has(id) && !Job.task[id]) this.goals.push({ x: Post.x[id]!, z: Post.y[id]!, radius: Unit.radius[id]! * 0.5, age: 0, small: true })
    this.sent = []
  }

  dispose(): void {
    this.paths.dispose?.()
  }
}

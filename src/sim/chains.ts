import { TICKS } from './ticks.ts'
import { Stance, Task, type Units } from './units.ts'

/**
 * Una orden de las que se pueden poner en fila. `x` e `y` dicen dónde estaba lo que hay
 * que hacer cuando se mandó, y `side`, lo que mide de lado si es un edificio.
 */
export type Step =
  /** Ir a un sitio, o ir atacando lo que se encuentre por el camino. */
  | { kind: 'move' | 'assault'; x: number; y: number }
  /** Atacar a una unidad, o a un edificio si el número es negativo. */
  | { kind: 'attack'; foe: number; x: number; y: number; side: number }
  | { kind: 'gather'; node: number; x: number; y: number }
  /** Trabajar en un edificio. Con `site` es una obra: si al llegarle el turno ya está hecha, se salta. */
  | { kind: 'work'; building: number; site: boolean; x: number; y: number; side: number }
  /** Explorar por su cuenta. No tiene un sitio: `x` e `y` valen 0. */
  | { kind: 'explore'; x: number; y: number }

/** Una orden de la lista, con el número que hace en ella. Lo conserva aunque se cumplan las de antes. */
export type Errand = Step & { readonly turn: number }

/** Las que salen juntas a cumplir una orden: adónde van y el radio que ocuparán allí. */
export interface Party {
  ids: readonly number[]
  readonly x: number
  readonly y: number
  readonly radius: number
}

/** Unas unidades que cumplen a la vez la misma lista de órdenes. */
export interface Squad extends Party {
  readonly player: number
  /** Cuántas eran al salir. Quien se queda atrás sigue contando como parte del grupo entero. */
  readonly crowd: number
  /** Lo que hacen ahora, y lo que harán después. */
  readonly doing: Errand
  pending: readonly Errand[]
  /** ¿Se ha sumado alguna de sus órdenes a otra? Entonces se dibuja lo que les queda. */
  chained: boolean
  /** Paso en el que llegó la primera adonde van todas, o 0. */
  since: number
}

/** Cómo se cumplen las órdenes. */
export interface Orders {
  /** Pone a unas unidades con una orden; al principio de la lista eran `crowd`. Devuelve los grupos en los que han salido, o `null` si ya no tiene sentido. */
  begin(player: number, ids: readonly number[], step: Step, crowd: number): Party[] | null
  /** ¿Se puede cumplir todavía? */
  stands(player: number, step: Step): boolean
  /** Lo que está haciendo por su cuenta y conviene que acabe antes de nada: una obra. */
  current(id: number): Extract<Step, { kind: 'work' }> | null
  /** ¿Se ha quedado sin nada nuevo que ver quien explora? */
  hasExplored(id: number): boolean
  /** Ya no quedaba nada que cumplir. */
  onEnd(ids: readonly number[]): void
}

/** Órdenes que caben en la lista, además de la que se está cumpliendo. */
const MOST = 40
/** A esta distancia del grupo ya formado cuentan como llegadas: así doblan la esquina sin pararse. */
const MARGIN = 0.8
/** Solo se espera a las que vengan cerca, y estos segundos como mucho; si el grupo es grande, alguno más. */
const NEAR = 10
const PATIENCE = 6
/** Al avanzar atacando nadie sigue mientras pelee alguna de las suyas a menos de estas casillas. */
const HELP = 24

/**
 * Las órdenes en fila: qué está cumpliendo cada unidad y qué le han mandado para después.
 * Cuando acaba una cosa, la pone con la siguiente.
 */
export class Chains {
  private readonly units: Units
  private readonly orders: Orders
  private readonly squads = new Set<Squad>()
  /** El grupo de cada unidad. La que no está en ninguno no tiene nada a medias. */
  private readonly squadOf: (Squad | undefined)[] = []

  constructor(units: Units, orders: Orders) {
    this.units = units
    this.orders = orders
  }

  // --- Órdenes ---

  /** Manda algo. Con `later`, la que tenga otra orden a medias la acaba antes; si no, olvida todas las que tuviera. */
  order(player: number, ids: readonly number[], step: Step, later = false): void {
    if (ids.length === 0) return
    const first = { ...step, turn: 1 }
    if (!later) return void this.launch(player, ids, [first], false)
    const free: number[] = []
    // A una obra se va ya, aunque se les acabe de mandar recoger algo: después vuelven a ello.
    const atOnce = step.kind === 'work' && step.site
    for (const [squad, members] of this.partsOf(ids)) {
      if (!squad || (atOnce && this.isGathering(squad))) free.push(...members)
      else this.append(members.length < squad.ids.length ? this.detach(squad, members) : squad, step)
    }
    // Quien está en una obra por su cuenta también la acaba.
    const sites = new Map<number, { site: Step; members: number[] }>()
    const idle = free.filter((id) => {
      const site = this.orders.current(id)
      if (!site) return true
      const crew = sites.get(site.building)
      if (crew) crew.members.push(id)
      else sites.set(site.building, { site, members: [id] })
      return false
    })
    for (const { site, members } of sites.values()) this.enlist({ player, ids: members, crowd: members.length, x: site.x, y: site.y, radius: 0, doing: { ...site, turn: 1 }, pending: [{ ...step, turn: 2 }], chained: true, since: 0 })
    if (idle.length) this.launch(player, idle, [first], true)
  }

  /** Olvidan lo que tuvieran mandado. */
  drop(ids: readonly number[]): void {
    for (const [squad, members] of this.partsOf(ids)) {
      if (!squad) continue
      for (const id of members) this.squadOf[id] = undefined
      squad.ids = squad.ids.filter((id) => this.squadOf[id] === squad)
      if (squad.ids.length === 0) this.squads.delete(squad)
    }
  }

  /** Una unidad que ya no está. Su número se reutiliza: nadie puede tener encargado atacarla. */
  forget(id: number): void {
    this.drop([id])
    const isAfterIt = (step: Step) => step.kind === 'attack' && step.foe === id
    for (const squad of this.squads) if (squad.pending.some(isAfterIt)) squad.pending = squad.pending.filter((step) => !isAfterIt(step))
  }

  /** ¿Le espera otra orden que todavía se pueda cumplir? */
  hasNext(id: number): boolean {
    const squad = this.squadOf[id]
    return squad !== undefined && this.awaits(squad)
  }

  /** Las que están explorando por su cuenta, de menor a mayor. */
  get explorers(): number[] {
    return [...this.squads].flatMap(({ ids, doing }) => (doing.kind === 'explore' ? ids : [])).sort((a, b) => a - b)
  }

  /** Los grupos en los que están unas unidades. */
  of(ids: readonly number[]): Squad[] {
    return [...this.partsOf(ids).keys()].filter((squad) => squad !== undefined)
  }

  /** Empiezan la primera orden de una lista que todavía tenga sentido. ¿Había alguna? */
  private launch(player: number, ids: readonly number[], steps: readonly Errand[], chained: boolean, crowd = 0): boolean {
    for (const [k, doing] of steps.entries()) {
      const parties = this.orders.begin(player, ids, doing, crowd)
      if (!parties) continue
      for (const party of parties) this.enlist({ player, ...party, crowd: Math.max(crowd, party.ids.length), doing, pending: steps.slice(k + 1), chained, since: 0 })
      return true
    }
    return false
  }

  private enlist(squad: Squad): void {
    this.drop(squad.ids)
    this.squads.add(squad)
    for (const id of squad.ids) this.squadOf[id] = squad
  }

  private append(squad: Squad, step: Step): void {
    const { doing, pending } = squad
    if (pending.length < MOST) squad.pending = [...pending, { ...step, turn: (pending.at(-1) ?? doing).turn + 1 }]
    squad.chained = true
  }

  /** Separa a unas cuantas de su grupo, con la misma lista. */
  private detach(squad: Squad, ids: readonly number[]): Squad {
    const part = { ...squad, ids }
    this.enlist(part)
    return part
  }

  /** Reparte unas unidades según el grupo en el que están. */
  private partsOf(ids: readonly number[]): Map<Squad | undefined, number[]> {
    const parts = new Map<Squad | undefined, number[]>()
    for (const id of ids) {
      const squad = this.squadOf[id]
      const part = parts.get(squad)
      if (part) part.push(id)
      else parts.set(squad, [id])
    }
    return parts
  }

  // --- Cada paso ---

  step(tick: number): void {
    // Los grupos que salen ahora a otra cosa no se miran hasta el paso siguiente.
    const squads = [...this.squads]
    for (const squad of squads) {
      const done = this.finished(squad, tick)
      if (done.length === 0) continue
      const { player, pending, chained, crowd } = squad
      this.drop(done)
      // Las que se quedan atrás siguen la misma lista a su paso.
      squad.since = 0
      if (pending.length > 0 && !this.launch(player, done, pending, chained, crowd)) this.orders.onEnd(done)
    }
  }

  /** ¿Lo único que tienen mandado es recoger, que no se acaba nunca? */
  private isGathering({ ids, doing, pending }: Squad): boolean {
    const { task } = this.units.data.Job
    return pending.length === 0 && (doing.kind === 'gather' || ids.some((id) => task[id] === Task.Farm))
  }

  private awaits({ player, pending }: Squad): boolean {
    return pending.some((step) => this.orders.stands(player, step))
  }

  /** Las que ya han cumplido lo que hacían. */
  private finished(squad: Squad, tick: number): readonly number[] {
    const { doing, ids } = squad
    if (doing.kind === 'move' || doing.kind === 'assault') return this.arrived(squad, tick)
    if (doing.kind === 'attack') {
      const { stance, foe } = this.units.data.Fight
      return ids.some((id) => stance[id] === Stance.Strike && foe[id] === doing.foe) ? [] : ids
    }
    const more = this.awaits(squad)
    // Como recoger, explorar no se acaba nunca si no hay nada detrás.
    if (doing.kind === 'explore') return more ? ids.filter((id) => this.orders.hasExplored(id)) : []
    return ids.filter((id) => this.hasWorked(id, doing, more))
  }

  /** Van juntas: la primera en llegar espera un poco a las que vienen cerca, y siguen todas a la vez. */
  private arrived(squad: Squad, tick: number): readonly number[] {
    const { x, y, radius, doing } = squad
    const { Position, Fight } = this.units.data
    const there: number[] = []
    let late = false
    for (const id of squad.ids) {
      const dx = Position.x[id]! - x
      const dy = Position.y[id]! - y
      const far = Math.sqrt(dx * dx + dy * dy)
      if (doing.kind === 'assault' && Fight.foe[id] && far < radius + HELP) {
        squad.since = 0
        return []
      }
      const still = !this.units.isMoving(id) && !Fight.foe[id] && !Fight.out[id]
      // Quien ya había llegado puede haberse apartado un poco para defenderse.
      const guards = doing.kind === 'move' && Fight.stance[id] === Stance.Guard && far < radius + NEAR
      if (far < radius + MARGIN || still || guards) there.push(id)
      else late ||= far < radius * 2 + NEAR
    }
    if (there.length === 0 || !late) return there
    squad.since ||= tick
    return tick - squad.since < (PATIENCE + radius) * TICKS ? [] : there
  }

  /**
   * ¿Ha cumplido ya su encargo? Con otra orden detrás, recoger dura un viaje, y el aldeano se
   * para él solo al dejar la carga. Sin nada detrás basta con que se haya puesto a ello.
   */
  private hasWorked(id: number, doing: Step, more: boolean): boolean {
    const { task, target, home, worked } = this.units.data.Job
    if (!task[id]) return !this.units.isMoving(id)
    if (more) return false
    if (task[id] === Task.Build) return doing.kind !== 'work' || target[id] !== doing.building
    if (doing.kind === 'work' && task[id] !== Task.Farm) return !home[id]
    return worked[id] === 1 && !home[id]
  }

  // --- Guardar ---

  save(): Squad[] {
    return structuredClone([...this.squads])
  }

  /** Solo vale recién creada, con las unidades ya cargadas. */
  load(squads: readonly Squad[]): void {
    for (const squad of structuredClone(squads)) this.enlist(squad)
  }

  /** Números que resumen lo que queda por hacer, para comparar dos partidas. */
  *summary(): Iterable<number> {
    for (const { ids, pending } of this.squads) {
      if (pending.length === 0) continue
      yield* ids
      for (const step of pending) yield* [step.kind.length, step.x, step.y, step.kind === 'attack' ? step.foe : 0]
    }
  }
}

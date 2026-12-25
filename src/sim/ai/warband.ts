import type { TargetClass } from '../combat/weapons.ts'
import { distanceTo } from '../economy/buildings.ts'
import { BUILDINGS, type BuildingType } from '../economy/rules.ts'
import { Suelo } from '../map/types.ts'
import type { Sighting } from '../sight.ts'
import { clamp } from '../maths.ts'
import { TICKS } from '../ticks.ts'
import { UNIT_STATS, UNIT_TYPES, type UnitType } from '../units.ts'
import { FORT, gapBetween, middleOf, WORTH, worthOf, type Board, type Camp, type Point, type Self } from './camp.ts'

const MINUTE = 60 * TICKS
/** Casillas delante de su base donde se reúne el ejército. */
const MUSTER = 11
/** Casillas alrededor de un ataque que cuentan para saber quién va ganando. */
const FIELD = 14
/** Si pasa tanto tiempo sin juntar la fuerza que quería, ataca con menos. */
const PATIENCE = 2.5 * MINUTE
/** Tras rechazar un ataque, tiempo que tiene para responder con lo que quede, y lo mínimo con lo que sale. */
const REPLY = 1.2 * MINUTE
const SQUAD = 8
/** Pasos que insiste en un edificio al que no consigue hacer daño, y los que lo deja en paz. */
const INSIST = 25 * TICKS
const SHUN = 60 * TICKS
/** Pasos que se tarda, como mucho, en ir a mirar un sitio. */
const SEEK = 4 * MINUTE
/** Vuelta que da el explorador alrededor de la base: distancia y paradas. */
const BEAT = 29
const STOPS = 10
/** Lado de las zonas en las que divide el mapa para buscar a quien se esconde. */
const ZONE = 14

/** Lo que apetece atacar cada edificio, en casillas: cuanto menos, antes. */
const TASTE: Partial<Record<BuildingType, number>> = { casa: 3, cultivo: 25, torre: 5, almacen: -2, molino: -2 }
/** Ejército de partida, y cuánto anima ver a cada clase de rival. */
const MIX: Record<UnitType, { base: number; against: Partial<Record<TargetClass, number>> }> = {
  aldeano: { base: 0, against: {} },
  soldado: { base: 1, against: { caballeria: 1.6 } },
  legionario: { base: 0.8, against: { infanteria: 0.6, arqueria: 0.6 } },
  berserker: { base: 0.8, against: { infanteria: 1.2 } },
  arquero: { base: 0.8, against: { infanteria: 1.6 } },
  jinete: { base: 0.55, against: { arqueria: 1.6, asedio: 2 } },
  carro: { base: 0.6, against: { caballeria: 0.8, asedio: 1 } },
  catapulta: { base: 0.45, against: {} },
  carreta: { base: 0, against: {} },
}

/** A por qué va un ataque. */
interface Goal extends Point {
  /** Edificio, o 0 si solo es un sitio. */
  building: number
  health: number
  since: number
}

/** Lleva el ejército: lo reúne, defiende la base, ataca y se retira. */
export class Warband {
  private readonly board: Board
  private readonly self: Self
  /** Quienes están fuera atacando, y de ellos los refuerzos que aún van de camino. */
  private readonly force = new Set<number>()
  private readonly late = new Set<number>()
  private phase: 'reunir' | 'atacar' | 'volver' = 'reunir'
  private waves = 0
  /** Paso en el que empieza a prepararse y paso a partir del que puede salir el siguiente ataque. */
  private since: number
  private next: number
  private victim = -1
  private goal: Goal | null = null
  /** Lo peor que ha tenido en casa desde que está en peligro, y paso hasta el que puede devolver el golpe. */
  private alarm = 0
  private reply = 0
  /** Edificios que no hay manera de derribar, y paso hasta el que los olvida. */
  private readonly shunned = new Map<number, number>()
  /** Zonas en las que ya ha buscado. */
  private readonly searched = new Set<number>()
  /** Lo más que ha visto de cada tipo de rival; se va olvidando. */
  private readonly seen = UNIT_TYPES.map(() => 0)
  private muster: Point | null = null
  private readonly led = new Set<number>()
  private scout = -1
  private stop = -1
  private rested = 0

  /** `haste` adelanta o retrasa el primer ataque: dos rivales iguales no atacan a la vez. */
  constructor(board: Board, self: Self, haste: number) {
    this.board = board
    this.self = self
    this.next = Math.round(self.level.ataque.minuto * haste * MINUTE)
    this.since = this.next * 0.45
  }

  save() {
    const { force, late, phase, waves, since, next, victim, goal, alarm, reply, shunned, searched, seen, muster, led, scout, stop, rested } = this
    return structuredClone({ force, late, phase, waves, since, next, victim, goal, alarm, reply, shunned, searched, seen, muster, led, scout, stop, rested })
  }

  /** Puede haber tipos de tropa que no existían cuando se guardó. */
  load({ seen, ...saved }: ReturnType<Warband['save']>): void {
    Object.assign(this, structuredClone(saved))
    for (const [type, worth] of seen.entries()) this.seen[type] = worth
  }

  /** Lo que calcula que tiene el rival. */
  private get enemy(): number {
    return this.seen.reduce((sum, worth) => sum + worth, 0)
  }

  /** Fuerza que quiere reunir para el próximo ataque: la que toca, o más si ha visto un ejército mayor. */
  private get goalStrength(): number {
    const { economy } = this.board
    const { level, player } = this.self
    const { enemy } = this
    return Math.min(Math.max(level.ataque.tropas + this.waves * level.ataque.aumento, enemy * level.prudencia), level.tropas[economy.players[player]!.age]! * 0.8)
  }

  /** Fuerza que debería haber ya, para llegar a tiempo. */
  quota(tick: number): number {
    return this.goalStrength * clamp((tick - this.since) / (this.next - this.since), 0, 1)
  }

  /** Una unidad ya no está: su número lo puede llevar otra. */
  forget(id: number): void {
    this.force.delete(id)
    this.late.delete(id)
    if (this.scout !== id) return
    this.scout = -1
    this.stop = -1
    this.rested = Infinity
  }

  /** Ha caído alguien de otro bando a manos de los suyos. */
  score(type: number): void {
    this.seen[type] = Math.max(0, this.seen[type]! - WORTH[type]!)
  }

  /** Ganas de tener más de un tipo de tropa: lo que le falta para el ejército que quiere. */
  wish(unit: number): number {
    const { units, economy, sight } = this.board
    const { player, level } = this.self
    const { type, player: owner } = units.data.Unit
    const { age, traits } = economy.players[player]!
    const { enemy } = this
    const own = Object.values(traits.trains).flat()
    const pull = UNIT_TYPES.map((name, k) => {
      if (UNIT_STATS[k]!.edad > age || !own.includes(k)) return 0
      const { base, against } = MIX[name]
      if (!level.contrarresta || enemy < 1) return base
      return base + UNIT_STATS.reduce((sum, { clase }, n) => sum + ((against[clase] ?? 0) * this.seen[n]!) / enemy, 0)
    })
    const have = UNIT_TYPES.map(() => 0)
    for (const id of units.all) if (owner[id] === player && !this.board.isLed(id)) have[type[id]!]! += WORTH[type[id]!]!
    for (const { player: mine, queue } of economy.buildings.all) if (mine === player) for (const item of queue) if (WORTH[item]) have[item]! += WORTH[item]!
    // Sin nada que derribar a la vista bastan unas pocas catapultas.
    const siege = UNIT_TYPES.indexOf('catapulta')
    if (sight.known[player]!.size === 0) pull[siege]! *= 0.5
    const sum = pull.reduce((a, b) => a + b, 0) || 1
    const army = have.reduce((a, b) => a + b, 0) + 4
    return pull[unit] ? (pull[unit]! / sum) * army - have[unit]! + 0.5 : 0
  }

  think(camp: Camp): void {
    this.muster ??= this.findMuster()
    this.remember(camp)
    this.lead(camp)
    const home = camp.soldiers.filter((id) => !this.force.has(id) && id !== this.scout)
    this.watch(camp)
    if (camp.intruders.length > 0) this.defend(camp, home)
    else this.regroup(home)
    if (this.phase === 'atacar') this.press(camp, home)
    else if (this.phase === 'volver') this.comeBack(camp)
    else if (camp.danger === 0) this.prepare(camp, home)
    this.explore(camp, home)
  }

  // --- En casa ---

  private findMuster(): Point {
    const { base, front } = this.self
    const { ground } = this.board
    const gap = gapBetween(base, front) || 1
    const at = { x: base.x + ((front.x - base.x) / gap) * MUSTER, y: base.y + ((front.y - base.y) / gap) * MUSTER }
    const cell = ground.nearest(at.x, at.y, ground.regionAt(base.x, base.y + 4))
    return cell < 0 ? at : { x: (cell % ground.size) + 0.5, y: Math.floor(cell / ground.size) + 0.5 }
  }

  /** Apunta qué tropas lleva la gente: con eso decide cuáles entrenar. */
  private remember({ foes }: Camp): void {
    const now = UNIT_TYPES.map(() => 0)
    const { type } = this.board.units.data.Unit
    for (const id of foes) now[type[id]!]! += WORTH[type[id]!]!
    for (const k of this.seen.keys()) this.seen[k] = Math.max(now[k]!, this.seen[k]! * (1 - 0.004 * this.self.level.pausa))
  }

  /** Lo que sale de los edificios de tropa va al punto de reunión. */
  private lead({ buildings }: Camp): void {
    const { player } = this.self
    for (const { id, type, done } of buildings) {
      if (!done || this.led.has(id) || !BUILDINGS[type].entrena || BUILDINGS[type].avanza) continue
      this.led.add(id)
      this.board.order({ kind: 'rally', player, building: id, ...this.muster! })
    }
  }

  /** Devuelve al punto de reunión a quien se haya quedado por ahí. */
  private regroup(home: readonly number[]): void {
    const { units } = this.board
    const { Post, Fight } = units.data
    const { x, y } = this.muster!
    const away = home.filter((id) => !Fight.foe[id] && !units.isMoving(id) && gapBetween({ x: Post.x[id]!, y: Post.y[id]! }, { x, y }) > 7)
    if (away.length) this.board.order({ kind: 'assault', player: this.self.player, units: away, x, y })
  }

  /** Rechazar un ataque deja al otro sin tropas: es el mejor momento para ir a por él. */
  private watch({ tick, danger }: Camp): void {
    if (danger > 0) this.alarm = Math.max(this.alarm, danger)
    else if (this.alarm > 0) {
      if (this.self.level.contrarresta && this.alarm >= SQUAD / 2) this.reply = tick + REPLY
      this.alarm = 0
    }
  }

  /** Alguien se ha metido en casa. */
  private defend({ intruders, danger }: Camp, home: readonly number[]): void {
    const { units } = this.board
    const { base, level } = this.self
    const { Position, Post, Fight } = units.data
    const at = (id: number) => ({ x: Position.x[id]!, y: Position.y[id]! })
    const target = intruders.reduce((best, id) => (gapBetween(at(id), base) < gapBetween(at(best), base) ? id : best))
    const strength = worthOf(units, home)
    // El ataque vuelve si está cerca, o si en casa no pueden solos.
    if (this.phase === 'atacar' && level.retirada > 0 && strength < danger && danger > worthOf(units, [...this.force]) * 0.35) this.retreat()
    // Junto al centro ayudan sus flechas; lejos, si no hay fuerza, mejor esperar allí.
    const brave = strength >= danger * 0.6 || gapBetween(at(target), base) < 10
    const goal = brave ? at(target) : this.toward(5)
    const send = home.filter((id) => !Fight.foe[id] && gapBetween({ x: Post.x[id]!, y: Post.y[id]! }, goal) > 4.5)
    if (send.length) this.board.order({ kind: 'assault', player: this.self.player, units: send, ...goal })
  }

  private toward(far: number): Point {
    const { base, front } = this.self
    const gap = gapBetween(base, front) || 1
    return { x: base.x + ((front.x - base.x) / gap) * far, y: base.y + ((front.y - base.y) / gap) * far }
  }

  // --- Atacar ---

  /** Sale en cuanto es la hora y hay bastante gente. */
  private prepare({ tick }: Camp, home: readonly number[]): void {
    const strength = worthOf(this.board.units, home)
    const answers = tick < this.reply && strength >= Math.max(SQUAD, this.enemy * 1.5)
    if (!answers && (tick < this.next || strength < this.goalStrength * (tick - this.next > PATIENCE ? 0.7 : 1))) return
    this.chooseVictim()
    if (this.victim < 0) return
    this.waves++
    this.phase = 'atacar'
    this.reply = 0
    this.goal = null
    this.searched.clear()
    for (const id of home) this.force.add(id)
  }

  /** El rival que tenga más cerca. */
  private chooseVictim(): void {
    const { map, economy } = this.board
    const { base, player } = this.self
    const alive = map.bases.filter(({ jugador }) => jugador !== player && economy.players[jugador]!.seated && !economy.players[jugador]!.fallen)
    this.victim = alive.sort((a, b) => gapBetween(a, base) - gapBetween(b, base) || a.jugador - b.jugador)[0]?.jugador ?? -1
  }

  /** Un ataque en marcha: mira si va bien y da el siguiente objetivo a quien ha acabado. */
  private press(camp: Camp, home: readonly number[]): void {
    const { units, economy } = this.board
    const { level, player } = this.self
    const { Position, Fight } = units.data
    const members = [...this.force].filter((id) => !this.late.has(id))
    if (members.length === 0) return this.retreat()
    if (economy.players[this.victim]!.fallen) {
      this.chooseVictim()
      this.goal = null
      if (this.victim < 0) return this.retreat()
    }
    const middle = middleOf(units, members)
    const at = (id: number) => ({ x: Position.x[id]!, y: Position.y[id]! })
    const isNear = (id: number) => gapBetween(at(id), middle) < FIELD
    for (const id of this.late) if (isNear(id)) this.late.delete(id)
    if (level.retirada > 0) {
      let theirs = worthOf(units, camp.foes.filter(isNear))
      for (const known of this.board.sight.known[player]!.values()) if (known.done && FORT[known.type] && distanceTo(known, middle.x, middle.y) < FIELD * 0.7) theirs += FORT[known.type]!
      if (theirs > worthOf(units, members.filter(isNear)) * level.retirada) return this.retreat()
    }

    // Un refuerzo que llega cuando los demás ya se han ido va a donde estén.
    const isIdle = (id: number) => !Fight.foe[id] && !units.isMoving(id)
    const behind = [...this.late].filter(isIdle)
    if (behind.length) this.board.order({ kind: 'assault', player, units: behind, ...middle })
    // Los refuerzos van en grupo: de uno en uno no sirven de nada.
    if (level.refuerzos > 0 && camp.danger === 0 && worthOf(units, home) >= Math.max(level.refuerzos, worthOf(units, members) * 0.4)) {
      for (const id of home) {
        this.force.add(id)
        this.late.add(id)
      }
      const { x, y } = this.goal ?? middle
      this.board.order({ kind: 'assault', player, units: [...home], x, y })
    }

    let idle = members.filter(isIdle)
    const { goal } = this
    if (goal && !goal.building) {
      // Un sitio está mirado cuando llega la mitad. A quien ya está allí no se le manda otra vez:
      // siendo muchos, se quitarían el puesto unos a otros sin acabar nunca.
      const reach = 4 + Math.sqrt(members.length)
      const isThere = (id: number) => !Fight.foe[id] && gapBetween(at(id), goal) < reach
      if (members.filter(isThere).length >= members.length * 0.5 || camp.tick - goal.since > SEEK) this.goal = null
      else idle = idle.filter((id) => !isThere(id))
    }
    if (this.goal && idle.length === 0) return
    if (goal?.building) {
      const target = this.board.sight.known[player]!.get(goal.building)
      if (!target) this.goal = null
      // Mientras quede algo que derribar y vaya cayendo, se sigue.
      else if (target.health < goal.health) Object.assign(goal, { health: target.health, since: camp.tick })
      else if (camp.tick - goal.since > INSIST) {
        this.shunned.set(goal.building, camp.tick + SHUN)
        this.goal = null
      }
    }
    const fresh = this.goal === null
    this.goal ??= this.pickGoal(middle, camp.tick, worthOf(units, members))
    const { x, y } = this.goal
    // A un sitio nuevo salen todos juntos; de un edificio a otro, según van acabando.
    const together = fresh && (!goal?.building || idle.length > members.length * 0.4)
    this.board.order({ kind: 'assault', player, units: together ? members.filter((id) => !Fight.foe[id]) : idle, x, y })
  }

  /** Lo siguiente que atacar: un edificio que conozca, o donde pueda haberlos. */
  private pickGoal(from: Point, tick: number, strength: number): Goal {
    const { sight, map } = this.board
    let best: Sighting | null = null
    let least = Infinity
    for (const known of sight.known[this.self.player]!.values()) {
      if (known.player !== this.victim || (this.shunned.get(known.id) ?? 0) > tick) continue
      // Al centro, con fuerza de sobra: es lo que decide la partida.
      const taste = known.type === 'centro' ? (strength > 16 ? -14 : 12) : (TASTE[known.type] ?? 0)
      const cost = distanceTo(known, from.x, from.y) + taste
      if (cost >= least) continue
      best = known
      least = cost
    }
    if (best) return { x: best.x + best.side / 2, y: best.y + best.side / 2, building: best.id, health: best.health, since: tick }
    const base = map.bases.find(({ jugador }) => jugador === this.victim)!
    const zone = this.zoneOf(base)
    if (!this.searched.has(zone)) {
      this.searched.add(zone)
      return { x: base.x + 0.5, y: base.y + 0.5, building: 0, health: 0, since: tick }
    }
    return { ...this.search(from), building: 0, health: 0, since: tick }
  }

  private zoneOf({ x, y }: Point): number {
    return Math.floor(y / ZONE) * 64 + Math.floor(x / ZONE)
  }

  /** El rival tiene algo escondido: recorre el mapa, de lo más cercano a lo más lejano. */
  private search(from: Point): Point {
    const { map, ground } = this.board
    const region = ground.regionAt(from.x, from.y)
    let best: Point = from
    let least = Infinity
    for (let y = ZONE / 2; y < map.size; y += ZONE) {
      for (let x = ZONE / 2; x < map.size; x += ZONE) {
        if (this.searched.has(this.zoneOf({ x, y })) || map.ground[ground.cellAt(x, y)] === Suelo.Agua || ground.regionAt(x, y) !== region) continue
        const far = gapBetween({ x, y }, from)
        if (far >= least) continue
        least = far
        best = { x, y }
      }
    }
    // Lo ha mirado todo: vuelve a empezar.
    if (least === Infinity) this.searched.clear()
    this.searched.add(this.zoneOf(best))
    return best
  }

  /** A casa sin pararse a pelear. */
  private retreat(): void {
    this.phase = 'volver'
    if (this.force.size) this.board.order({ kind: 'move', player: this.self.player, units: [...this.force], ...this.muster! })
  }

  private comeBack({ tick }: Camp): void {
    const { units } = this.board
    const members = [...this.force]
    if (members.length && members.some((id) => units.isMoving(id)) && gapBetween(middleOf(units, members), this.muster!) > 12) return
    this.rest(tick)
  }

  /** Se acabó este ataque. */
  private rest(tick: number): void {
    this.force.clear()
    this.late.clear()
    this.goal = null
    this.phase = 'reunir'
    this.since = tick
    this.next = tick + Math.round(this.self.level.ataque.descanso * MINUTE)
  }

  // --- Explorar ---

  /** El primero que se entrena da una vuelta por los alrededores, para saber qué hay. */
  private explore({ tick, danger }: Camp, home: readonly number[]): void {
    const { units, ground, map } = this.board
    if (this.scout < 0) {
      if (this.stop >= STOPS || danger > 0 || home.length === 0 || tick < this.rested) return
      this.scout = home[0]!
    }
    if (units.isMoving(this.scout) || units.data.Fight.foe[this.scout]) return
    if (++this.stop >= STOPS) {
      // Ya ha dado la vuelta: se une a los demás.
      this.scout = -1
      return
    }
    const { base, front, player } = this.self
    const gap = gapBetween(base, front) || 1
    // Empieza por el lado del enemigo y gira.
    let ax = (front.x - base.x) / gap
    let ay = (front.y - base.y) / gap
    const [cos, sin] = TURN
    for (let k = 0; k < this.stop; k++) [ax, ay] = [ax * cos - ay * sin, ax * sin + ay * cos]
    const x = Math.max(3, Math.min(map.size - 4, base.x + ax * BEAT))
    const y = Math.max(3, Math.min(map.size - 4, base.y + ay * BEAT))
    if (ground.inside(x, y)) this.board.order({ kind: 'move', player, units: [this.scout], x, y })
  }
}

/** Coseno y seno de una décima de vuelta. */
const TURN = [0.8090169943749475, 0.5877852522924731] as const

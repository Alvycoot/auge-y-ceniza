import { fits } from './formation.ts'
import { UNREACHED } from './grid.ts'
import { clamp, cosTurn, sinTurn } from './maths.ts'
import { NO_STEP, STEP_X, STEP_Y } from './paths/finder.ts'
import type { Routes } from './paths/routes.ts'
import { BUILT, clearLine, NARROW, NORMAL, OBSTACLE, type WalkGrid } from './paths/walk-grid.ts'
import { TICKS } from './ticks.ts'
import { MAX_UNITS, UNIT_STATS, type Units } from './units.ts'

const DT = 1 / TICKS

/** Cada cuántos pasos vuelve a mirar cada unidad por dónde seguir. Se turnan. */
const LOOK_EVERY = 4
/**
 * Casillas de la ruta que mira por delante. Un grupo grande mira cerca, para doblar las
 * esquinas a lo ancho y no en fila; uno pequeño, lejos, para andar más recto.
 */
const LOOK_AHEAD = { large: 6, small: 16 }
/** Ancho desde el que un grupo cuenta como grande. */
const LARGE = 4
/** Lado de las celdas para encontrar vecinos; no puede ser menor que dos unidades juntas y un poco más. */
const CELL = 1.5
/** Segundos por delante con los que se prevé un choque. */
const FORESIGHT = 1
/** Repasos por paso para separar a las que se pisan. */
const PASSES = 3
/** Al mirar si se cabe en línea recta, cada una cuenta como un poco más delgada: así no se atranca por rozar una esquina. */
export const SLIM = 0.92
/** Distancia a la que se da por llegada. */
const ARRIVED = 0.12
/** Un paso por agua poco profunda va a este ritmo. */
const FORD_PACE = 0.65
/** Cada cuánto se comprueba si alguien se ha quedado atascado. */
const CHECK_EVERY = TICKS
/** Parte de su velocidad que tiene que mantener para no contar como atascada. */
const PROGRESS = 0.15
/** Segundos atascada a partir de los que se cuela entre sus compañeras. */
const SQUEEZE = 3
/** Una quieta a esta distancia de su sitio vuelve andando; más cerca, deslizándose, y por menos de `CLOSE` no se molesta. */
const STRAY = 0.45
const CLOSE = 0.06
/** Una suelta a la que una riada de gente se ha llevado más lejos que esto vuelve cuando pasa. */
const SWEPT = 4
/** Pasos sin empujones que espera antes de volver. Cada intento fallido dobla la espera, para que no se estorben unas a otras. */
const CALM = 6
/** Intentos de volver a su sitio antes de darlo por perdido. */
const TRIES = 3
/** Pasos de calma con los que se olvidan los intentos fallidos. */
const RESTED = 200
/** Pasos seguidos apretujada a los que deja de esperar y sale, abriéndose paso: hacia su sitio o, si anda suelta, a un hueco libre. */
const PRESSED = 100
/** Casillas que mira como mucho para encontrar ese hueco. */
const SEARCH = 600
/** Segundos sin avanzar que aguanta de camino, por si hay cola en un paso estrecho: más cuantas más van. */
const QUEUE = { least: 30, each: 2.5, most: 240 }
/** Lo mismo cuando ya está junto al destino. */
const PATIENCE = { least: 5, each: 20, most: 30 }
/** Lo que gana o pierde de velocidad en un paso. */
const SPEED_UP = 0.45
const SLOW_DOWN = 0.9

/** Orden de ir a un sitio. */
export interface March {
  x: number
  y: number
  faceX: number
  faceY: number
  pace: number
  /** Ruta compartida, o 0 si no hace falta. */
  route: number
  /** Número de la orden: las que lo comparten pueden intercambiarse los sitios. */
  group: number
  lane: number
  span: number
  /** Radio que ocupa el grupo alrededor del destino, y cuántas son. */
  near: number
  crowd: number
  /** 1 si el sitio es un hueco cualquiera en el que alguien se conformó. */
  loose: number
  /** Intentos fallidos de volver a él. */
  tries: number
}

const waitOf = (tries: number) => CALM << tries
const patienceOf = (crowd: number, { least, each, most }: typeof QUEUE) => Math.min(most, least + crowd / each)

const TURN = UNIT_STATS.map(({ giro }) => ({ cos: cosTurn(giro * DT), sin: sinTurn(giro * DT) }))

/**
 * Mueve a todas las unidades un paso.
 *
 * Cada una anda hacia el punto más lejano de su ruta que tiene a la vista, se aparta
 * de quien va a cruzarse con ella y, al final, se separa a las que se pisan. Todo con
 * sumas, productos y raíces, y siempre en el mismo orden: el resultado se puede repetir.
 */
export class Movement {
  private readonly units: Units
  private readonly grid: WalkGrid
  private readonly routes: Routes
  /** 1 en las casillas de vado. */
  private readonly ford: Uint8Array

  // Datos de trabajo de un solo paso.
  private readonly nextX = new Float64Array(MAX_UNITS)
  private readonly nextY = new Float64Array(MAX_UNITS)
  private readonly moving = new Uint8Array(MAX_UNITS)
  private readonly steer = new Float64Array(MAX_UNITS)
  private readonly pushed = new Uint8Array(MAX_UNITS)
  /** 1 si en este paso ha topado con un muro. */
  private readonly walled = new Uint8Array(MAX_UNITS)
  /** 1 si no tiene sitio para apartarse, o lleva un rato sin poder avanzar. */
  private readonly cramped = new Uint8Array(MAX_UNITS)
  /** 1 en quien tiene a otra tan cerca como para estorbarse. */
  private readonly beside = new Uint8Array(MAX_UNITS)
  private readonly perSide: number
  private readonly cellStart: Int32Array
  private readonly cellOf = new Int32Array(MAX_UNITS)
  private readonly sorted = new Int32Array(MAX_UNITS)
  private pairs = new Int32Array(4096)
  private pairCount = 0

  constructor(units: Units, grid: WalkGrid, ford: Uint8Array, routes: Routes) {
    this.units = units
    this.grid = grid
    this.ford = ford
    this.routes = routes
    this.perSide = Math.ceil(grid.size / CELL)
    this.cellStart = new Int32Array(this.perSide * this.perSide + 1)
  }

  /** Manda a una unidad a un sitio. */
  send(id: number, { x, y, faceX, faceY, pace, route, group, lane, span, near, crowd, loose, tries }: March): void {
    const { Moving, Position, Post } = this.units.data
    this.dropRoute(id)
    this.units.startMoving(id)
    Post.x[id] = x
    Post.y[id] = y
    Post.faceX[id] = faceX
    Post.faceY[id] = faceY
    Post.group[id] = group
    Post.calm[id] = Post.pressed[id] = 0
    Post.tries[id] = tries
    Post.loose[id] = loose
    Post.firm[id] = 0
    Moving.chase[id] = 0
    Moving.lane[id] = lane
    Moving.span[id] = span
    Moving.near[id] = near
    Moving.crowd[id] = crowd
    Moving.aimX[id] = Position.x[id]!
    Moving.aimY[id] = Position.y[id]!
    Moving.mark[id] = -1
    Moving.direct[id] = 0
    Moving.pace[id] = pace
    Moving.corner[id] = 0
    Moving.left[id] = 0
    Moving.stuck[id] = 0
    Moving.route[id] = route
    if (route) this.routes.follow(route)
  }

  /**
   * Va detrás de algo que quizá se mueva. Se puede llamar en cada paso: cambia de destino
   * sin volver a empezar, y solo pide otra ruta si la que lleva ya no sirve.
   */
  follow(id: number, x: number, y: number, pace: number): void {
    const { Moving, Position, Post } = this.units.data
    if (this.units.isMoving(id) && Moving.chase[id]) {
      Post.x[id] = x
      Post.y[id] = y
      if (!Moving.direct[id]) return
      Moving.aimX[id] = x
      Moving.aimY[id] = y
      return
    }
    const dx = x - Position.x[id]!
    const dy = y - Position.y[id]!
    const far = Math.sqrt(dx * dx + dy * dy)
    const face = far > 0.01 ? { faceX: dx / far, faceY: dy / far } : { faceX: 0, faceY: 1 }
    this.send(id, { x, y, ...face, pace, route: 0, group: 0, lane: 0.5, span: 0, near: 1.5, crowd: 1, loose: 0, tries: 0 })
    Moving.chase[id] = 1
  }

  /** Se planta donde está para pelear, mirando hacia un lado. Mientras tanto no cede el sitio. */
  hold(id: number, faceX: number, faceY: number): void {
    const { Position, Post } = this.units.data
    if (this.units.isMoving(id)) this.arrive(id)
    Post.x[id] = Post.restX[id] = Position.x[id]!
    Post.y[id] = Post.restY[id] = Position.y[id]!
    Post.faceX[id] = faceX
    Post.faceY[id] = faceY
    Post.group[id] = Post.tries[id] = Post.calm[id] = Post.pressed[id] = 0
    Post.loose[id] = Post.firm[id] = 1
  }

  /** Deja de estar plantada. */
  relax(id: number): void {
    this.units.data.Post.firm[id] = 0
  }

  /** Si va de camino, se queda donde está, mirando hacia donde iba. */
  halt(id: number): void {
    this.relax(id)
    if (!this.units.isMoving(id)) return
    const { Heading, Post } = this.units.data
    this.stayHere(id)
    Post.faceX[id] = Heading.x[id]!
    Post.faceY[id] = Heading.y[id]!
    Post.group[id] = 0
  }

  /** Renuncia al sitio que le tocaba y se queda más o menos donde está. */
  private stayHere(id: number): void {
    const { Position, Post } = this.units.data
    this.arrive(id)
    Post.x[id] = Post.restX[id] = Position.x[id]!
    Post.y[id] = Post.restY[id] = Position.y[id]!
    Post.loose[id] = 1
  }

  /** Suelta la ruta que siguiera. Hay que llamarlo también al retirar una unidad. */
  dropRoute(id: number): void {
    const { Moving } = this.units.data
    if (this.units.isMoving(id) && Moving.route[id]) {
      this.routes.leave(Moving.route[id]!)
      Moving.route[id] = 0
    }
  }

  step(tick: number): void {
    const ids = this.units.all
    const { Position, Moving } = this.units.data
    for (const id of ids) {
      this.moving[id] = this.units.isMoving(id) ? 1 : 0
      const narrow = this.grid.width[this.cellAt(Position.x[id]!, Position.y[id]!)]! < NARROW
      this.cramped[id] = narrow || (this.moving[id] && Moving.stuck[id]! >= SQUEEZE) ? 1 : 0
    }
    this.findNeighbours(ids)
    if (tick % 2 === 0) this.tradePlaces()
    for (const id of ids) if (this.moving[id] && ((tick + id) % LOOK_EVERY === 0 || this.atAim(id))) this.look(id, tick)
    this.foresee()
    for (const id of ids) this.advance(id)
    for (let pass = 0; pass < PASSES; pass++) {
      this.separate()
      for (const id of ids) this.keepOffWalls(id)
    }
    for (const id of ids) this.settle(id, tick)
  }

  /** Apunta qué unidades están lo bastante cerca como para estorbarse. */
  private findNeighbours(ids: readonly number[]): void {
    const { x, y } = this.units.data.Position
    const { radius } = this.units.data.Unit
    const { cellStart, cellOf, sorted, perSide } = this
    cellStart.fill(0)
    for (const id of ids) {
      const cell = Math.min(perSide - 1, Math.floor(y[id]! / CELL)) * perSide + Math.min(perSide - 1, Math.floor(x[id]! / CELL))
      cellOf[id] = cell
      cellStart[cell + 1]!++
    }
    for (let c = 1; c < cellStart.length; c++) cellStart[c]! += cellStart[c - 1]!
    // Se rellena de atrás adelante para que en cada celda queden de menor a mayor.
    const end = cellStart
    for (let k = ids.length - 1; k >= 0; k--) sorted[--end[cellOf[ids[k]!]! + 1]!] = ids[k]!
    // Tras rellenar, `cellStart[c + 1]` es donde empieza la celda `c`.

    this.pairCount = 0
    this.beside.fill(0)
    for (const a of ids) {
      const cell = cellOf[a]!
      const cx = cell % perSide
      const cy = (cell - cx) / perSide
      for (let ny = Math.max(0, cy - 1); ny <= Math.min(perSide - 1, cy + 1); ny++) {
        for (let nx = Math.max(0, cx - 1); nx <= Math.min(perSide - 1, cx + 1); nx++) {
          const c = ny * perSide + nx
          const to = c + 2 < cellStart.length ? cellStart[c + 2]! : ids.length
          for (let k = cellStart[c + 1]!; k < to; k++) {
            const b = sorted[k]!
            if (b <= a) continue
            const dx = x[b]! - x[a]!
            const dy = y[b]! - y[a]!
            // Lejos solo interesan si alguna anda: puede haber que esquivarla.
            const reach = radius[a]! + radius[b]! + (this.moving[a] || this.moving[b] ? 0.85 : 0.3)
            if (dx * dx + dy * dy < reach * reach) this.addPair(a, b)
          }
        }
      }
    }
  }

  private addPair(a: number, b: number): void {
    if (this.pairCount * 2 === this.pairs.length) {
      const more = new Int32Array(this.pairs.length * 2)
      more.set(this.pairs)
      this.pairs = more
    }
    this.pairs[this.pairCount * 2] = a
    this.pairs[this.pairCount * 2 + 1] = b
    this.beside[a] = this.beside[b] = 1
    this.pairCount++
  }

  /**
   * Dos compañeros iguales se cambian el sitio si así andan menos entre los dos. Quien
   * llega por detrás ocupa el hueco más cercano y el de delante se corre al siguiente:
   * las filas se llenan solas, aunque hayan llegado desordenadas. Cada uno tiene que ver
   * su sitio nuevo: con un muro en medio, lo que parece cerca puede ser un rodeo sin fin.
   */
  private tradePlaces(): void {
    const { Position, Post, Unit, Moving } = this.units.data
    const { pairs, moving } = this
    for (let k = 0; k < this.pairCount; k++) {
      const a = pairs[k * 2]!
      const b = pairs[k * 2 + 1]!
      if (Post.group[a] !== Post.group[b] || Post.group[a] === 0 || Unit.type[a] !== Unit.type[b] || (!moving[a] && !moving[b])) continue
      const square = (unit: number, place: number) => {
        const dx = Position.x[unit]! - Post.x[place]!
        const dy = Position.y[unit]! - Post.y[place]!
        return dx * dx + dy * dy
      }
      if (square(a, a) + square(b, b) < square(a, b) + square(b, a) + 0.25) continue
      if (!this.seesPost(a, b) || !this.seesPost(b, a)) continue
      for (const part of [Post.x, Post.y, Post.loose, Post.restX, Post.restY, Post.tries]) {
        const given = part[a]!
        part[a] = part[b]!
        part[b] = given
      }
      for (const [unit, mate] of [[a, b], [b, a]] as const) {
        if (moving[unit]) {
          Moving.direct[unit] = 0
          Moving.mark[unit] = -1
          // La ruta propia llevaba al sitio anterior; la del grupo sigue valiendo.
          if (this.routes.isOwn(Moving.route[unit]!)) this.dropRoute(unit)
        } else {
          const { pace, lane, span, near, crowd } = Moving
          this.send(unit, {
            ...this.postOf(unit),
            pace: pace[mate]!,
            lane: lane[mate]!,
            span: span[mate]!,
            near: near[mate]!,
            crowd: crowd[mate]!,
          })
          moving[unit] = 1
        }
      }
    }
  }

  /** ¿Puede ir una unidad en línea recta al sitio de otra? */
  private seesPost(id: number, mate: number): boolean {
    const { Position, Post, Unit } = this.units.data
    return clearLine(this.grid, Position.x[id]!, Position.y[id]!, Post.x[mate]!, Post.y[mate]!, Unit.radius[id]! * SLIM)
  }

  /** Lo que hace falta para mandarla, sin ruta, a su propio sitio. */
  private postOf(id: number) {
    const { x, y, faceX, faceY, group, loose, tries } = this.units.data.Post
    return { x: x[id]!, y: y[id]!, faceX: faceX[id]!, faceY: faceY[id]!, group: group[id]!, loose: loose[id]!, tries: tries[id]!, route: 0 }
  }

  private atAim(id: number): boolean {
    const { Moving, Position } = this.units.data
    if (Moving.direct[id]) return false
    const dx = Moving.aimX[id]! - Position.x[id]!
    const dy = Moving.aimY[id]! - Position.y[id]!
    return dx * dx + dy * dy < 0.36
  }

  private cellAt(x: number, y: number): number {
    const { size } = this.grid
    return clamp(Math.floor(y), 0, size - 1) * size + clamp(Math.floor(x), 0, size - 1)
  }

  /** Decide hacia dónde andar ahora: al destino si se ve; si no, a lo más lejano visible de la ruta. */
  private look(id: number, tick: number): void {
    const { Moving, Position, Post, Unit } = this.units.data
    const { grid } = this
    const x = Position.x[id]!
    const y = Position.y[id]!
    const reach = Unit.radius[id]! * SLIM
    if (grid.blocked[this.cellAt(x, y)]) return this.leaveSite(id)
    if (this.seesPost(id, id)) {
      Moving.direct[id] = 1
      Moving.aimX[id] = Post.x[id]!
      Moving.aimY[id] = Post.y[id]!
      return
    }
    Moving.direct[id] = 0
    if (!Moving.route[id]) return this.askPath(id, tick)
    const answer = this.routes.answer(Moving.route[id]!)
    if (!answer) return

    if (answer.kind === 'field') {
      const here = this.cellAt(x, y)
      const gx = (answer.goal % grid.size) + 0.5 - x
      const gy = Math.floor(answer.goal / grid.size) + 0.5 - y
      // Ya en la zona del grupo pero sin ver su sitio, o fuera de lo recorrido: sigue por su cuenta.
      if (answer.dist[here] === UNREACHED || gx * gx + gy * gy < Moving.near[id]! * Moving.near[id]!) return this.askPath(id, tick)
      Moving.left[id] = answer.dist[here]! / NORMAL
      let cell = here
      let best = here
      const ahead = Moving.span[id]! >= LARGE ? LOOK_AHEAD.large : LOOK_AHEAD.small
      for (let k = 0; k < ahead && answer.next[cell] !== NO_STEP; k++) {
        const s = answer.next[cell]!
        cell += STEP_X[s]! + STEP_Y[s]! * grid.size
        if (k === 0 || clearLine(grid, x, y, (cell % grid.size) + 0.5, Math.floor(cell / grid.size) + 0.5, reach)) best = cell
        else if (k > 1) break
      }
      this.aimAt(id, best)
      // Sola y sin avanzar es que el carril la lleva y la trae entre dos caminos igual de buenos: sin él, sigue uno.
      if (this.beside[id] || Moving.stuck[id]! < SQUEEZE) this.keepLane(id, reach)
      return
    }

    // Con lo que averigua quien explora no anda nadie: de llevarlo de un punto a otro se encarga él.
    if (answer.kind === 'survey') return
    const { corners, complete } = answer
    if (Moving.chase[id] && this.drifted(id)) return this.askPath(id, tick)
    let k = Moving.corner[id]!
    while (k + 1 < corners.length && this.sees(x, y, corners[k + 1]!, reach)) k++
    Moving.corner[id] = k
    this.aimAt(id, corners[k]!)
    let left = 0
    for (let c = corners.length - 1; c > k; c--) {
      const dx = (corners[c]! % grid.size) - (corners[c - 1]! % grid.size)
      const dy = Math.floor(corners[c]! / grid.size) - Math.floor(corners[c - 1]! / grid.size)
      left += Math.sqrt(dx * dx + dy * dy)
    }
    const dx = Moving.aimX[id]! - x
    const dy = Moving.aimY[id]! - y
    Moving.left[id] = left + Math.sqrt(dx * dx + dy * dy)
    if (!complete && k === corners.length - 1) {
      // Más cerca no se puede: el final de la ruta pasa a ser su sitio.
      Post.x[id] = Moving.aimX[id]!
      Post.y[id] = Moving.aimY[id]!
    }
  }

  /** ¿Se ha ido lo que persigue lejos del final de su ruta? De lejos importa menos que de cerca. */
  private drifted(id: number): boolean {
    const { Moving, Post } = this.units.data
    const goal = this.routes.goalOf(Moving.route[id]!)
    const { size } = this.grid
    const dx = (goal % size) + 0.5 - Post.x[id]!
    const dy = Math.floor(goal / size) + 0.5 - Post.y[id]!
    const far = Math.sqrt(dx * dx + dy * dy)
    return far > 1.5 && far > Moving.left[id]! * 0.3
  }

  /** Se ha empezado una obra con ella dentro: sale por el camino más corto. */
  private leaveSite(id: number): void {
    const { size, blocked } = this.grid
    const { Moving, Position } = this.units.data
    const start = this.cellAt(Position.x[id]!, Position.y[id]!)
    const came = new Map([[start, start]])
    for (const cell of came.keys()) {
      if (!blocked[cell]) {
        // Se vuelve sobre los pasos hasta la primera casilla del camino.
        let step = cell
        while (came.get(step) !== start) step = came.get(step)!
        this.aimAt(id, step)
        break
      }
      const x = cell % size
      for (const [next, exists] of [[cell - 1, x > 0], [cell + 1, x < size - 1], [cell - size, cell >= size], [cell + size, cell < size * (size - 1)]] as const) {
        if (exists && (!blocked[next] || blocked[next] === BUILT) && !came.has(next)) came.set(next, cell)
      }
    }
    Moving.direct[id] = 0
    Moving.mark[id] = -1
  }

  /**
   * Se ha cerrado una parte del suelo. Quien siguiera un camino propio que ahora está
   * cortado pide otro; los mapas de flechas se renuevan solos.
   */
  rethink(tick: number): void {
    const { Moving, Position, Unit } = this.units.data
    for (const id of this.units.all) {
      if (!this.units.isMoving(id)) continue
      Moving.direct[id] = 0
      const route = Moving.route[id]!
      if (!route || !this.routes.isOwn(route)) continue
      const answer = this.routes.answer(route)
      const reach = Unit.radius[id]! * SLIM
      let good = answer?.kind === 'path' && this.sees(Position.x[id]!, Position.y[id]!, answer.corners[Moving.corner[id]!]!, reach)
      if (good && answer?.kind === 'path') {
        for (let k = Moving.corner[id]!; k + 1 < answer.corners.length && good; k++) {
          const at = answer.corners[k]!
          good = this.sees((at % this.grid.size) + 0.5, Math.floor(at / this.grid.size) + 0.5, answer.corners[k + 1]!, reach)
        }
      }
      if (!good) this.askPath(id, tick)
    }
  }

  private sees(x: number, y: number, cell: number, reach: number): boolean {
    return clearLine(this.grid, x, y, (cell % this.grid.size) + 0.5, Math.floor(cell / this.grid.size) + 0.5, reach)
  }

  private aimAt(id: number, cell: number): void {
    const { Moving } = this.units.data
    Moving.aimX[id] = (cell % this.grid.size) + 0.5
    Moving.aimY[id] = Math.floor(cell / this.grid.size) + 0.5
  }

  /**
   * Desplaza el punto al que se dirige hacia su carril, para que el grupo aproveche todo
   * el ancho del paso en vez de ir en fila pegado a la esquina.
   */
  private keepLane(id: number, reach: number): void {
    const { Moving, Position } = this.units.data
    const span = Moving.span[id]!
    const x = Position.x[id]!
    const y = Position.y[id]!
    const aimX = Moving.aimX[id]!
    const aimY = Moving.aimY[id]!
    let dx = aimX - x
    let dy = aimY - y
    const far = Math.sqrt(dx * dx + dy * dy)
    if (span < 1 || far < 1) return
    dx /= far
    dy /= far
    // La derecha es (-dy, dx).
    const left = this.freeSide(aimX, aimY, dy, -dx, span)
    const right = this.freeSide(aimX, aimY, -dy, dx, span)
    const width = Math.min(span, left + right)
    let offset = clamp(-width / 2, -left, right - width) + Moving.lane[id]! * width
    for (let tries = 0; tries < 3; tries++, offset /= 2) {
      const tx = aimX - dy * offset
      const ty = aimY + dx * offset
      if (!clearLine(this.grid, x, y, tx, ty, reach)) continue
      Moving.aimX[id] = tx
      Moving.aimY[id] = ty
      return
    }
  }

  /** Espacio libre desde un punto hacia un lado, hasta `most`. */
  private freeSide(x: number, y: number, dx: number, dy: number, most: number): number {
    const { size, blocked } = this.grid
    for (let d = 0.5; d < most + 0.5; d += 0.5) {
      const tx = Math.floor(x + dx * d)
      const ty = Math.floor(y + dy * d)
      if (tx < 0 || ty < 0 || tx >= size || ty >= size || blocked[ty * size + tx]) return Math.max(0, d - 1)
    }
    return most
  }

  /** Pide una ruta para ella sola, hasta su sitio. */
  private askPath(id: number, tick: number): void {
    const { Moving, Position, Post, Unit } = this.units.data
    this.dropRoute(id)
    const route = this.routes.ask({ kind: 'path', from: this.cellAt(Position.x[id]!, Position.y[id]!), to: this.cellAt(Post.x[id]!, Post.y[id]!), radius: Unit.radius[id]! }, tick)
    this.routes.follow(route)
    Moving.route[id] = route
    Moving.corner[id] = 0
    Moving.mark[id] = -1
  }

  /** Si dos van a chocar, cada una se desvía un poco hacia el lado libre; de frente, las dos a su derecha. */
  private foresee(): void {
    const { Position, Heading, Speed, Unit } = this.units.data
    const { steer, pairs, moving } = this
    steer.fill(0)
    for (let k = 0; k < this.pairCount; k++) {
      const a = pairs[k * 2]!
      const b = pairs[k * 2 + 1]!
      if ((!moving[a] && !moving[b]) || this.slips(a, b)) continue
      const dx = Position.x[b]! - Position.x[a]!
      const dy = Position.y[b]! - Position.y[a]!
      const vx = Heading.x[a]! * Speed.now[a]! - Heading.x[b]! * Speed.now[b]!
      const vy = Heading.y[a]! * Speed.now[a]! - Heading.y[b]! * Speed.now[b]!
      const v2 = vx * vx + vy * vy
      if (v2 < 0.09) continue
      const time = (dx * vx + dy * vy) / v2
      if (time <= 0 || time >= FORESIGHT) continue
      const cx = dx - vx * time
      const cy = dy - vy * time
      const room = Unit.radius[a]! + Unit.radius[b]! + 0.1
      const miss = Math.sqrt(cx * cx + cy * cy)
      if (miss >= room) continue
      const push = (1 - time / FORESIGHT) * (1.2 - miss / room)
      if (moving[a]) steer[a]! += Heading.x[a]! * dy - Heading.y[a]! * dx > 0.05 ? -push : push
      if (moving[b]) steer[b]! += Heading.y[b]! * dx - Heading.x[b]! * dy > 0.05 ? -push : push
    }
  }

  /** Gira, coge o pierde velocidad y calcula adónde llegaría si no hubiera nadie. */
  private advance(id: number): void {
    const { Moving, Position, Heading, Speed, Post } = this.units.data
    const x = Position.x[id]!
    const y = Position.y[id]!
    this.pushed[id] = this.walled[id] = 0
    if (!this.moving[id]) {
      this.turn(id, Post.faceX[id]!, Post.faceY[id]!)
      Speed.now[id] = 0
      // Si la han empujado un poco, vuelve despacio a su sitio. Desde más lejos no: iría rozando
      // a las demás sin llegar nunca; ya volverá andando.
      const dx = Post.x[id]! - x
      const dy = Post.y[id]! - y
      const far = Math.sqrt(dx * dx + dy * dy)
      const back = far > CLOSE && far < STRAY && Post.calm[id]! > waitOf(Post.tries[id]!) ? Math.min(far, 0.5 * DT) / far : 0
      this.nextX[id] = x + dx * back
      this.nextY[id] = y + dy * back
      return
    }

    let dx = Moving.aimX[id]! - x
    let dy = Moving.aimY[id]! - y
    const far = Math.sqrt(dx * dx + dy * dy)
    if (Moving.direct[id]) Moving.left[id] = far
    let wanted = 0
    if (far > 1e-4) {
      dx /= far
      dy /= far
      const side = clamp(this.steer[id]!, -1, 1) * 0.9
      if (side !== 0 && far > 0.4) {
        // La derecha de (dx, dy) es (-dy, dx).
        const sx = dx - dy * side
        const sy = dy + dx * side
        const length = Math.sqrt(sx * sx + sy * sy)
        dx = sx / length
        dy = sy / length
      }
      this.turn(id, dx, dy)
      const facing = Heading.x[id]! * dx + Heading.y[id]! * dy
      wanted = Moving.pace[id]! * clamp(facing * 1.25, 0.12, 1)
      if (this.ford[this.cellAt(x, y)]) wanted *= FORD_PACE
      // Quien persigue no frena: ya se parará cuando lo tenga a tiro.
      if (Moving.direct[id]) wanted = Math.min(wanted, Moving.chase[id] ? wanted : 0.35 + far * 3, far / DT)
    }
    const speed = clamp(wanted, Speed.now[id]! - SLOW_DOWN, Speed.now[id]! + SPEED_UP)
    Speed.now[id] = speed
    this.nextX[id] = x + Heading.x[id]! * speed * DT
    this.nextY[id] = y + Heading.y[id]! * speed * DT
  }

  /** Gira hacia una dirección sin pasar de lo que da de sí en un paso. */
  private turn(id: number, dx: number, dy: number): void {
    const { Heading, Unit } = this.units.data
    const { cos, sin } = TURN[Unit.type[id]!]!
    const hx = Heading.x[id]!
    const hy = Heading.y[id]!
    let x = dx
    let y = dy
    if (hx * dx + hy * dy < cos) {
      const s = hx * dy - hy * dx < 0 ? -sin : sin
      x = hx * cos - hy * s
      y = hx * s + hy * cos
    }
    const length = Math.sqrt(x * x + y * y)
    Heading.x[id] = x / length
    Heading.y[id] = y / length
  }

  /**
   * ¿Se dejan pasar una a otra? Solo entre compañeras y si no hay otra forma: quien anda
   * cruza entre las quietas y entre las que le vienen de frente. Los aldeanos con trabajo
   * se atraviesan siempre: si no, se taponarían yendo y viniendo de la misma mina.
   */
  private slips(a: number, b: number): boolean {
    const { Unit, Heading, Job } = this.units.data
    const { moving, cramped } = this
    const work = Job.task[a] !== 0 && Job.task[b] !== 0
    if ((!cramped[a] && !cramped[b] && !work) || Unit.player[a] !== Unit.player[b]) return false
    if (work) return true
    if (moving[a] !== moving[b]) return true
    return moving[a] === 1 && Heading.x[a]! * Heading.x[b]! + Heading.y[a]! * Heading.y[b]! < -0.5
  }

  /** Separa a las que se pisan. Las quietas ceden el paso, y más las que no están en su sitio; si andan las dos, cede más quien va detrás. */
  private separate(): void {
    const { Unit, Heading, Moving, Post } = this.units.data
    const { nextX, nextY, pairs, moving, pushed, walled } = this
    for (let k = 0; k < this.pairCount; k++) {
      const a = pairs[k * 2]!
      const b = pairs[k * 2 + 1]!
      const room = Unit.radius[a]! + Unit.radius[b]!
      let dx = nextX[b]! - nextX[a]!
      let dy = nextY[b]! - nextY[a]!
      const d2 = dx * dx + dy * dy
      if (d2 >= room * room || this.slips(a, b)) continue
      let d = Math.sqrt(d2)
      if (d < 1e-5) {
        // Justo encima: se separan en una dirección cualquiera, pero siempre la misma.
        dx = (a & 1) === 0 ? 1 : 0
        dy = 1 - dx
        d = 1
      }
      let share = 0.5
      // Quien pelea aguanta el sitio. Un rival quieto tampoco se aparta como lo haría un compañero.
      if (Post.firm[a] !== Post.firm[b]) share = Post.firm[a] ? 0.08 : 0.92
      else if (moving[a] !== moving[b]) share = Unit.player[a] !== Unit.player[b] ? 0.5 : moving[a] ? 0.2 : 0.8
      else if (moving[a]) {
        const behind = Moving.left[a]! - Moving.left[b]!
        // En la boca de un paso, varias a la vez se encajan formando un arco. Lo deshace un orden estricto: la primera no cede nada.
        if (Moving.stuck[a]! >= SQUEEZE && Moving.stuck[b]! >= SQUEEZE) share = behind > 0 ? 1 : 0
        else share = clamp(0.5 + behind * 0.25, 0.25, 0.75)
      }
      else if (Post.loose[a] !== Post.loose[b]) share = Post.loose[a] ? 0.9 : 0.1
      const push = room - (d2 < 1e-10 ? 0 : d)
      nextX[a]! -= (dx / d) * push * share
      nextY[a]! -= (dy / d) * push * share
      nextX[b]! += (dx / d) * push * (1 - share)
      nextY[b]! += (dy / d) * push * (1 - share)
      if (walled[a] && walled[b]) {
        // Encajadas entre dos muros, codo con codo: se deslizan una al lado de la otra, hacia donde quiera ir cada una.
        const wish = (moving[a] ? Heading.y[a]! * dx - Heading.x[a]! * dy : 0) - (moving[b] ? Heading.y[b]! * dx - Heading.x[b]! * dy : 0)
        const slide = wish < 0 ? -push : push
        nextX[a]! -= (dy / d) * slide * share
        nextY[a]! += (dx / d) * slide * share
        nextX[b]! += (dy / d) * slide * (1 - share)
        nextY[b]! -= (dx / d) * slide * (1 - share)
      }
      if (push > 0.004) pushed[a] = pushed[b] = 1
    }
  }

  /** Un empujón fuerte se reparte en varios pasos: nadie sale disparado ni salta por encima de un muro. */
  private limitPush(id: number): void {
    const { Position, Speed } = this.units.data
    const dx = this.nextX[id]! - Position.x[id]!
    const dy = this.nextY[id]! - Position.y[id]!
    const far = Math.sqrt(dx * dx + dy * dy)
    const most = Math.max(0.12, Speed.now[id]! * DT * 1.35)
    if (far <= most) return
    this.nextX[id] = Position.x[id]! + (dx * most) / far
    this.nextY[id] = Position.y[id]! + (dy * most) / far
  }

  /** ¿Puede pasar su centro de un punto a otro cercano? No, si acaba en un muro o si se cuela entre dos que se tocan por la esquina. */
  private canStep(x0: number, y0: number, x1: number, y1: number): boolean {
    const { size, blocked } = this.grid
    const fromX = Math.floor(x0)
    const fromY = Math.floor(y0)
    const toX = Math.floor(x1)
    const toY = Math.floor(y1)
    // Quien se quedó dentro de una obra sí puede cruzarla, pero solo para salir.
    if (blocked[fromY * size + fromX]) return blocked[toY * size + toX] !== OBSTACLE
    if (blocked[toY * size + toX]) return false
    return fromX === toX || fromY === toY || !blocked[fromY * size + toX] || !blocked[toY * size + fromX]
  }

  /** Saca a la unidad de los obstáculos que toque y la mantiene dentro del mapa. */
  private keepOffWalls(id: number): void {
    const { size, blocked } = this.grid
    const { Position, Unit } = this.units.data
    const radius = Unit.radius[id]!
    this.limitPush(id)
    let x = clamp(this.nextX[id]!, radius, size - radius)
    let y = clamp(this.nextY[id]!, radius, size - radius)
    if (!this.canStep(Position.x[id]!, Position.y[id]!, x, y)) {
      // Se parte de donde estaba, que seguro que es pisable: así aún puede separarse del muro.
      x = Position.x[id]!
      y = Position.y[id]!
    }
    const cx = Math.floor(x)
    const cy = Math.floor(y)
    if (blocked[cy * size + cx]) {
      this.nextX[id] = x
      this.nextY[id] = y
      return
    }
    // Primero los lados y luego las esquinas: así se resbala por una pared sin tropezar.
    for (let k = 0; k < 8; k++) {
      const tx = cx + STEP_X[k]!
      const ty = cy + STEP_Y[k]!
      if (tx < 0 || ty < 0 || tx >= size || ty >= size || !blocked[ty * size + tx]) continue
      const dx = x - clamp(x, tx, tx + 1)
      const dy = y - clamp(y, ty, ty + 1)
      const d2 = dx * dx + dy * dy
      if (d2 >= radius * radius || d2 === 0) continue
      const d = Math.sqrt(d2)
      x = clamp(x + (dx / d) * (radius - d), radius, size - radius)
      y = clamp(y + (dy / d) * (radius - d), radius, size - radius)
      this.walled[id] = 1
    }
    this.nextX[id] = x
    this.nextY[id] = y
  }

  /** Da por bueno el movimiento y mira si ha llegado o se ha atascado. */
  private settle(id: number, tick: number): void {
    const { Moving, Position, Speed } = this.units.data
    const x = Position.x[id]!
    const y = Position.y[id]!
    this.limitPush(id)
    // Se comprueba ya redondeado, tal como se va a guardar.
    const toX = Math.fround(this.nextX[id]!)
    const toY = Math.fround(this.nextY[id]!)
    if (this.canStep(x, y, toX, toY)) {
      Position.x[id] = toX
      Position.y[id] = toY
    }
    const dx = Position.x[id]! - x
    const dy = Position.y[id]! - y

    if (!this.moving[id]) return this.keepPost(id)

    // Contra una pared o una multitud no se conserva la velocidad.
    Speed.now[id] = Math.min(Speed.now[id]!, Math.sqrt(dx * dx + dy * dy) / DT + SPEED_UP)
    if (Moving.direct[id] && Moving.left[id]! < ARRIVED) return this.arrive(id)
    if ((tick + id) % CHECK_EVERY === 0) this.checkProgress(id, tick)
  }

  /** Una quieta aguanta en su sitio. Si la han apartado bastante, vuelve andando en cuanto la dejan en paz. */
  private keepPost(id: number): void {
    const { Position, Post } = this.units.data
    if (Post.firm[id]) {
      Post.x[id] = Position.x[id]!
      Post.y[id] = Position.y[id]!
      return
    }
    const dx = Post.x[id]! - Position.x[id]!
    const dy = Post.y[id]! - Position.y[id]!
    const far = Math.sqrt(dx * dx + dy * dy)
    const wait = waitOf(Post.tries[id]!)
    if (this.pushed[id]) {
      if (Post.calm[id]! > wait && far > CLOSE * 0.9) Post.tries[id]!++
      Post.calm[id] = 0
      if (Post.pressed[id]! < PRESSED) Post.pressed[id]!++
    } else {
      Post.pressed[id] = 0
      if (Post.calm[id]! < RESTED) Post.calm[id]!++
      else Post.tries[id] = 0
    }

    // Tanto intentarlo significa que ahí ya no cabe: su sitio pasa a ser donde la dejen.
    if (Post.tries[id]! >= TRIES && !Post.loose[id]) {
      Post.loose[id] = 1
      Post.restX[id] = Position.x[id]!
      Post.restY[id] = Position.y[id]!
    }
    if (Post.loose[id]) {
      Post.x[id] = Position.x[id]!
      Post.y[id] = Position.y[id]!
      if (Post.pressed[id]! === PRESSED) return this.findRoom(id)
      if (Post.calm[id]! !== waitOf(TRIES)) return
      const sx = Post.restX[id]! - Position.x[id]!
      const sy = Post.restY[id]! - Position.y[id]!
      const swept = Math.sqrt(sx * sx + sy * sy)
      if (swept > SWEPT) this.goBack(id, { x: Post.restX[id]!, y: Post.restY[id]! }, swept)
    } else if ((Post.calm[id]! === wait || Post.pressed[id]! === PRESSED) && far >= STRAY) {
      Post.tries[id]!++
      this.goBack(id, {}, far)
    }
  }

  /** Donde está no caben todas: va al hueco libre más cercano. */
  private findRoom(id: number): void {
    const { Position, Post, Unit } = this.units.data
    const { size, blocked } = this.grid
    const cells = [this.cellAt(Position.x[id]!, Position.y[id]!)]
    const seen = new Set(cells)
    Post.pressed[id] = 0
    for (let k = 0; k < cells.length && k < SEARCH; k++) {
      const cx = cells[k]! % size
      const cy = Math.floor(cells[k]! / size)
      if (fits(this.grid, cx + 0.5, cy + 0.5, Unit.radius[id]!) && this.isEmpty(id, cx + 0.5, cy + 0.5)) {
        Post.restX[id] = cx + 0.5
        Post.restY[id] = cy + 0.5
        return this.goBack(id, { x: cx + 0.5, y: cy + 0.5 }, Math.sqrt(k))
      }
      for (let s = 0; s < 4; s++) {
        const nx = cx + STEP_X[s]!
        const ny = cy + STEP_Y[s]!
        const next = ny * size + nx
        if (nx < 0 || ny < 0 || nx >= size || ny >= size || blocked[next] || seen.has(next)) continue
        seen.add(next)
        cells.push(next)
      }
    }
  }

  /** ¿Cabe aquí sin pisar a ninguna otra? */
  private isEmpty(id: number, x: number, y: number): boolean {
    const { Position, Unit } = this.units.data
    const { perSide, cellStart, sorted } = this
    const cx = Math.floor(x / CELL)
    const cy = Math.floor(y / CELL)
    for (let ny = Math.max(0, cy - 1); ny <= Math.min(perSide - 1, cy + 1); ny++) {
      const from = ny * perSide + Math.max(0, cx - 1)
      const to = ny * perSide + Math.min(perSide - 1, cx + 1) + 2
      const end = to < cellStart.length ? cellStart[to]! : this.units.all.length
      for (let k = cellStart[from + 1]!; k < end; k++) {
        const other = sorted[k]!
        const dx = Position.x[other]! - x
        const dy = Position.y[other]! - y
        const room = Unit.radius[id]! + Unit.radius[other]!
        if (other !== id && dx * dx + dy * dy < room * room) return false
      }
    }
    return true
  }

  /** Vuelve andando, sin prisa y por su cuenta. */
  private goBack(id: number, to: { x?: number; y?: number }, far: number): void {
    this.send(id, { ...this.postOf(id), ...to, pace: 1.5, lane: 0.5, span: 0, near: 2 * far + 2, crowd: 1 })
  }

  /** Llega: se queda en su sitio y se gira hacia donde le toca. */
  private arrive(id: number): void {
    this.dropRoute(id)
    this.units.stopMoving(id)
    this.units.data.Post.calm[id] = 0
  }

  /** Una vez por segundo: si no avanza, busca otro camino, se conforma con donde está o, tras mucho esperar, lo deja. */
  private checkProgress(id: number, tick: number): void {
    const { Moving } = this.units.data
    const left = Moving.left[id]!
    const before = Moving.mark[id]!
    Moving.mark[id] = left
    if (before < 0) return
    if (before - left > PROGRESS * Moving.pace[id]!) {
      if (Moving.stuck[id]! > 0) Moving.stuck[id]!--
      return
    }
    const stuck = ++Moving.stuck[id]!
    // Con alguien en su sitio, o sin manera de llegar hasta él: se queda aquí, que ya es cerca.
    const enough = Moving.direct[id] && left < 1.5 ? 2 : patienceOf(Moving.crowd[id]!, left <= Moving.near[id]! ? PATIENCE : QUEUE)
    if (stuck >= enough) this.stayHere(id)
    else if (stuck % 3 === 0 && Moving.route[id] && this.routes.isOwn(Moving.route[id]!)) this.askPath(id, tick)
  }
}

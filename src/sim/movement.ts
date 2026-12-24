import { UNREACHED } from './grid.ts'
import { clamp, cosTurn, sinTurn } from './maths.ts'
import { NO_STEP, STEP_X, STEP_Y } from './paths/finder.ts'
import type { Routes } from './paths/routes.ts'
import { clearLine, NORMAL, type WalkGrid } from './paths/walk-grid.ts'
import { MAX_UNITS, UNIT_STATS, type Units } from './units.ts'

/** Pasos de simulación por segundo. */
export const TICKS = 20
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
/** Distancia a la que se da por llegada. */
const ARRIVED = 0.12
/** Un paso por agua poco profunda va a este ritmo. */
const FORD_PACE = 0.65
/** Cada cuánto se comprueba si alguien se ha quedado atascado. */
const CHECK_EVERY = TICKS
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
}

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
  send(id: number, { x, y, faceX, faceY, pace, route, group, lane, span }: March): void {
    const { Moving, Position, Post } = this.units.data
    this.dropRoute(id)
    this.units.startMoving(id)
    Post.x[id] = x
    Post.y[id] = y
    Post.faceX[id] = faceX
    Post.faceY[id] = faceY
    Post.group[id] = group
    Post.calm[id] = 0
    Moving.lane[id] = lane
    Moving.span[id] = span
    Moving.aimX[id] = Moving.markX[id] = Position.x[id]!
    Moving.aimY[id] = Moving.markY[id] = Position.y[id]!
    Moving.direct[id] = 0
    Moving.pace[id] = pace
    Moving.corner[id] = 0
    Moving.left[id] = 0
    Moving.stuck[id] = 0
    Moving.route[id] = route
    if (route) this.routes.follow(route)
  }

  /** Se queda donde está. */
  halt(id: number): void {
    const { Position, Heading, Post } = this.units.data
    this.dropRoute(id)
    this.units.stopMoving(id)
    Post.x[id] = Position.x[id]!
    Post.y[id] = Position.y[id]!
    Post.faceX[id] = Heading.x[id]!
    Post.faceY[id] = Heading.y[id]!
    Post.group[id] = 0
    Post.calm[id] = 0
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
    for (const id of ids) this.moving[id] = this.units.isMoving(id) ? 1 : 0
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
    this.pairCount++
  }

  /**
   * Dos compañeros iguales se cambian el sitio si así andan menos entre los dos. Quien
   * llega por detrás ocupa el hueco más cercano y el de delante se corre al siguiente:
   * las filas se llenan solas, aunque hayan llegado desordenadas.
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
      const x = Post.x[a]!
      const y = Post.y[a]!
      Post.x[a] = Post.x[b]!
      Post.y[a] = Post.y[b]!
      Post.x[b] = x
      Post.y[b] = y
      for (const [unit, mate] of [[a, b], [b, a]] as const) {
        if (moving[unit]) {
          Moving.direct[unit] = Moving.stuck[unit] = 0
          // La ruta propia llevaba al sitio anterior; la del grupo sigue valiendo.
          if (this.routes.isOwn(Moving.route[unit]!)) this.dropRoute(unit)
        } else {
          const { pace, lane, span } = Moving
          this.send(unit, { x: Post.x[unit]!, y: Post.y[unit]!, faceX: Post.faceX[unit]!, faceY: Post.faceY[unit]!, pace: pace[mate]!, route: 0, group: Post.group[unit]!, lane: lane[mate]!, span: span[mate]! })
          moving[unit] = 1
        }
      }
    }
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
    const reach = Unit.radius[id]! * 0.92
    if (clearLine(grid, x, y, Post.x[id]!, Post.y[id]!, reach)) {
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
      // Cerca de la meta pero sin ver su sitio, o fuera de lo recorrido: sigue por su cuenta.
      if (answer.dist[here] === UNREACHED || answer.dist[here]! < 3 * NORMAL) return this.askPath(id, tick)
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
      this.keepLane(id, reach)
      return
    }

    const { corners, complete } = answer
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
  }

  /** Si dos van a chocar, cada una se desvía un poco hacia el lado libre; de frente, las dos a su derecha. */
  private foresee(): void {
    const { Position, Heading, Speed, Unit } = this.units.data
    const { steer, pairs, moving } = this
    steer.fill(0)
    for (let k = 0; k < this.pairCount; k++) {
      const a = pairs[k * 2]!
      const b = pairs[k * 2 + 1]!
      if (!moving[a] && !moving[b]) continue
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
    this.pushed[id] = 0
    if (!this.moving[id]) {
      this.turn(id, Post.faceX[id]!, Post.faceY[id]!)
      Speed.now[id] = 0
      // Si la han empujado un poco, vuelve despacio a su sitio.
      const dx = Post.x[id]! - x
      const dy = Post.y[id]! - y
      const far = Math.sqrt(dx * dx + dy * dy)
      const back = far > 0.02 && Post.calm[id]! > 6 ? Math.min(far, 0.5 * DT) / far : 0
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
      if (Moving.direct[id]) wanted = Math.min(wanted, 0.35 + far * 3, far / DT)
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

  /** Separa a las que se pisan. Las quietas ceden el paso; en un atasco, cede quien va más atrás. */
  private separate(): void {
    const { Unit, Moving } = this.units.data
    const { nextX, nextY, pairs, moving, pushed } = this
    for (let k = 0; k < this.pairCount; k++) {
      const a = pairs[k * 2]!
      const b = pairs[k * 2 + 1]!
      const room = Unit.radius[a]! + Unit.radius[b]!
      let dx = nextX[b]! - nextX[a]!
      let dy = nextY[b]! - nextY[a]!
      const d2 = dx * dx + dy * dy
      if (d2 >= room * room) continue
      let d = Math.sqrt(d2)
      if (d < 1e-5) {
        // Justo encima: se separan en una dirección cualquiera, pero siempre la misma.
        dx = (a & 1) === 0 ? 1 : 0
        dy = 1 - dx
        d = 1
      }
      let share = 0.5
      if (moving[a] !== moving[b]) share = moving[a] ? 0.2 : 0.8
      else if (moving[a]) share = clamp(0.5 + (Moving.left[a]! - Moving.left[b]!) * 0.25, 0.25, 0.75)
      const push = room - (d2 < 1e-10 ? 0 : d)
      nextX[a]! -= (dx / d) * push * share
      nextY[a]! -= (dy / d) * push * share
      nextX[b]! += (dx / d) * push * (1 - share)
      nextY[b]! += (dy / d) * push * (1 - share)
      if (push > 0.004) pushed[a] = pushed[b] = 1
    }
  }

  /** Saca a la unidad de los obstáculos que toque y la mantiene dentro del mapa. */
  private keepOffWalls(id: number): void {
    const { size, blocked } = this.grid
    const radius = this.units.data.Unit.radius[id]!
    let x = clamp(this.nextX[id]!, radius, size - radius)
    let y = clamp(this.nextY[id]!, radius, size - radius)
    const cx = Math.floor(x)
    const cy = Math.floor(y)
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
      x += (dx / d) * (radius - d)
      y += (dy / d) * (radius - d)
    }
    this.nextX[id] = x
    this.nextY[id] = y
  }

  /** Da por bueno el movimiento y mira si ha llegado o se ha atascado. */
  private settle(id: number, tick: number): void {
    const { Moving, Position, Speed, Post } = this.units.data
    const { size, blocked } = this.grid
    const x = Position.x[id]!
    const y = Position.y[id]!
    let dx = this.nextX[id]! - x
    let dy = this.nextY[id]! - y
    const moved = Math.sqrt(dx * dx + dy * dy)
    // Un empujón fuerte se reparte en varios pasos: nadie sale disparado.
    const most = Math.max(0.12, Speed.now[id]! * DT * 1.35)
    if (moved > most) {
      dx *= most / moved
      dy *= most / moved
    }
    if (blocked[Math.floor(y + dy) * size + Math.floor(x + dx)]) dx = dy = 0
    Position.x[id] = x + dx
    Position.y[id] = y + dy

    if (!this.moving[id]) {
      if (this.pushed[id]) Post.calm[id] = 0
      else if (Post.calm[id]! < 200) Post.calm[id]!++
      const ox = Post.x[id]! - Position.x[id]!
      const oy = Post.y[id]! - Position.y[id]!
      // La han apartado bastante: cuando se calma, vuelve andando.
      if (Post.calm[id]! === 12 && ox * ox + oy * oy > 0.2) this.send(id, { x: Post.x[id]!, y: Post.y[id]!, faceX: Post.faceX[id]!, faceY: Post.faceY[id]!, pace: 1.5, route: 0, group: Post.group[id]!, lane: 0.5, span: 0 })
      return
    }

    // Contra una pared o una multitud no se conserva la velocidad.
    Speed.now[id] = Math.min(Speed.now[id]!, Math.min(moved, most) / DT + SPEED_UP)
    if (Moving.direct[id] && Moving.left[id]! < ARRIVED) return this.arrive(id)
    if ((tick + id) % CHECK_EVERY === 0) this.checkProgress(id, tick)
  }

  /** Llega: se queda en su sitio y se gira hacia donde le toca. */
  private arrive(id: number): void {
    this.dropRoute(id)
    this.units.stopMoving(id)
    this.units.data.Post.calm[id] = 0
  }

  private checkProgress(id: number, tick: number): void {
    const { Moving, Position, Post } = this.units.data
    const dx = Position.x[id]! - Moving.markX[id]!
    const dy = Position.y[id]! - Moving.markY[id]!
    Moving.markX[id] = Position.x[id]!
    Moving.markY[id] = Position.y[id]!
    const enough = 0.15 * Moving.pace[id]!
    if (dx * dx + dy * dy > enough * enough) {
      Moving.stuck[id] = 0
      return
    }
    const stuck = ++Moving.stuck[id]!
    const answer = Moving.route[id] ? this.routes.answer(Moving.route[id]!) : null
    if (Moving.direct[id]) {
      // Su sitio está rodeado de gente: si ya está al lado, se queda ahí.
      if (stuck >= 2 && Moving.left[id]! < 1.5) {
        Post.x[id] = Position.x[id]!
        Post.y[id] = Position.y[id]!
        this.arrive(id)
      } else if (stuck >= 15) this.halt(id)
    } else if (answer?.kind === 'path' && stuck % 3 === 0) this.askPath(id, tick)
    // En un paso estrecho con mucha gente se espera turno, pero no para siempre.
    if (stuck >= 60) this.halt(id)
  }
}

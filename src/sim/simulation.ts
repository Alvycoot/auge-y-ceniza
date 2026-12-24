import { Economy, type EconomyCommand } from './economy/economy.ts'
import { BUILDINGS, type BuildingType } from './economy/rules.ts'
import { arrange, type Member } from './formation.ts'
import { Ground } from './ground.ts'
import { Suelo, type GameMap } from './map/types.ts'
import { Movement, SLIM } from './movement.ts'
import { Routes } from './paths/routes.ts'
import type { PathSource } from './paths/service.ts'
import { clearLine, type WalkGrid } from './paths/walk-grid.ts'
import { UNIT_STATS, UNIT_TYPES, Units, type UnitType } from './units.ts'

export { TICKS } from './ticks.ts'

/** Lo único que puede cambiar una partida desde fuera. */
export type Command =
  | { kind: 'move'; player: number; units: number[]; x: number; y: number }
  | { kind: 'stop'; player: number; units: number[] }
  | EconomyCommand

/** Ancho máximo con el que un grupo rodea un obstáculo, en casillas. */
const WIDEST = 14

/** A partir de cuántas unidades sin el destino a la vista compensa un mapa de flechas para todas. */
const FIELD_FROM = 5

/**
 * La partida. Avanza a pasos fijos y no sabe nada del dibujo: con el mismo mapa y las
 * mismas órdenes en los mismos pasos, el resultado es idéntico en cualquier equipo.
 */
export class Simulation {
  readonly map: GameMap
  readonly grid: WalkGrid
  readonly units = new Units()
  readonly economy: Economy
  tick = 0
  private readonly ground: Ground
  private readonly routes: Routes
  private readonly movement: Movement
  private commands: Command[] = []
  private groups = 0

  /** `paths` recibe la rejilla ya preparada, porque quizá tenga que mandarla a otro hilo. */
  constructor(map: GameMap, paths: (grid: WalkGrid) => PathSource) {
    this.map = map
    this.ground = new Ground(map, paths)
    this.grid = this.ground.grid
    this.routes = new Routes(this.ground.paths)
    const ford = Uint8Array.from(map.ground, (ground) => (ground === Suelo.Vado ? 1 : 0))
    this.movement = new Movement(this.units, this.grid, ford, this.routes)
    this.economy = new Economy(map, { units: this.units, movement: this.movement, ground: this.ground }, {
      march: (ids, x, y) => this.move(ids, x, y),
      onClosed: () => {
        this.routes.renewFields(this.tick)
        this.movement.rethink(this.tick)
      },
    })
  }

  /** Coloca un grupo formado alrededor de un punto. Devuelve sus números. */
  spawn(player: number, types: readonly UnitType[], x: number, y: number, face = { x: 0, y: 1 }): number[] {
    const { ground } = this
    const goal = ground.nearest(x, y, ground.regionAt(x, y))
    if (goal < 0) return []
    const target = ground.isFree(x, y) ? { x, y } : this.middleOf(goal)
    const members = types.map((type, id) => ({ id, type: UNIT_TYPES.indexOf(type), x: target.x, y: target.y }))
    const others = this.units.all.slice()
    return arrange(this.grid, goal, target, face, members, this.occupied(others))
      .sort((a, b) => a.id - b.id)
      .map((spot) => this.units.add(types[spot.id]!, player, spot.x, spot.y, face.x, face.y))
  }

  /** Pone un edificio terminado con el centro en una casilla. */
  found(type: BuildingType, player: number, x: number, y: number): number {
    const half = Math.floor(BUILDINGS[type].lado / 2)
    return this.economy.found(type, player, x - half, y - half).id
  }

  remove(id: number): void {
    this.economy.dismiss(id)
    this.movement.dropRoute(id)
    this.units.remove(id)
  }

  /** La orden se cumple al empezar el paso siguiente. */
  order(command: Command): void {
    this.commands.push(command)
  }

  /** ¿Se puede dar el paso siguiente, o falta alguna ruta por llegar? */
  get ready(): boolean {
    return this.routes.ready(this.tick + 1)
  }

  step(): void {
    this.tick++
    this.units.copyToPrevious()
    this.routes.collect(this.tick)
    const commands = this.commands
    this.commands = []
    for (const command of commands) this.obey(command)
    this.economy.step(this.tick)
    this.movement.step(this.tick)
  }

  private obey(command: Command): void {
    if (command.kind !== 'stop' && command.kind !== 'move') return this.economy.obey(command)
    const ids = this.units.owned(command.units, command.player)
    for (const id of ids) this.economy.dismiss(id)
    if (command.kind === 'stop') for (const id of ids) this.movement.halt(id)
    else this.move(ids, command.x, command.y)
  }

  private move(ids: number[], x: number, y: number): void {
    // Quien está en otra zona va, dentro de la suya, a lo más cerca que pueda.
    const groups = new Map<number, number[]>()
    const { Position } = this.units.data
    for (const id of ids) {
      const region = this.ground.regionAt(Position.x[id]!, Position.y[id]!)
      const group = groups.get(region)
      if (group) group.push(id)
      else groups.set(region, [id])
    }
    for (const [region, group] of groups) this.moveGroup(group, region, x, y)
  }

  private moveGroup(ids: number[], region: number, x: number, y: number): void {
    const { Position, Unit } = this.units.data
    const { ground } = this
    const goal = ground.nearest(x, y, region)
    if (goal < 0) return
    const target = ground.inside(x, y) && ground.cellAt(x, y) === goal ? { x, y } : this.middleOf(goal)

    let pace = Infinity
    let cx = 0
    let cy = 0
    const members: Member[] = ids.map((id) => {
      const type = Unit.type[id]!
      pace = Math.min(pace, UNIT_STATS[type]!.velocidad)
      cx += Position.x[id]!
      cy += Position.y[id]!
      return { id, type, x: Position.x[id]!, y: Position.y[id]! }
    })
    const face = this.facing(ids, target.x - cx / ids.length, target.y - cy / ids.length)
    const chosen = new Set(ids)
    const player = Unit.player[ids[0]!]
    // Cuentan también las que aún van de camino: su sitio ya está pedido.
    const others = this.units.all.filter((id) => !chosen.has(id) && Unit.player[id] === player)
    const spots = arrange(this.grid, goal, target, face, members, this.occupied(others))

    const hidden = spots.filter(({ id, x: sx, y: sy }) => !clearLine(this.grid, Position.x[id]!, Position.y[id]!, sx, sy, Unit.radius[id]! * SLIM))
    const field = hidden.length >= FIELD_FROM ? this.routes.ask({ kind: 'field', goal, crowd: ids.length }, this.tick) : 0
    // Cada una conserva al andar el carril que tendrá en la formación.
    const sides = spots.map((spot) => (spot.y - target.y) * face.x - (spot.x - target.x) * face.y)
    const left = Math.min(...sides)
    const width = Math.max(...sides) - left
    let far = 0
    for (const spot of spots) far = Math.max(far, (spot.x - target.x) * (spot.x - target.x) + (spot.y - target.y) * (spot.y - target.y))
    const march = { faceX: face.x, faceY: face.y, pace, route: field, group: ++this.groups, span: Math.min(WIDEST, width), near: Math.sqrt(far) + 2, crowd: ids.length, loose: 0, tries: 0 }
    spots.forEach(({ id, x: sx, y: sy }, k) => this.movement.send(id, { ...march, x: sx, y: sy, lane: width > 0 ? (sides[k]! - left) / width : 0.5 }))
  }

  /** El grupo mira hacia donde avanza; si apenas se mueve, hacia donde ya miraba. */
  private facing(ids: readonly number[], dx: number, dy: number): { x: number; y: number } {
    let x = dx
    let y = dy
    if (x * x + y * y < 1) {
      x = y = 0
      for (const id of ids) {
        x += this.units.data.Heading.x[id]!
        y += this.units.data.Heading.y[id]!
      }
    }
    const length = Math.sqrt(x * x + y * y)
    return length < 0.01 ? { x: 0, y: 1 } : { x: x / length, y: y / length }
  }

  private middleOf(cell: number): { x: number; y: number } {
    const { size } = this.grid
    return { x: (cell % size) + 0.5, y: Math.floor(cell / size) + 0.5 }
  }

  /** Rutas que alguien sigue todavía. */
  get openRoutes(): number {
    return this.routes.size
  }

  /** Dice si un sitio lo ocupa ya alguna de esas unidades. */
  private occupied(ids: readonly number[]): (x: number, y: number, radius: number) => boolean {
    const { Post, Unit } = this.units.data
    const cells = new Map<number, number[]>()
    const key = (x: number, y: number) => Math.floor(y) * 4096 + Math.floor(x)
    for (const id of ids) {
      const k = key(Post.x[id]!, Post.y[id]!)
      const list = cells.get(k)
      if (list) list.push(id)
      else cells.set(k, [id])
    }
    return (x, y, radius) => {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          for (const id of cells.get(key(x + dx, y + dy)) ?? []) {
            const gap = radius + Unit.radius[id]! + 0.02
            const ox = Post.x[id]! - x
            const oy = Post.y[id]! - y
            if (ox * ox + oy * oy < gap * gap) return true
          }
        }
      }
      return false
    }
  }

  /** Resume el estado en 8 caracteres: si dos equipos coinciden, van en el mismo punto exacto. */
  hash(): string {
    const { Position, Heading, Unit, Post } = this.units.data
    const values: number[] = []
    for (const id of this.units.all) values.push(id, Unit.type[id]! * 16 + Unit.player[id]!, Position.x[id]!, Position.y[id]!, Heading.x[id]!, Heading.y[id]!, Post.x[id]!, Post.y[id]!)
    values.push(...this.economy.summary())
    let hash = Math.imul(0x811c9dc5 ^ this.tick, 0x01000193)
    for (const byte of new Uint8Array(Float32Array.from(values).buffer)) hash = Math.imul(hash ^ byte, 0x01000193)
    return (hash >>> 0).toString(16).toUpperCase().padStart(8, '0')
  }
}

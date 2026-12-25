import type { Base } from '../map/types.ts'
import { BUILDINGS, effortOf, healthAt, isWalkable, type BuildingType } from './rules.ts'

/** Adónde van las unidades recién entrenadas: a un sitio, a un recurso o a otro edificio. */
export interface Rally {
  x: number
  y: number
  /** Recurso que van a recoger, o -1. */
  node: number
  /** Edificio en el que van a trabajar, o 0. */
  building: number
}

export interface Building {
  /** No se repite en toda la partida. */
  readonly id: number
  readonly type: BuildingType
  /** De quién es. En una misión puede cambiar de manos. */
  player: number
  /** Casilla de la esquina noroeste. */
  readonly x: number
  readonly y: number
  readonly side: number
  /** Huecos sin salida que deja al levantarse: se cierran con él. */
  readonly pockets: readonly number[]
  /** Trabajo puesto en la obra y el que hace falta. */
  work: number
  readonly effort: number
  /** Vida que le queda y la que tiene entero. */
  health: number
  readonly strength: number
  /** Vida ya pagada que falta por reponer. */
  patch: number
  /** Pasos que faltan para que pueda volver a disparar. */
  rest: number
  /** Último paso en que alguien trabajó en él. */
  tended: number
  done: boolean
  /** La obra ha empezado: ya no se puede pasar por encima. */
  solid: boolean
  /** Lo que tiene en cola: posiciones en `UNIT_TYPES`, o `ADVANCE`. */
  queue: number[]
  /** Pasos que lleva con lo primero de la cola. */
  spent: number
  /** Lo primero de la cola ya tiene sitio y está en marcha. */
  started: boolean
  rally: Rally | null
  /** Aldeano que trabaja el cultivo, o -1. */
  farmer: number
}

/** Los edificios de la partida y las obras, por orden de llegada. */
export class Buildings {
  /** Sube con cada alta, baja o cambio de aspecto. */
  version = 0
  private readonly size: number
  private readonly list = new Map<number, Building>()
  /** Número del edificio que ocupa cada casilla, o 0. */
  private readonly owner: Int32Array
  private last = 0

  constructor(size: number) {
    this.size = size
    this.owner = new Int32Array(size * size)
  }

  add(type: BuildingType, player: number, x: number, y: number, pockets: readonly number[] = []): Building {
    const side = BUILDINGS[type].lado
    const id = ++this.last
    const building: Building = { id, type, player, x, y, side, pockets, work: 0, effort: effortOf(type), health: healthAt(type, 0), strength: BUILDINGS[type].vida, patch: 0, rest: 0, tended: 0, done: false, solid: false, queue: [], spent: 0, started: false, rally: null, farmer: -1 }
    this.list.set(id, building)
    for (const cell of this.cells(building)) this.owner[cell] = id
    this.version++
    return building
  }

  remove(building: Building): void {
    for (const cell of this.cells(building)) this.owner[cell] = 0
    this.list.delete(building.id)
    this.version++
  }

  save(): { last: number; list: Building[] } {
    return structuredClone({ last: this.last, list: [...this.all] })
  }

  load({ last, list }: ReturnType<Buildings['save']>): void {
    this.last = last
    for (const building of structuredClone(list)) {
      this.list.set(building.id, building)
      for (const cell of this.cells(building)) this.owner[cell] = building.id
    }
    this.version++
  }

  get(id: number): Building | undefined {
    return this.list.get(id)
  }

  get all(): IterableIterator<Building> {
    return this.list.values()
  }

  /** El edificio u obra que ocupa una casilla. */
  at(cell: number): Building | undefined {
    const id = this.owner[cell]
    return id ? this.list.get(id) : undefined
  }

  /** ¿Cae la casilla dentro de un edificio que no se puede pisar, aunque la obra no haya empezado? */
  walls(cell: number): boolean {
    const building = this.at(cell)
    return building !== undefined && !isWalkable(building.type)
  }

  /** Todas sus casillas, también los huecos que cierra. */
  cells({ x, y, side, pockets }: Pick<Building, 'x' | 'y' | 'side' | 'pockets'>): number[] {
    const cells: number[] = []
    for (let ty = y; ty < y + side; ty++) for (let tx = x; tx < x + side; tx++) cells.push(ty * this.size + tx)
    return [...cells, ...pockets]
  }

  /** Las casillas que lo rodean, dando la vuelta desde la esquina noroeste. */
  ring({ x, y, side }: Pick<Building, 'x' | 'y' | 'side'>): number[] {
    const cells: number[] = []
    const put = (tx: number, ty: number) => cells.push(ty * this.size + tx)
    for (let k = 0; k <= side; k++) put(x - 1 + k, y - 1)
    for (let k = 0; k <= side; k++) put(x + side, y - 1 + k)
    for (let k = 0; k <= side; k++) put(x + side - k, y + side)
    for (let k = 0; k <= side; k++) put(x - 1, y + side - k)
    return cells
  }
}

/** Distancia de un punto al borde de un edificio; 0 dentro. */
export function distanceTo({ x, y, side }: Pick<Building, 'x' | 'y' | 'side'>, px: number, py: number): number {
  const dx = Math.max(x - px, 0, px - x - side)
  const dy = Math.max(y - py, 0, py - y - side)
  return Math.sqrt(dx * dx + dy * dy)
}

/** ¿Está terminado pero le falta vida? */
export const isDamaged = ({ done, health, strength }: Pick<Building, 'done' | 'health' | 'strength'>) => done && health < strength

export const centerOf = ({ x, y, side }: Pick<Building, 'x' | 'y' | 'side'>) => ({ x: x + side / 2, y: y + side / 2 })

/** La esquina noroeste de un edificio puesto sobre una casilla. Los de lado par no tienen una en medio: les sobra al norte y al oeste. */
export function cornerOf(type: BuildingType, x: number, y: number): { x: number; y: number } {
  const half = Math.floor(BUILDINGS[type].lado / 2)
  return { x: x - half, y: y - half }
}

/** El sitio del centro urbano con el que se empieza en una base. */
export const seatOf = ({ x, y }: Base) => ({ ...cornerOf('centro', x, y), side: BUILDINGS.centro.lado })

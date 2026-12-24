import type { GameMap } from '../map/types.ts'

/** Lo que queda en cada árbol, mata y mina. Cada uno ocupa una casilla. */
export class Nodes {
  readonly count: number
  readonly x: Uint16Array
  readonly y: Uint16Array
  /** Posición en `RESOURCES`. */
  readonly kind: Uint8Array
  readonly left: Uint16Array
  /** Los agotados, en el orden en que se acabaron. */
  readonly gone: number[] = []
  private readonly size: number
  /** Número de cada casilla más uno, o 0 si no tiene nada. */
  private readonly at: Uint32Array

  constructor({ size, nodes }: GameMap) {
    this.size = size
    this.count = nodes.count
    this.x = nodes.x
    this.y = nodes.y
    this.kind = nodes.kind
    this.left = nodes.amount.slice()
    this.at = new Uint32Array(size * size)
    for (let i = 0; i < nodes.count; i++) if (this.left[i]) this.at[this.cellOf(i)] = i + 1
  }

  cellOf(node: number): number {
    return this.y[node]! * this.size + this.x[node]!
  }

  /** Qué recurso hay en una casilla, o -1. */
  find(cell: number): number {
    return (this.at[cell] ?? 0) - 1
  }

  /** ¿Existe y le queda algo? */
  has(node: number): boolean {
    return node >= 0 && node < this.count && this.left[node]! > 0
  }

  save() {
    return { left: this.left.slice(), gone: [...this.gone] }
  }

  load({ left, gone }: ReturnType<Nodes['save']>): void {
    this.left.set(left)
    this.gone.push(...gone)
    for (const node of gone) this.at[this.cellOf(node)] = 0
  }

  /** Saca una unidad. Devuelve `true` si era la última. */
  take(node: number): boolean {
    if (--this.left[node]! > 0) return false
    this.at[this.cellOf(node)] = 0
    this.gone.push(node)
    return true
  }
}

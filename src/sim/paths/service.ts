import { PathFinder, type FlowField, type FoundPath } from './finder.ts'
import type { GridChange, WalkGrid } from './walk-grid.ts'

/** `crowd` es cuántas van juntas: cuantas más, más evitan los pasos estrechos. */
export type PathQuery = { kind: 'field'; goal: number; crowd: number } | { kind: 'path'; from: number; to: number; radius: number }
export type PathAnswer = ({ kind: 'field' } & FlowField) | ({ kind: 'path' } & FoundPath)

export function solve(finder: PathFinder, query: PathQuery): PathAnswer {
  return query.kind === 'field' ? { kind: 'field', ...finder.field(query.goal, query.crowd) } : { kind: 'path', ...finder.path(query.from, query.to, query.radius) }
}

/**
 * Quien resuelve las rutas. En el juego es un hilo aparte y tarda lo que tarde;
 * la simulación siempre recoge cada respuesta en el mismo paso, así que el
 * resultado no depende de lo rápido que sea el equipo.
 */
export interface PathSource {
  request(id: number, query: PathQuery): void
  /** Avisa de que la rejilla ha cambiado: vale para todo lo que se pida a partir de ahora. */
  change(change: GridChange): void
  /** ¿Está lista la respuesta? */
  has(id: number): boolean
  /** Entrega la respuesta y la olvida. */
  take(id: number): PathAnswer
  /** La enseña sin entregarla, o `null` si aún no está: para guardar la partida. */
  peek(id: number): PathAnswer | null
}

/** Responde al momento, en el mismo hilo. Para pruebas y herramientas. */
export class InstantPaths implements PathSource {
  private readonly finder: PathFinder
  private readonly answers = new Map<number, PathAnswer>()

  constructor(grid: WalkGrid) {
    this.finder = new PathFinder(grid)
  }

  request(id: number, query: PathQuery): void {
    this.answers.set(id, solve(this.finder, query))
  }

  /** Usa la misma rejilla que la partida, así que ya está al día. */
  change(_change: GridChange): void {}

  has(id: number): boolean {
    return this.answers.has(id)
  }

  take(id: number): PathAnswer {
    const answer = this.answers.get(id)
    if (!answer) throw new Error(`No hay respuesta para la ruta ${id}`)
    this.answers.delete(id)
    return answer
  }

  peek(id: number): PathAnswer | null {
    return this.answers.get(id) ?? null
  }
}

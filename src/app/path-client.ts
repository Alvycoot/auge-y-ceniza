import { InstantPaths, type PathAnswer, type PathQuery, type PathSource } from '../sim/paths/service.ts'
import type { GridChange, WalkGrid } from '../sim/paths/walk-grid.ts'
import type { PathRequest, PathResponse } from '../worker/path-worker.ts'

/** Resuelve las rutas en un hilo aparte, para que una orden a 500 unidades no dé un tirón. */
export class PathClient implements PathSource {
  private readonly worker = new Worker(new URL('../worker/path-worker.ts', import.meta.url), { type: 'module', name: 'rutas' })
  private readonly answers = new Map<number, PathAnswer>()
  private readonly waiting = new Map<number, PathQuery>()
  /** Si el hilo falla, las rutas se calculan aquí mismo: algo más lento, pero la partida sigue. */
  private spare: InstantPaths | null = null

  constructor(grid: WalkGrid) {
    this.worker.addEventListener('message', ({ data }: MessageEvent<PathResponse>) => {
      if (this.waiting.delete(data.id)) this.answers.set(data.id, data.answer)
    })
    this.worker.addEventListener('error', (event) => {
      console.error('El hilo de rutas ha fallado; se calculan en el principal.', event.message)
      this.spare = new InstantPaths(grid)
      for (const [id, query] of this.waiting) this.spare.request(id, query)
      this.waiting.clear()
    })
    this.send({ grid })
  }

  private send(message: PathRequest): void {
    this.worker.postMessage(message)
  }

  request(id: number, query: PathQuery): void {
    if (this.spare) return this.spare.request(id, query)
    this.waiting.set(id, query)
    this.send({ id, query })
  }

  /** El hilo tiene su propia copia de la rejilla. */
  change(change: GridChange): void {
    if (!this.spare) this.send({ change })
  }

  has(id: number): boolean {
    return this.answers.has(id) || (this.spare?.has(id) ?? false)
  }

  take(id: number): PathAnswer {
    const answer = this.answers.get(id) ?? this.spare?.take(id)
    if (!answer) throw new Error(`No hay respuesta para la ruta ${id}`)
    this.answers.delete(id)
    return answer
  }

  peek(id: number): PathAnswer | null {
    return this.answers.get(id) ?? this.spare?.peek(id) ?? null
  }

  dispose(): void {
    this.worker.terminate()
  }
}

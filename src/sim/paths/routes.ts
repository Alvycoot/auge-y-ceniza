import type { PathAnswer, PathQuery, PathSource } from './service.ts'

/** Pasos que se espera cada respuesta. Fijo: así la partida no depende de lo rápido que sea el hilo de rutas. */
export const ROUTE_DELAY = 2

interface Route {
  kind: PathQuery['kind']
  due: number
  answer: PathAnswer | null
  /** Unidades que la siguen. */
  users: number
}

/** Las rutas en uso. Se piden, se comparten entre varias unidades y se olvidan cuando nadie las sigue. */
export class Routes {
  private readonly source: PathSource
  private readonly routes = new Map<number, Route>()
  private waiting: number[] = []
  private last = 0

  constructor(source: PathSource) {
    this.source = source
  }

  ask(query: PathQuery, tick: number): number {
    const id = ++this.last
    this.source.request(id, query)
    this.routes.set(id, { kind: query.kind, due: tick + ROUTE_DELAY, answer: null, users: 0 })
    this.waiting.push(id)
    return id
  }

  /** ¿Han llegado todas las respuestas que tocan en este paso? */
  ready(tick: number): boolean {
    return this.waiting.every((id) => this.routes.get(id)!.due > tick || this.source.has(id))
  }

  /** Recoge las respuestas que tocan en este paso. */
  collect(tick: number): void {
    if (this.waiting.length === 0) return
    this.waiting = this.waiting.filter((id) => {
      const route = this.routes.get(id)!
      if (route.due > tick) return true
      route.answer = this.source.take(id)
      if (route.users === 0) this.routes.delete(id)
      return false
    })
  }

  /** La respuesta, o `null` si aún no toca. */
  answer(id: number): PathAnswer | null {
    return this.routes.get(id)?.answer ?? null
  }

  /** ¿Lleva a un sitio concreto, y no a la meta de todo un grupo? */
  isOwn(id: number): boolean {
    return this.routes.get(id)?.kind === 'path'
  }

  follow(id: number): void {
    this.routes.get(id)!.users++
  }

  leave(id: number): void {
    const route = this.routes.get(id)
    if (route && --route.users === 0 && route.answer) this.routes.delete(id)
  }

  get size(): number {
    return this.routes.size
  }
}

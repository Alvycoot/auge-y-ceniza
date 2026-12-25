import type { PathAnswer, PathQuery, PathSource } from './service.ts'

/** Pasos que se espera cada respuesta. Fijo: así la partida no depende de lo rápido que sea el hilo de rutas. */
export const ROUTE_DELAY = 2

interface Route {
  query: PathQuery
  answer: PathAnswer | null
  /** Unidades que la siguen. */
  users: number
}

/** Una pregunta sin contestar: su número, la ruta a la que pertenece y el paso en que toca recogerla. */
interface Pending {
  request: number
  route: number
  due: number
}

export interface SavedRoutes {
  last: number
  routes: (Route & { id: number })[]
  /** Con la respuesta que haya llegado ya, si ha llegado. */
  waiting: (Pending & { answer: PathAnswer | null })[]
}

/** Las rutas en uso. Se piden, se comparten entre varias unidades y se olvidan cuando nadie las sigue. */
export class Routes {
  private readonly source: PathSource
  private readonly routes = new Map<number, Route>()
  private waiting: Pending[] = []
  /** Respuestas que venían en una partida guardada y aún no toca recoger. */
  private readonly early = new Map<number, PathAnswer>()
  private last = 0

  constructor(source: PathSource) {
    this.source = source
  }

  ask(query: PathQuery, tick: number): number {
    const id = this.last + 1
    this.routes.set(id, { query, answer: null, users: 0 })
    this.send(id, query, tick)
    return id
  }

  private send(route: number, query: PathQuery, tick: number): void {
    const request = ++this.last
    this.source.request(request, query)
    this.waiting.push({ request, route, due: tick + ROUTE_DELAY })
  }

  /** Vuelve a pedir los mapas de flechas, porque se ha cerrado algún paso. Hasta que lleguen valen los anteriores. */
  renewFields(tick: number): void {
    for (const [id, { query }] of this.routes) if (query.kind === 'field') this.send(id, query, tick)
  }

  private has(request: number): boolean {
    return this.early.has(request) || this.source.has(request)
  }

  private take(request: number): PathAnswer {
    const answer = this.early.get(request) ?? this.source.take(request)
    this.early.delete(request)
    return answer
  }

  /** ¿Han llegado todas las respuestas que tocan en este paso? */
  ready(tick: number): boolean {
    return this.waiting.every(({ request, due }) => due > tick || this.has(request))
  }

  /** ¿Han llegado todas, también las que aún no toca recoger? */
  get settled(): boolean {
    return this.waiting.every(({ request }) => this.has(request))
  }

  /** Recoge las respuestas que tocan en este paso. */
  collect(tick: number): void {
    if (this.waiting.length === 0) return
    this.waiting = this.waiting.filter(({ request, route: id, due }) => {
      if (due > tick) return true
      const answer = this.take(request)
      const route = this.routes.get(id)
      // Una ruta que ya nadie seguía cuando se renovó puede haberse olvidado.
      if (route) {
        route.answer = answer
        if (route.users === 0) this.routes.delete(id)
      }
      return false
    })
  }

  /** La respuesta, o `null` si aún no toca. */
  answer(id: number): PathAnswer | null {
    return this.routes.get(id)?.answer ?? null
  }

  /** ¿Lleva a un sitio concreto, y no a la meta de todo un grupo? */
  isOwn(id: number): boolean {
    return this.routes.get(id)?.query.kind === 'path'
  }

  /** Casilla a la que lleva, o -1. */
  goalOf(id: number): number {
    const query = this.routes.get(id)?.query
    return query?.kind === 'path' ? query.to : query?.kind === 'field' ? query.goal : -1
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

  /** Las respuestas no se copian, porque nadie las cambia. */
  save(): SavedRoutes {
    return {
      last: this.last,
      routes: Array.from(this.routes, ([id, route]) => ({ id, ...route })),
      // Las de una ruta que ya se ha olvidado no las espera nadie.
      waiting: this.waiting.filter(({ route }) => this.routes.has(route)).map((pending) => ({ ...pending, answer: this.early.get(pending.request) ?? this.source.peek(pending.request) })),
    }
  }

  load({ last, routes, waiting }: SavedRoutes): void {
    this.last = last
    for (const { id, ...route } of routes) this.routes.set(id, route)
    for (const { answer, ...pending } of waiting) {
      this.waiting.push(pending)
      if (answer) this.early.set(pending.request, answer)
      // Se guardó con prisa, antes de que llegara: se vuelve a pedir.
      else this.source.request(pending.request, this.routes.get(pending.route)!.query)
    }
  }
}

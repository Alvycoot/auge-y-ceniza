import { PathFinder } from '../sim/paths/finder.ts'
import { solve, type PathAnswer, type PathQuery } from '../sim/paths/service.ts'
import type { WalkGrid } from '../sim/paths/walk-grid.ts'

/** Primero llega la rejilla y después, las preguntas. */
export type PathRequest = { grid: WalkGrid } | { id: number; query: PathQuery }
export type PathResponse = { id: number; answer: PathAnswer }

const port = self as unknown as { postMessage(message: PathResponse, transfer?: Transferable[]): void }
let finder: PathFinder | null = null

self.addEventListener('message', ({ data }: MessageEvent<PathRequest>) => {
  if ('grid' in data) {
    finder = new PathFinder(data.grid)
    return
  }
  const answer = solve(finder!, data.query)
  port.postMessage({ id: data.id, answer }, answer.kind === 'field' ? [answer.dist.buffer, answer.next.buffer] : [answer.corners.buffer])
})

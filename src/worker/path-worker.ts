import { PathFinder } from '../sim/paths/finder.ts'
import { solve, type PathAnswer, type PathQuery } from '../sim/paths/service.ts'
import { applyChange, type GridChange, type WalkGrid } from '../sim/paths/walk-grid.ts'

/** Primero llega la rejilla y después, las preguntas y los cambios, en el orden en que ocurren. */
export type PathRequest = { grid: WalkGrid } | { change: GridChange } | { id: number; query: PathQuery }
export type PathResponse = { id: number; answer: PathAnswer }

const port = self as unknown as { postMessage(message: PathResponse, transfer?: Transferable[]): void }
let grid: WalkGrid | null = null
let finder: PathFinder | null = null

self.addEventListener('message', ({ data }: MessageEvent<PathRequest>) => {
  if ('grid' in data) {
    grid = data.grid
    finder = new PathFinder(grid)
    return
  }
  if ('change' in data) return applyChange(grid!, data.change)
  const answer = solve(finder!, data.query)
  port.postMessage({ id: data.id, answer }, answer.kind === 'field' ? [answer.dist.buffer, answer.next.buffer] : [answer.corners.buffer])
})

import { generateMap } from '../sim/map/generate.ts'
import type { GameMap, MapSettings } from '../sim/map/types.ts'

export interface MapRequest {
  id: number
  settings: MapSettings
}
export type MapResponse = { id: number; map: GameMap; ms: number } | { id: number; error: string }

const port = self as unknown as { postMessage(message: MapResponse, transfer?: Transferable[]): void }

self.addEventListener('message', ({ data }: MessageEvent<MapRequest>) => {
  try {
    const start = performance.now()
    const map = generateMap(data.settings)
    const { heights, ground, moisture, blocked, nodes, ruins } = map
    const parts = [heights, ground, moisture, blocked, nodes.x, nodes.y, nodes.kind, nodes.amount, nodes.variant, ruins.x, ruins.y, ruins.kind, ruins.height]
    // Los datos se entregan sin copiarlos.
    port.postMessage({ id: data.id, map, ms: performance.now() - start }, parts.map((part) => part.buffer))
  } catch (error) {
    port.postMessage({ id: data.id, error: error instanceof Error ? error.message : String(error) })
  }
})

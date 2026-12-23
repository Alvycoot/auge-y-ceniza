import type { GameMap, MapSettings } from '../sim/map/types.ts'
import type { MapRequest, MapResponse } from '../worker/map-worker.ts'

export interface GeneratedMap {
  map: GameMap
  /** Lo que tardó en generarse. */
  ms: number
}

/**
 * Pide mapas a un hilo aparte para que la pantalla no se pare.
 * Si llega una petición nueva, la respuesta de la anterior se descarta.
 */
export class MapClient {
  private readonly worker = new Worker(new URL('../worker/map-worker.ts', import.meta.url), { type: 'module', name: 'mapas' })
  private latest = 0
  private waiting: { resolve(result: GeneratedMap | null): void; reject(error: Error): void } | null = null

  constructor() {
    this.worker.addEventListener('message', ({ data }: MessageEvent<MapResponse>) => {
      if (data.id !== this.latest || !this.waiting) return
      const { resolve, reject } = this.waiting
      this.waiting = null
      if ('error' in data) reject(new Error(data.error))
      else resolve({ map: data.map, ms: data.ms })
    })
    this.worker.addEventListener('error', (event) => {
      this.waiting?.reject(new Error(event.message || 'Falló el generador de mapas'))
      this.waiting = null
    })
  }

  /** Devuelve `null` si otra petición más reciente la ha dejado sin efecto. */
  generate(settings: MapSettings): Promise<GeneratedMap | null> {
    this.waiting?.resolve(null)
    return new Promise((resolve, reject) => {
      this.waiting = { resolve, reject }
      this.worker.postMessage({ id: ++this.latest, settings } satisfies MapRequest)
    })
  }

  dispose(): void {
    this.waiting?.resolve(null)
    this.worker.terminate()
  }
}

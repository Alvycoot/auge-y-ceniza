import type { PhotoRequest, PhotoResponse } from '../worker/photo-worker.ts'

/** Tamaño de las fotos que acompañan a las partidas guardadas. */
const WIDTH = 384
const HEIGHT = 216

/**
 * Hace fotos pequeñas del centro del lienzo. Las encoge y las comprime en un hilo aparte: hecho
 * aquí, el juego daría un tironcito cada vez que se guarda la partida.
 */
export class Photographer {
  /** Se pone en marcha con la primera foto. */
  private worker: Worker | null = null
  private readonly waiting = new Map<number, { resolve(photo: Blob): void; reject(error: Error): void }>()
  private last = 0
  private readonly canvas: HTMLCanvasElement

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
  }

  /** Solo sale si se pide justo después de dibujar, sin esperar a nada. */
  async take(): Promise<Blob> {
    const { width, height } = this.canvas
    const wide = Math.min(width, (height * WIDTH) / HEIGHT)
    const tall = (wide * HEIGHT) / WIDTH
    const image = await createImageBitmap(this.canvas)
    return new Promise((resolve, reject) => {
      const id = ++this.last
      this.waiting.set(id, { resolve, reject })
      this.hire().postMessage({ id, image, cut: [(width - wide) / 2, (height - tall) / 2, wide, tall], width: WIDTH, height: HEIGHT } satisfies PhotoRequest, [image])
    })
  }

  private hire(): Worker {
    if (this.worker) return this.worker
    const worker = new Worker(new URL('../worker/photo-worker.ts', import.meta.url), { type: 'module', name: 'fotos' })
    worker.addEventListener('message', ({ data }: MessageEvent<PhotoResponse>) => {
      const { resolve, reject } = this.waiting.get(data.id)!
      this.waiting.delete(data.id)
      if ('error' in data) reject(new Error(data.error))
      else resolve(data.photo)
    })
    worker.addEventListener('error', (event) => {
      for (const { reject } of this.waiting.values()) reject(new Error(event.message || 'Falló el hilo de las fotos'))
      this.waiting.clear()
      this.dispose()
    })
    return (this.worker = worker)
  }

  dispose(): void {
    this.worker?.terminate()
    this.worker = null
  }
}

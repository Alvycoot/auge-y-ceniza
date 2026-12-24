/** Una imagen, el trozo que interesa (esquina, ancho y alto) y el tamaño que tiene que quedar. */
export interface PhotoRequest {
  id: number
  image: ImageBitmap
  cut: readonly [x: number, y: number, width: number, height: number]
  width: number
  height: number
}
export type PhotoResponse = { id: number; photo: Blob } | { id: number; error: string }

const port = self as unknown as { postMessage(message: PhotoResponse): void }

self.addEventListener('message', async ({ data: { id, image, cut, width, height } }: MessageEvent<PhotoRequest>) => {
  try {
    const paper = new OffscreenCanvas(width, height)
    const pen = paper.getContext('2d')!
    pen.imageSmoothingQuality = 'high'
    pen.drawImage(image, ...cut, 0, 0, width, height)
    image.close()
    port.postMessage({ id, photo: await paper.convertToBlob({ type: 'image/webp', quality: 0.85 }) })
  } catch (error) {
    port.postMessage({ id, error: error instanceof Error ? error.message : String(error) })
  }
})

import { DataTexture, LinearFilter, RedFormat, UnsignedByteType } from 'three/webgpu'

/** Las diez cifras, de trazos rectos como todo lo demás: por dónde pasa la pluma en un hueco de 4 de ancho y 6 de alto. */
const STROKES = [
  '1,0 3,0 4,1 4,5 3,6 1,6 0,5 0,1 1,0',
  '0.9,1.3 2.5,0 2.5,6',
  '0,1.2 1,0 3,0 4,1 4,2.2 0,6 4,6',
  '0,0 4,0 2,2.4 3,2.4 4,3.4 4,5 3,6 1,6 0,5',
  '3,6 3,0 0,4.2 4,4.2',
  '3.8,0 0.4,0 0.2,2.7 3,2.5 4,3.4 4,5 3,6 1,6 0,5.1',
  '3.4,0 1.2,1.4 0,3.4 0,5 1,6 3,6 4,5 4,3.7 3,2.7 1,2.7 0,3.7',
  '0,0 4,0 1.5,6',
  '1,2.9 0,2 0,1 1,0 3,0 4,1 4,2 3,2.9 1,2.9 0,3.8 0,5 1,6 3,6 4,5 4,3.8 3,2.9',
  '0.6,6 2.8,4.6 4,2.6 4,1 3,0 1,0 0,1 0,2.3 1,3.3 3,3.3 4,2.3',
].map((path) => path.split(' ').map((point) => point.split(',').map(Number) as [x: number, y: number]))

/** Medio grueso del trazo. */
const PEN = 0.56
/** Hasta dónde cuenta la distancia al trazo, y lo que se deja libre alrededor de cada cifra. */
const REACH = 1.3
/** Lo que ocupa cada cifra con su margen, y puntos por unidad. */
const [WIDE, TALL, FINE] = [4 + REACH * 2, 6 + REACH * 2, 8]
/** Ancho de una cifra respecto a su alto, y lo que cambia el valor guardado a lo largo de ese alto. */
export const DIGIT = { ratio: WIDE / TALL, slope: TALL / (REACH * 2) }

function distance(x: number, y: number, path: readonly (readonly [number, number])[]): number {
  let least = Infinity
  for (let k = 1; k < path.length; k++) {
    const [ax, ay] = path[k - 1]!
    const [dx, dy] = [path[k]![0] - ax, path[k]![1] - ay]
    const along = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)))
    least = Math.min(least, Math.hypot(ax + dx * along - x, ay + dy * along - y))
  }
  return least
}

/**
 * Las cifras del 0 al 9, una al lado de otra. Cada punto guarda lo cerca que está del borde del
 * trazo, con la mitad justo en él: así se ven nítidas de cerca y de lejos con una imagen pequeña.
 */
export function drawDigits(): { data: Uint8Array<ArrayBuffer>; width: number; height: number } {
  const wide = Math.round(WIDE * FINE)
  const height = Math.round(TALL * FINE)
  const width = wide * STROKES.length
  const data = new Uint8Array(width * height)
  for (const [digit, path] of STROKES.entries()) {
    for (let py = 0; py < height; py++) {
      for (let px = 0; px < wide; px++) {
        const far = distance((px + 0.5) / FINE - REACH, (py + 0.5) / FINE - REACH, path)
        data[py * width + digit * wide + px] = Math.round(255 * Math.max(0, Math.min(1, 0.5 + (PEN - far) / (REACH * 2))))
      }
    }
  }
  return { data, width, height }
}

let shared: DataTexture | null = null

/** La imagen de las cifras. Es la misma para todos los mapas. */
export function digitsTexture(): DataTexture {
  if (shared) return shared
  const { data, width, height } = drawDigits()
  shared = new DataTexture(data, width, height, RedFormat, UnsignedByteType)
  shared.name = 'Cifras'
  shared.minFilter = shared.magFilter = LinearFilter
  shared.needsUpdate = true
  return shared
}

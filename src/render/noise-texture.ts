import { createNoise4D } from 'simplex-noise'
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat, RGFormat, type PixelFormat } from 'three/webgpu'
import { createRng } from '../sim/random.ts'

const SIDE = 256

/**
 * Cuatro ruidos distintos, uno por canal, que casan por los bordes.
 *
 * El suelo los lee a varias escalas a la vez para que no se note ninguna
 * repetición. Leer una imagen es mucho más barato que calcular el ruido en cada
 * píxel.
 */
export function createNoiseTexture(): DataTexture {
  const data = new Uint8Array(SIDE * SIDE * 4)
  const layers = [
    { freq: 3, octaves: 4 },
    { freq: 5, octaves: 4 },
    { freq: 9, octaves: 3 },
    { freq: 20, octaves: 2 },
  ]
  layers.forEach(({ freq, octaves }, channel) => {
    const noise = createNoise4D(createRng(`ruido-${channel}`).next)
    const values = new Float32Array(SIDE * SIDE)
    for (let y = 0; y < SIDE; y++) {
      for (let x = 0; x < SIDE; x++) {
        // Se recorre una superficie cerrada en 4D: así los bordes coinciden.
        const a = (x / SIDE) * Math.PI * 2
        const b = (y / SIDE) * Math.PI * 2
        let sum = 0
        let amp = 1
        let r = freq / (Math.PI * 2)
        for (let o = 0; o < octaves; o++) {
          sum += amp * noise(Math.cos(a) * r, Math.sin(a) * r, Math.cos(b) * r + o * 9, Math.sin(b) * r)
          amp *= 0.5
          r *= 2
        }
        values[y * SIDE + x] = sum
      }
    }
    // Se reparte por igual entre 0 y 1: el valor 0,5 deja siempre la mitad a cada lado.
    const order = Array.from(values.keys()).sort((i, j) => values[i]! - values[j]!)
    order.forEach((i, rank) => (data[i * 4 + channel] = (rank / order.length) * 255))
  })
  return tiled(data, RGBAFormat)
}

/** Líneas de luz por casilla de la red del fondo del agua. */
const NET = [6, 5]

/**
 * La red de luz que las ondas dibujan en el fondo del agua: dos dibujos distintos, uno por
 * canal, que casan por los bordes. Cada uno es un reparto en celdas con los lados brillantes.
 */
export function createCausticsTexture(): DataTexture {
  const data = new Uint8Array(SIDE * SIDE * 2)
  NET.forEach((cells, channel) => {
    const { next } = createRng(`fondo-${channel}`)
    const points = Array.from({ length: cells * cells }, () => [0.12 + next() * 0.76, 0.12 + next() * 0.76] as const)
    for (let y = 0; y < SIDE; y++) {
      for (let x = 0; x < SIDE; x++) {
        const u = (x / SIDE) * cells
        const v = (y / SIDE) * cells
        let first = Infinity
        let second = Infinity
        for (let j = Math.floor(v) - 1; j <= Math.floor(v) + 1; j++) {
          for (let i = Math.floor(u) - 1; i <= Math.floor(u) + 1; i++) {
            const [px, py] = points[((j + cells) % cells) * cells + ((i + cells) % cells)]!
            const far = Math.hypot(i + px - u, j + py - v)
            if (far < first) [first, second] = [far, first]
            else if (far < second) second = far
          }
        }
        data[(y * SIDE + x) * 2 + channel] = Math.exp(-5.5 * (second - first)) * 255
      }
    }
  })
  return tiled(data, RGFormat)
}

function tiled(data: Uint8Array<ArrayBuffer>, format: PixelFormat): DataTexture {
  const texture = new DataTexture(data, SIDE, SIDE, format)
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.magFilter = LinearFilter
  texture.minFilter = LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.anisotropy = 4
  texture.needsUpdate = true
  return texture
}

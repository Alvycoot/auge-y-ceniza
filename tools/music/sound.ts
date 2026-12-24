/** Lo básico para fabricar sonido con números: ruido, filtros, volumen y eco. */
import { createRng } from '../../src/sim/random.ts'

/** Muestras por segundo. */
export const RATE = 44_100
export type Signal = Float32Array
/** Un sonido con su lado izquierdo y su lado derecho. */
export type Stereo = readonly [left: Signal, right: Signal]

export const TAU = Math.PI * 2
export const samples = (seconds: number): number => Math.max(1, Math.ceil(seconds * RATE))
export const silence = (length: number): Stereo => [new Float32Array(length), new Float32Array(length)]

/** Azar repetible: con la misma semilla sale siempre la misma música. */
export function chance(seed: string) {
  const { range } = createRng(seed)
  return { range, noise: () => range(-1, 1), around: (value: number, spread: number) => value * (1 + range(-spread, spread)) }
}
export type Chance = ReturnType<typeof chance>

// --- Filtros ---

/** Filtro de segundo orden, con las fórmulas de Robert Bristow-Johnson. */
export type Filter = readonly [b0: number, b1: number, b2: number, a1: number, a2: number]

function shape(freq: number, q: number, make: (cos: number, alpha: number) => readonly [number, number, number, number, number, number]): Filter {
  const w = (TAU * Math.min(freq, RATE * 0.45)) / RATE
  const [b0, b1, b2, a0, a1, a2] = make(Math.cos(w), Math.sin(w) / (2 * q))
  return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0]
}
export const lowpass = (freq: number, q = 0.707): Filter => shape(freq, q, (c, a) => [(1 - c) / 2, 1 - c, (1 - c) / 2, 1 + a, -2 * c, 1 - a])
export const highpass = (freq: number, q = 0.707): Filter => shape(freq, q, (c, a) => [(1 + c) / 2, -(1 + c), (1 + c) / 2, 1 + a, -2 * c, 1 - a])
/** Deja pasar solo lo que hay alrededor de una altura. */
export const bandpass = (freq: number, q: number): Filter => shape(freq, q, (c, a) => [a, 0, -a, 1 + a, -2 * c, 1 - a])
/** Sube o baja lo que hay alrededor de una altura, en decibelios. */
export const bell = (freq: number, q: number, db: number): Filter => {
  const g = 10 ** (db / 40)
  return shape(freq, q, (c, a) => [1 + a * g, -2 * c, 1 - a * g, 1 + a / g, -2 * c, 1 - a / g])
}
/** Sube o baja todo lo que hay por encima de una altura. */
export const treble = (freq: number, db: number): Filter => {
  const g = 10 ** (db / 40)
  const r = 2 * Math.sqrt(g)
  return shape(freq, 0.707, (c, a) => [g * (g + 1 + (g - 1) * c + r * a), -2 * g * (g - 1 + (g + 1) * c), g * (g + 1 + (g - 1) * c - r * a), g + 1 - (g - 1) * c + r * a, 2 * (g - 1 - (g + 1) * c), g + 1 - (g - 1) * c - r * a])
}

/** Pasa una señal por unos filtros, uno detrás de otro. La cambia y la devuelve. */
export function filter(signal: Signal, ...stages: Filter[]): Signal {
  for (const [b0, b1, b2, a1, a2] of stages) {
    let [x1, x2, y1, y2] = [0, 0, 0, 0]
    for (let i = 0; i < signal.length; i++) {
      const x = signal[i]!
      const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
      x2 = x1
      x1 = x
      y2 = y1
      // En los silencios quedan números diminutos con los que el procesador va cien veces más lento.
      y1 = y < 1e-12 && y > -1e-12 ? 0 : y
      signal[i] = y1
    }
  }
  return signal
}

// --- Volumen ---

/** Lo fuerte que se oye algo, en LUFS (norma BS.1770): los silencios no cuentan. */
export function loudness([left, right]: Stereo): number {
  // El oído nota más los agudos y casi nada lo muy grave.
  const heard = [left, right].map((side) => filter(side.slice(), treble(1500, 4), highpass(38, 0.5)))
  const block = samples(0.4)
  const hop = block >> 2
  const powers: number[] = []
  for (let from = 0; from + block <= left.length; from += hop) {
    let sum = 0
    for (const side of heard) for (let i = from; i < from + block; i += 2) sum += side[i]! * side[i]!
    powers.push((sum * 2) / block)
  }
  const level = (power: number) => -0.691 + 10 * Math.log10(power)
  const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / Math.max(1, list.length)
  const audible = powers.filter((power) => power > 0 && level(power) > -70)
  if (audible.length === 0) return -Infinity
  const gate = level(mean(audible)) - 10
  return level(mean(audible.filter((power) => level(power) > gate)))
}

export function scale(signals: Stereo, gain: number): void {
  for (const signal of signals) for (let i = 0; i < signal.length; i++) signal[i]! *= gain
}

// --- Eco ---

/** Transformada rápida de Fourier, en el sitio. Con `back`, la contraria. */
function transform(re: Float64Array, im: Float64Array, back = false): void {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      ;[re[i], re[j]] = [re[j]!, re[i]!]
      ;[im[i], im[j]] = [im[j]!, im[i]!]
    }
  }
  const cos = new Float64Array(n >> 1)
  const sin = new Float64Array(n >> 1)
  for (let k = 0; k < n >> 1; k++) {
    cos[k] = Math.cos((TAU * k) / n)
    sin[k] = Math.sin((TAU * k) / n) * (back ? 1 : -1)
  }
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1
    const step = n / size
    for (let from = 0; from < n; from += size) {
      for (let k = 0; k < half; k++) {
        const [a, b] = [from + k, from + k + half]
        const [c, s] = [cos[k * step]!, sin[k * step]!]
        const tr = re[b]! * c - im[b]! * s
        const ti = re[b]! * s + im[b]! * c
        re[b] = re[a]! - tr
        im[b] = im[a]! - ti
        re[a]! += tr
        im[a]! += ti
      }
    }
  }
  if (back) {
    for (let i = 0; i < n; i++) {
      re[i]! /= n
      im[i]! /= n
    }
  }
}

/** Un sitio donde suena la música. */
export interface Room {
  /** Segundos que tarda en apagarse el eco de lo grave, lo medio y lo agudo. */
  low: number
  mid: number
  high: number
  /** Segundos hasta el primer eco: cuanto más grande el sitio, más tarda. */
  gap: number
}

/** El eco que deja una palmada en un sitio: ruido que se apaga, lo agudo antes que lo grave. */
function clap({ low, mid, high, gap }: Room): Stereo {
  const length = samples(gap + low)
  const start = samples(gap)
  const make = (seed: string): Signal => {
    const out = new Float32Array(length)
    for (const [k, [seconds, gain, ...stages]] of ([[low, 1, lowpass(320)], [mid, 0.8, highpass(320), lowpass(2600)], [high, 0.42, highpass(2600), lowpass(8500)]] as [number, number, ...Filter[]][]).entries()) {
      const { noise } = chance(`${seed}-${k}`)
      const band = new Float32Array(length)
      for (let i = start; i < length; i++) {
        const t = (i - start) / RATE
        band[i] = noise() * gain * 10 ** ((-3 * t) / seconds) * Math.min(1, 0.25 + t / 0.03)
      }
      filter(band, ...stages)
      for (let i = 0; i < length; i++) out[i]! += band[i]!
    }
    // Las primeras paredes devuelven golpes sueltos.
    const { range } = chance(`${seed}-paredes`)
    for (let k = 0; k < 9; k++) out[samples(gap * range(0.25, 1) + k * 0.004)]! += range(-1, 1) * 6 * (1 - k / 11)
    let power = 0
    for (const value of out) power += value * value
    for (let i = 0; i < length; i++) out[i]! /= Math.sqrt(power)
    return out
  }
  return [make('eco-izquierdo'), make('eco-derecho')]
}

/** Lo que devuelve un sitio cuando suena algo en él. */
export function echo([left, right]: Stereo, room: Room): Stereo {
  const hall = clap(room)
  const block = 1 << 17
  const size = block * 2
  if (hall[0].length > block) throw new Error('El eco es demasiado largo')
  const [hallRe, hallIm] = [new Float64Array(size), new Float64Array(size)]
  hallRe.set(hall[0])
  hallIm.set(hall[1])
  transform(hallRe, hallIm)
  const out = silence(left.length)
  for (let from = 0; from < left.length; from += block) {
    // Los dos lados van juntos en una sola cuenta: uno en la parte real y otro en la imaginaria.
    const [re, im] = [new Float64Array(size), new Float64Array(size)]
    re.set(left.subarray(from, from + block))
    im.set(right.subarray(from, from + block))
    transform(re, im)
    const [wetRe, wetIm] = [new Float64Array(size), new Float64Array(size)]
    for (let k = 0; k < size; k++) {
      const m = (size - k) % size
      const split = (a: Float64Array, b: Float64Array) => [(a[k]! + a[m]!) / 2, (b[k]! - b[m]!) / 2, (b[k]! + b[m]!) / 2, (a[m]! - a[k]!) / 2] as const
      const [xlr, xli, xrr, xri] = split(re, im)
      const [hlr, hli, hrr, hri] = split(hallRe, hallIm)
      const [lr, li] = [xlr * hlr - xli * hli, xlr * hli + xli * hlr]
      const [rr, ri] = [xrr * hrr - xri * hri, xrr * hri + xri * hrr]
      wetRe[k] = lr - ri
      wetIm[k] = li + rr
    }
    transform(wetRe, wetIm, true)
    const end = Math.min(size, left.length - from)
    for (let i = 0; i < end; i++) {
      out[0][from + i]! += wetRe[i]!
      out[1][from + i]! += wetIm[i]!
    }
  }
  return out
}

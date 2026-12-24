/** Tambores, palmas y sonajas. */
import { bandpass, filter, highpass, lowpass, RATE, samples, TAU, type Chance, type Signal } from './sound.ts'

export interface DrumSound {
  /** Altura del parche, en hercios. */
  freq: number
  /** Formas en que vibra: cuántas veces más agudas que la primera, con qué fuerza y cuántos segundos. */
  modes: readonly (readonly [ratio: number, gain: number, decay: number])[]
  /** Con el golpe el parche se tensa: cuánto sube y en cuántos segundos vuelve. */
  bend?: readonly [amount: number, seconds: number]
  /** El chasquido de la mano o de la maza: entre qué alturas, con qué fuerza y cuánto dura. */
  hit: readonly [low: number, high: number, gain: number, decay: number]
  /** Las sonajas suenan varias veces seguidas en cada golpe. */
  rattle?: number
}

/** Un golpe. Cuanto más fuerte, más brillante. */
export function strike({ freq, modes, bend = [0, 0.03], hit: [low, high, gain, fade], rattle = 1 }: DrumSound, force: number, luck: Chance): Signal {
  const longest = Math.max(fade, ...modes.map(([, , decay]) => decay))
  const out = new Float32Array(samples(longest * 1.6 + rattle * 0.012 + 0.02))
  const base = luck.around(freq, 0.012)
  for (const [ratio, loud, decay] of modes) {
    const amount = luck.around(loud, 0.12) * (ratio > 1 ? force ** 0.6 : 1)
    const shrink = Math.exp(-6.9 / (decay * RATE))
    const end = Math.min(out.length, samples(decay * 1.6))
    const turn = (TAU * base * ratio) / RATE
    const settle = Math.exp(-1 / (bend[1] * RATE))
    let tense = bend[0] * force
    let phase = luck.range(0, 0.4)
    let level = amount
    for (let i = 0; i < end; i++) {
      phase += turn * (1 + tense)
      out[i]! += Math.sin(phase) * level
      level *= shrink
      tense *= settle
    }
  }
  const click = new Float32Array(out.length)
  for (let r = 0; r < rattle; r++) {
    const from = r === 0 ? 0 : samples(r * 0.011 + luck.range(0, 0.005))
    const shrink = Math.exp(-6.9 / (fade * RATE))
    let level = gain * force ** 0.7 * (1 - (r / rattle) * 0.6)
    for (let i = from; i < click.length; i++) {
      click[i]! += luck.noise() * level
      level *= shrink
    }
  }
  filter(click, highpass(low), lowpass(high), bandpass(Math.sqrt(low * high), 0.5))
  const start = samples(0.0007)
  const end = samples(0.02)
  for (let i = 0; i < out.length; i++) out[i] = (out[i]! + click[i]! * 2) * force * Math.min(1, i / start, (out.length - i) / end)
  return out
}

/** Las formas de vibrar de un parche redondo, con lo que le quita la caja. */
const skin = (ring: number, body = 1): DrumSound['modes'] => [[1, 1, ring], [1.59, 0.5 * body, ring * 0.45], [2.14, 0.3 * body, ring * 0.3], [2.65, 0.2 * body, ring * 0.22], [3.5, 0.1 * body, ring * 0.14]]

/** Tambor de guerra, grande y grave. */
export const WAR_DRUM: DrumSound = { freq: 62, modes: skin(0.8), bend: [0.55, 0.035], hit: [90, 2400, 0.75, 0.06] }
/** Tambor de marcha. */
export const MARCH_DRUM: DrumSound = { freq: 108, modes: skin(0.42, 1.3), bend: [0.3, 0.025], hit: [350, 6500, 0.9, 0.05] }
/** Pandero: en el centro y en el borde. */
export const FRAME_LOW: DrumSound = { freq: 78, modes: skin(0.7, 0.7), bend: [0.25, 0.03], hit: [120, 1500, 0.3, 0.04] }
export const FRAME_EDGE: DrumSound = { freq: 268, modes: [[1, 0.35, 0.12], [1.62, 0.4, 0.1], [2.31, 0.35, 0.08], [3.17, 0.22, 0.06]], hit: [1400, 6500, 1, 0.05] }
/** Golpe de escudo o de pie en la tarima. */
export const STOMP: DrumSound = { freq: 122, modes: [[1, 0.8, 0.13], [2.72, 0.35, 0.07], [4.35, 0.2, 0.05]], bend: [0.2, 0.02], hit: [400, 5200, 1.3, 0.07] }
/** Hebillas y correas de una tropa que marcha. */
export const HARNESS: DrumSound = { freq: 2900, modes: [[1, 0.05, 0.05], [1.43, 0.07, 0.07], [1.92, 0.05, 0.05]], hit: [3600, 11000, 1, 0.05], rattle: 4 }
/** Las palas de los remos al entrar en el agua. */
export const OARS: DrumSound = { freq: 96, modes: [[1, 0.12, 0.12]], hit: [900, 7500, 1, 0.42], rattle: 6 }
/** Darbuka: en el centro, en el borde y con la otra mano. */
export const DARBUKA_DUM: DrumSound = { freq: 96, modes: [[1, 1, 0.42], [1.55, 0.35, 0.16], [2.2, 0.2, 0.09]], bend: [0.35, 0.018], hit: [200, 2400, 0.3, 0.02] }
export const DARBUKA_TEK: DrumSound = { freq: 540, modes: [[1, 0.4, 0.09], [1.52, 0.5, 0.1], [2.41, 0.42, 0.08], [3.65, 0.25, 0.05]], hit: [2200, 9000, 1, 0.035] }
export const DARBUKA_KA: DrumSound = { freq: 610, modes: [[1, 0.35, 0.05], [1.6, 0.35, 0.05], [2.5, 0.25, 0.04]], hit: [1800, 6500, 0.8, 0.028] }
/** Sistro: varillas de metal en un arco. */
export const SISTRUM: DrumSound = { freq: 3700, modes: [[1, 0.1, 0.1], [1.34, 0.12, 0.14], [1.71, 0.11, 0.09], [2.08, 0.08, 0.12]], hit: [5200, 12500, 1, 0.055], rattle: 3 }

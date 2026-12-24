/** Ingredientes para fabricar ruidos: soplos que cambian de tono, pitidos, granos sueltos y capas. */
import { filter, highpass, RATE, samples, TAU, treble, type Chance, type Filter, type Signal } from '../music/sound.ts'

/** Un valor que cambia con el tiempo, en segundos. */
export type Curve = (t: number) => number

/** Une puntos con rectas: antes del primero y después del último se queda quieta. */
export const line = (...points: readonly (readonly [t: number, value: number])[]): Curve => (t) => {
  const next = points.findIndex(([at]) => at > t)
  if (next === 0) return points[0]![1]
  if (next < 0) return points.at(-1)![1]
  const [from, a] = points[next - 1]!
  const [to, b] = points[next]!
  return a + ((b - a) * (t - from)) / (to - from)
}

/** Entra en `attack` segundos y se apaga: en `decay` apenas se oye ya. */
export const fall = (attack: number, decay: number): Curve => (t) => (t < attack ? t / attack : Math.exp((-6.9 * (t - attack)) / decay))

/** Sube y baja como una loma. */
export const hill = (seconds: number, power = 1): Curve => (t) => Math.max(0, Math.sin((Math.PI * Math.min(seconds, t)) / seconds)) ** power

/** Ruido del que solo se oye lo que hay alrededor de un tono, que se puede mover. Cuanto mayor es `q`, más silba. */
export function breeze(luck: Chance, seconds: number, freq: Curve, q: number, level: Curve): Signal {
  const out = new Float32Array(samples(seconds))
  let [low, band] = [0, 0]
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE
    // Filtro de variable de estado: no se rompe aunque el tono cambie deprisa.
    const g = Math.tan((Math.PI * Math.min(freq(t), RATE * 0.45)) / RATE)
    const k = 1 / q
    const a = 1 / (1 + g * (g + k))
    const v = luck.noise() - low
    const b = a * band + g * a * v
    const l = low + g * a * band + g * g * a * v
    band = 2 * b - band
    low = 2 * l - low
    out[i] = b * k * level(t)
  }
  return out
}

/** Un tono que puede subir y bajar. `rich` añade armónicos: 0 es un silbido puro. */
export function whistle(seconds: number, freq: Curve, level: Curve, rich = 0): Signal {
  const out = new Float32Array(samples(seconds))
  let phase = 0
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE
    phase += (TAU * freq(t)) / RATE
    out[i] = (Math.sin(phase) + rich * (0.6 * Math.sin(2 * phase) + 0.4 * Math.sin(3 * phase) + 0.22 * Math.sin(4 * phase))) * level(t)
  }
  return out
}

/** Va juntando sonidos, cada uno en su momento. */
export class Mix {
  readonly out: Signal
  constructor(seconds: number) {
    this.out = new Float32Array(samples(seconds))
  }

  add(sound: Signal, at = 0, gain = 1): this {
    const from = Math.round(at * RATE)
    const end = Math.min(sound.length, this.out.length - from)
    for (let i = Math.max(0, -from); i < end; i++) this.out[from + i]! += sound[i]! * gain
    return this
  }

  /** Reparte sonidos sueltos al azar. `rate` es cuántos hay por segundo en cada momento. */
  scatter(luck: Chance, from: number, to: number, rate: Curve, make: (t: number) => Signal, gain: Curve = () => 1): this {
    let t = from
    while (t < to) {
      // Los huecos entre uno y otro son como los de las gotas de lluvia: ninguno depende del anterior.
      t += -Math.log(1 - luck.range(0, 0.999)) / Math.max(0.01, rate(t - from))
      if (t < to) this.add(make(t - from), t, gain(t - from) * luck.range(0.35, 1))
    }
    return this
  }

  through(...stages: Filter[]): this {
    filter(this.out, ...stages)
    return this
  }
}

/** Lo fuerte que se oye un ruido en su mejor momento, en decibelios. Un golpe dura tan poco que la medida de la música no sirve. */
export function punch(signal: Signal): number {
  const heard = filter(signal.slice(), treble(1500, 4), highpass(38, 0.5))
  const window = samples(0.08)
  let [sum, most] = [0, 0]
  for (let i = 0; i < heard.length; i++) {
    sum += heard[i]! ** 2 - (i >= window ? heard[i - window]! ** 2 : 0)
    most = Math.max(most, sum)
  }
  return 10 * Math.log10(most / window + 1e-12)
}

/** Volumen al que quedan todos, y el pico más alto. */
export const LOUD = -15
const CEILING = 10 ** (-1 / 20)

/**
 * Deja un ruido igual de fuerte que los demás: así, los volúmenes de `sonidos.json` se pueden
 * comparar. Los golpes secos tienen picos muy altos: se redondean un poco, como hace una cinta.
 */
export function level(signal: Signal): Signal {
  // Quita el silencio de los lados y evita chasquidos.
  const peak = signal.reduce((most, value) => Math.max(most, Math.abs(value)), 0)
  if (!(peak > 0)) throw new Error('No suena nada')
  let end = signal.length
  while (end > 1 && Math.abs(signal[end - 1]!) < peak * 0.0012) end--
  const out = signal.slice(0, end)
  const [rise, sink] = [samples(0.0008), Math.min(samples(0.02), end >> 1)]
  for (let i = 0; i < end; i++) out[i]! *= Math.min(1, (i + 1) / rise, (end - i) / sink)
  // Aprieta poco a poco hasta llegar al volumen: con cuatro vueltas basta.
  let gain = 10 ** ((LOUD - punch(out)) / 20)
  const squeeze = (drive: number) => out.map((value) => CEILING * Math.tanh((value * drive) / CEILING))
  for (let k = 0; k < 4; k++) gain *= 10 ** (Math.min(6, LOUD - punch(squeeze(gain))) / 20)
  // Más allá se notaría sucio: se queda algo más bajo.
  const limit = (CEILING / peak) * 2.8
  return squeeze(Math.min(gain, limit))
}

/** Los instrumentos: cuerdas que se pulsan y todo lo que se sopla, se frota o se canta. */
import { bandpass, filter, lowpass, RATE, samples, TAU, type Chance, type Signal } from './sound.ts'

export const hertz = (pitch: number): number => 440 * 2 ** ((pitch - 69) / 12)

// --- Cuerda pulsada ---

export interface PluckSound {
  /** Segundos que tarda en apagarse una cuerda de 220 Hz. */
  decay: number
  /** Lo que se come los agudos en cada vuelta: 0 es metal y 0.5, tripa. */
  dull: number
  /** Dónde se pulsa, en partes de la cuerda. */
  pick: number
  /** Hasta qué altura tiene chispa el golpe, en hercios. */
  snap: number
  /** Cuerdas de dos en dos: lo que desafina una de otra, en centésimas de semitono. */
  course?: number
  /** Resonancias de la caja: altura, estrechez y fuerza. */
  body: readonly (readonly [freq: number, q: number, gain: number])[]
}

/** Una cuerda, con el método de Karplus y Strong: un golpe de ruido que da vueltas y se va apagando. */
function string(freq: number, seconds: number, force: number, { decay, dull, pick, snap }: PluckSound, { noise }: Chance): Signal {
  const out = new Float32Array(samples(seconds))
  const delay = RATE / freq - dull
  const whole = Math.floor(delay - 0.2)
  const fraction = delay - whole
  const c = (1 - fraction) / (1 + fraction)
  const keep = 10 ** (-3 / (freq * decay * Math.sqrt(220 / freq)))
  const burst = filter(Float32Array.from({ length: whole }, noise), lowpass(Math.max(freq * 1.5, snap * (0.35 + 0.65 * force))))
  // Donde se pulsa la cuerda hay armónicos que no suenan.
  const gap = Math.max(1, Math.round(pick * whole))
  const line = burst.map((value, i) => value - burst[(i + whole - gap) % whole]!)
  const mean = line.reduce((a, b) => a + b, 0) / whole
  const peak = line.reduce((a, b) => Math.max(a, Math.abs(b - mean)), 1e-9)
  for (let i = 0; i < whole; i++) line[i] = (line[i]! - mean) / peak
  let [index, last, before, after] = [0, 0, 0, 0]
  for (let i = 0; i < out.length; i++) {
    const x = line[index]!
    const y = keep * ((1 - dull) * x + dull * last)
    last = x
    // Lo que falta para la afinación exacta, menos de una muestra.
    const z = c * y + before - c * after
    before = y
    after = z
    line[index] = z
    index = index + 1 === whole ? 0 : index + 1
    out[i] = x
  }
  return out
}

/** Una nota pulsada. Sigue sonando después de soltarla, hasta apagarse o hasta que pasan `seconds`. */
export function pluck(sound: PluckSound, pitch: number, seconds: number, force: number, luck: Chance): Signal {
  const freq = hertz(pitch) * 2 ** (luck.range(-2, 2) / 1200)
  const out = string(freq, seconds, force, sound, luck)
  if (sound.course) {
    const other = string(freq * 2 ** (sound.course / 1200), seconds, force, sound, luck)
    const late = samples(luck.range(0.004, 0.011))
    for (let i = late; i < out.length; i++) out[i] = (out[i]! + other[i - late]! * 0.85) * 0.6
  }
  const wood = out.slice().fill(0)
  for (const [at, q, gain] of sound.body) {
    const part = filter(out.slice(), bandpass(at, q))
    for (let i = 0; i < out.length; i++) wood[i]! += part[i]! * gain
  }
  // Ni al empezar ni al acabar puede dar un chasquido.
  const [start, end] = [samples(0.0012), samples(0.09)]
  for (let i = 0; i < out.length; i++) out[i] = (out[i]! + wood[i]!) * force * Math.min(1, i / start, (out.length - i) / end)
  return out
}

// --- Notas largas ---

/** Muestras entre dos cálculos de la altura y la fuerza. */
const BLOCK = 64

/** Una nota ya puesta en segundos. */
export interface Sung {
  at: number
  length: number
  pitch: number
  force: number
  /** Nota muy corta que la adorna al entrar. */
  grace?: number
}

export interface VoiceSound {
  harmonics: number
  /** Fuerza de cada armónico, según su altura y lo fuerte que se toca (de 0 a 1). */
  spectrum(n: number, freq: number, level: number): number
  /** Segundos que tarda en entrar, en irse y en pasar de una nota a otra. */
  attack: number
  release: number
  glide: number
  /** Cuánto se corta entre dos notas: 0 es todo seguido y 1, cada una por su lado. */
  tongue: number
  /** Desde cuántos semitonos por debajo se llega a la primera nota. */
  scoop?: number
  /** Temblor: veces por segundo, centésimas de semitono y segundos que tarda en aparecer. */
  vibrato: readonly [rate: number, cents: number, delay: number]
  /** Aire que se oye con la nota, y siseo suelto. */
  breath?: number
  hiss?: number
  /** Cuántos suenan a la vez, y lo que desafinan entre ellos en centésimas. */
  voices?: number
  spread?: number
}

/** Resonancias de una boca, una caja o una campana: cada una, con su altura, su ancho y su fuerza. */
export const formants = (freq: number, peaks: readonly (readonly [at: number, width: number, gain: number])[]): number => peaks.reduce((sum, [at, width, gain]) => sum + gain / (1 + ((freq - at) / width) ** 2), 0)

/** Una frase entera, sin levantar el arco ni la boca. Empieza en el segundo 0 de la primera nota. */
export function sing(sound: VoiceSound, notes: readonly Sung[], luck: Chance): Signal {
  const start = notes[0]!.at
  const last = notes.at(-1)!
  const end = last.at + last.length - start
  const out = new Float32Array(samples(end + sound.release * 5))
  const { voices = 1, spread = 0 } = sound
  for (let v = 0; v < voices; v++) one(sound, notes, start, end, out, voices > 1 ? luck.range(-spread, spread) : 0, voices > 1 ? luck.range(0, 0.035) : 0, luck)
  const gain = 1 / Math.sqrt(voices)
  for (let i = 0; i < out.length; i++) out[i]! *= gain
  return out
}

function one(sound: VoiceSound, notes: readonly Sung[], start: number, end: number, out: Signal, cents: number, late: number, luck: Chance): void {
  const { harmonics, spectrum, attack, release, glide, tongue, scoop = 0, vibrato, breath = 0, hiss = 0 } = sound
  const [rate, depth, delay] = [luck.around(vibrato[0], 0.08), luck.around(vibrato[1], 0.15), vibrato[2]]
  const step = BLOCK / RATE
  const blocks = Math.ceil(out.length / BLOCK)
  const top = Math.min(harmonics, Math.floor((RATE * 0.42) / hertz(Math.max(...notes.map(({ pitch }) => pitch)))))
  let k = 0
  let pitch = notes[0]!.pitch - scoop
  let [drift, wander, shake, phase] = [0, 0, luck.range(0, TAU), luck.range(0, TAU)]
  let level = 0
  let now = new Float64Array(top + 1)
  let next = new Float64Array(top + 1)
  let [freq, air, air2, high] = [hertz(pitch), 0, 0, 0]
  for (let b = 0; b < blocks; b++) {
    const t = b * step - late
    while (k + 1 < notes.length && t >= notes[k + 1]!.at - start) k++
    const note = notes[k]!
    const since = t - (note.at - start)
    // La altura: se resbala de una nota a otra, tiembla y nunca está quieta del todo.
    const aim = note.grace !== undefined && since < 0.075 ? note.grace : note.pitch
    pitch += (aim - pitch) * (1 - Math.exp(-step / glide))
    wander += (luck.noise() - wander) * 0.02
    drift += (wander * 26 - drift) * 0.05
    shake += TAU * rate * step
    const tremble = Math.min(1, Math.max(0, (since - delay) / 0.35)) * depth
    const target = hertz(pitch + (cents + drift + Math.sin(shake) * tremble) / 100)
    // La fuerza: entra, se hincha un poco en las largas, se corta entre notas y se va.
    const swell = note.length > 0.9 ? 0.86 + 0.14 * Math.sin((Math.PI * Math.min(1, Math.max(0, since / note.length))) ** 0.9) : 1
    const cut = k > 0 && since < 0.12 ? 1 - tongue * Math.exp(-((since / 0.028) ** 2)) : 1
    const wish = t < 0 ? 0 : t < end ? note.force * swell * cut : 0
    level += (wish - level) * (1 - Math.exp(-step / (wish > level ? attack : t < end ? 0.03 : release)))
    ;[now, next] = [next, now]
    for (let n = 1; n <= top; n++) next[n] = level * spectrum(n, target * n, level)
    if (level < 1e-5 && t > end) break
    const from = b * BLOCK
    const until = Math.min(BLOCK, out.length - from)
    for (let i = 0; i < until; i++) {
      const mix = i / BLOCK
      phase += (TAU * (freq + (target - freq) * mix)) / RATE
      // Cada armónico sale del anterior con una multiplicación.
      const twice = 2 * Math.cos(phase)
      let [before, value, sum] = [0, Math.sin(phase), 0]
      const tone = value
      for (let n = 1; n <= top; n++) {
        sum += value * (now[n]! + (next[n]! - now[n]!) * mix)
        const after = twice * value - before
        before = value
        value = after
      }
      if (breath || hiss) {
        const raw = luck.noise()
        air += (raw - air) * 0.035
        air2 += (air - air2) * 0.035
        high += (raw - high) * 0.35
        // El soplo suena alrededor de la misma nota; el siseo, muy arriba.
        sum += level * (breath * air2 * 9 * (tone + tone * twice * 0.5) + hiss * (raw - high))
      }
      out[from + i]! += sum
    }
    freq = target
    if (phase > 1e4) phase %= TAU
  }
}

/** Un grupo de voces graves que cantan «oh» sin abrir mucho la boca. */
export const CHOIR: VoiceSound = {
  harmonics: 26,
  spectrum: (n, freq, level) => (n ** -0.65 / (1 + (freq / (1500 + 2400 * level)) ** 2.6)) * (0.07 + formants(freq, [[440, 110, 1], [840, 160, 0.7], [2550, 380, 0.3], [3300, 450, 0.18]])),
  attack: 0.11,
  release: 0.2,
  glide: 0.045,
  tongue: 0.2,
  scoop: 0.8,
  vibrato: [5, 16, 0.4],
  breath: 0.05,
  hiss: 0.03,
  voices: 6,
  spread: 13,
}

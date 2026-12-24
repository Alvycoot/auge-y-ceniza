/** La banda: coloca cada instrumento en el tiempo, en el espacio y a su volumen, y lo mezcla todo. */
import { strike, type DrumSound } from './drums.ts'
import { pluck, sing, type PluckSound, type VoiceSound } from './instruments.ts'
import { beatsOf, phrases, type Note } from './score.ts'
import { bell, chance, echo, filter, highpass, loudness, lowpass, RATE, samples, scale, silence, treble, type Chance, type Filter, type Room, type Signal, type Stereo } from './sound.ts'

/** Volumen al que queda la pieza entera, en LUFS, y el pico más alto. Va de fondo: tiene que dejar oír lo demás. */
const LEVEL = -18
const CEILING = 10 ** (-1.5 / 20)

export interface Piece {
  /** Negras por minuto (o corcheas con puntillo, si el compás va de tres en tres), tiempos por compás y compases. */
  tempo: number
  beats: number
  bars: number
  room: Room
  /** Segundos que se dejan al final para que se apague. */
  tail: number
  compose(band: Band): void
}

/** Pone un sonido en su sitio. `pan` va de -1, a la izquierda, a 1, a la derecha. */
type Put = (sound: Signal, seconds: number, pan: number, gain?: number) => void

export interface Part {
  /** Compás en el que empieza. */
  bar: number
  pan?: number
  force?: number
}

/** Lo fuerte que se oye una pista cuando suena, en LUFS, y cuánto eco lleva. */
export interface Place {
  loud: number
  room: number
  eq?: readonly Filter[]
}

export class Band {
  readonly luck: Chance
  /** Lo que va midiendo cada pista, para revisarlo. */
  readonly report: { name: string; loud: number; peak: number }[] = []
  private readonly dry: Stereo
  private readonly wet: Stereo
  private readonly piece: Piece
  private readonly beat: number

  constructor(piece: Piece, seed: string) {
    this.piece = piece
    this.luck = chance(seed)
    this.beat = 60 / piece.tempo
    const length = samples(this.seconds(piece.bars * piece.beats) + piece.tail)
    this.dry = silence(length)
    this.wet = silence(length)
  }

  /** De tiempos a segundos. Los dos últimos compases se van frenando. */
  seconds(at: number): number {
    const { bars, beats } = this.piece
    const over = Math.max(0, at - (bars - 2) * beats)
    return (at + (over * over * 0.32) / (4 * beats)) * this.beat
  }

  /** Añade una pista: `play` coloca sus sonidos y luego se ajusta todo junto al volumen pedido. */
  track(name: string, { loud, room, eq = [] }: Place, play: (put: Put) => void): void {
    const own = silence(this.dry[0].length)
    play((sound, seconds, pan, gain = 1) => {
      const from = Math.max(0, Math.round(seconds * RATE))
      const angle = ((Math.max(-1, Math.min(1, pan)) + 1) * Math.PI) / 4
      const sides = [Math.cos(angle) * gain, Math.sin(angle) * gain]
      const end = Math.min(sound.length, own[0].length - from)
      for (const [side, signal] of own.entries()) for (let i = 0; i < end; i++) signal[from + i]! += sound[i]! * sides[side]!
    })
    for (const signal of own) filter(signal, ...eq)
    const before = loudness(own)
    if (!Number.isFinite(before)) throw new Error(`La pista ${name} no suena`)
    scale(own, 10 ** ((loud - before) / 20))
    let peak = 0
    for (const [side, signal] of own.entries()) {
      for (let i = 0; i < signal.length; i++) {
        this.dry[side]![i]! += signal[i]!
        this.wet[side]![i]! += signal[i]! * room
        peak = Math.max(peak, Math.abs(signal[i]!))
      }
    }
    this.report.push({ name, loud, peak })
  }

  /** Toca o canta una melodía, frase a frase y con su dibujo: crece hasta la mitad y se recoge al final. */
  sing(put: Put, sound: VoiceSound, notes: readonly Note[], { bar, pan = 0, force = 1 }: Part): void {
    const origin = bar * this.piece.beats
    for (const phrase of phrases(notes)) {
      const nudge = this.luck.range(-0.006, 0.01)
      const sung = phrase.map(({ at, length, pitch, grace, force: own }, k) => {
        const [from, to] = [this.seconds(origin + at), this.seconds(origin + at + length)]
        const arch = 0.86 + 0.14 * Math.sin((Math.PI * (k + 0.5)) / phrase.length)
        return { at: from, length: to - from, pitch, force: Math.min(1, own * force * arch), ...(grace === undefined ? {} : { grace }) }
      })
      put(sing(sound, sung, this.luck), sung[0]!.at + nudge, pan)
    }
  }

  /** Pulsa una melodía o unos acordes rotos. Las cuerdas graves quedan a un lado y las agudas al otro. */
  pluck(put: Put, sound: PluckSound, notes: readonly Note[], { bar, pan = 0, force = 1 }: Part, { ring = 1.4, width = 0.25 } = {}): void {
    const origin = bar * this.piece.beats
    for (const { at, length, pitch, grace, force: own } of notes) {
      const from = this.seconds(origin + at) + this.luck.range(-0.005, 0.007)
      const lasts = this.seconds(origin + at + length) - from + ring
      const side = pan + ((pitch - 62) / 18) * width
      const strength = Math.min(1, this.luck.around(own * force, 0.08))
      if (grace !== undefined) put(pluck(sound, grace, 0.25, strength * 0.6, this.luck), from, side)
      put(pluck(sound, pitch, lasts, strength, this.luck), from + (grace === undefined ? 0 : 0.07), side)
    }
  }

  /** Repite un compás de golpes durante unos cuantos. Con varios dibujos, se van turnando. */
  drum(put: Put, sound: DrumSound, patterns: string | readonly string[], { bar, bars, pan = 0, force = 1 }: Part & { bars: number }): void {
    const list = typeof patterns === 'string' ? [patterns] : patterns
    const { beats } = this.piece
    for (let k = 0; k < bars; k++) {
      for (const { at, force: own } of beatsOf(list[k % list.length]!, beats)) {
        const strength = Math.min(1, this.luck.around(own * force, 0.1))
        put(strike(sound, strength, this.luck), this.seconds((bar + k) * beats + at) + this.luck.range(-0.004, 0.006), pan)
      }
    }
  }

  /** Junta todo, le pone el eco del sitio y lo deja a un volumen parejo. */
  finish(): Stereo {
    const wet = echo(this.wet, this.piece.room)
    const all = this.dry
    for (const [side, signal] of all.entries()) {
      for (let i = 0; i < signal.length; i++) signal[i]! += wet[side]![i]!
      // Fuera los retumbos; un poco menos de barro y algo más de aire.
      filter(signal, highpass(34), bell(280, 0.8, -1.5), treble(4200, 3), lowpass(16500))
    }
    scale(all, 10 ** ((LEVEL - loudness(all)) / 20))
    press(all)
    scale(all, 10 ** ((LEVEL - loudness(all)) / 20))
    limit(all)
    fade(all)
    return all
  }
}

/** Acerca lo fuerte a lo flojo, despacio, para que no haya que andar con el volumen. */
function press([left, right]: Stereo): void {
  const threshold = 10 ** ((LEVEL + 3) / 10)
  const [quick, slow] = [Math.exp(-1 / (0.03 * RATE)), Math.exp(-1 / (0.35 * RATE))]
  let [power, gain] = [0, 1]
  for (let i = 0; i < left.length; i++) {
    power += ((left[i]! ** 2 + right[i]! ** 2) / 2 - power) * 0.0006
    // Por encima del listón, cada decibelio se queda en algo más de medio.
    const wish = power > threshold ? (threshold / power) ** 0.22 : 1
    gain = wish + (gain - wish) * (wish < gain ? quick : slow)
    left[i]! *= gain
    right[i]! *= gain
  }
}

/** Baja el volumen justo antes de cada pico para que nada se rompa. */
function limit([left, right]: Stereo): void {
  const ahead = samples(0.005)
  const need = new Float32Array(left.length + ahead).fill(1)
  for (let i = 0; i < left.length; i++) {
    const peak = Math.max(Math.abs(left[i]!), Math.abs(right[i]!))
    if (peak > CEILING) for (let k = Math.max(0, i - ahead); k <= i; k++) need[k] = Math.min(need[k]!, CEILING / peak)
  }
  const [down, up] = [Math.exp(-1 / (0.0012 * RATE)), Math.exp(-1 / (0.09 * RATE))]
  let gain = 1
  for (let i = 0; i < left.length; i++) {
    gain = need[i]! + (gain - need[i]!) * (need[i]! < gain ? down : up)
    left[i] = Math.max(-CEILING, Math.min(CEILING, left[i]! * gain))
    right[i] = Math.max(-CEILING, Math.min(CEILING, right[i]! * gain))
  }
}

/** Entra y sale de la nada. */
function fade(all: Stereo): void {
  const [start, end] = [samples(0.02), samples(2.5)]
  for (const signal of all) {
    for (let i = 0; i < start; i++) signal[i]! *= i / start
    for (let i = 0; i < end; i++) signal[signal.length - 1 - i]! *= (i / end) ** 1.5
  }
}

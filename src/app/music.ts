import { Howl } from 'howler'
import type { CivId } from '../sim/civs.ts'

/** Volumen de la música y de los efectos, de 0 a 100, y si se ha callado del todo. */
export interface Sound {
  musica: number
  efectos: number
  silencio: boolean
}

/** Convierte lo guardado en unos ajustes válidos. */
export function normalizeSound(raw: unknown): Sound {
  const { musica, efectos, silencio } = (raw ?? {}) as Partial<Record<keyof Sound, unknown>>
  const volume = (value: unknown, usual: number) => (typeof value === 'number' && Number.isFinite(value) ? Math.min(100, Math.max(0, Math.round(value))) : usual)
  return { musica: volume(musica, 60), efectos: volume(efectos, 80), silencio: silencio === true }
}

/** Milisegundos que tarda la música en entrar y en irse, y descanso antes de repetirla. */
const FADE_IN = 1800
const FADE_OUT = 900
const REST = 20_000
/** A cuánto baja mientras suena algo más importante, y lo que tarda. */
const HUSHED = 0.22
const HUSH_IN = 350

/** Una pieza abierta: lo que se usa de Howler. */
export interface Track {
  play(): unknown
  pause(): unknown
  volume(volume: number): unknown
  fade(from: number, to: number, ms: number): unknown
  unload(): unknown
}

/** Va sonando mientras se descarga, sin esperar a tenerla entera. */
function open(civ: CivId, onEnd: () => void, onFail: () => void): Track {
  const howl: Howl = new Howl({
    src: `${import.meta.env.BASE_URL}assets/musica-${civ}.mp3`,
    html5: true,
    volume: 0,
    onend: onEnd,
    onloaderror: onFail,
    // El navegador no deja sonar nada hasta el primer clic: entonces se vuelve a intentar.
    onplayerror: () => howl.once('unlock', () => howl.play()),
  })
  return howl
}

/** La música de fondo. Cada civilización tiene su pieza, hecha con `npm run musica`. */
export class Music {
  /** La pieza que suena, o la que descansa antes de repetirse. */
  civ: CivId | null = null
  private track: Track | null = null
  /** Si está sonando de verdad, y si al acabar vuelve a empezar. */
  private running = false
  private again = false
  private hidden = false
  private rest: ReturnType<typeof setTimeout> | undefined
  private hushed: ReturnType<typeof setTimeout> | undefined
  private sound: Sound = normalizeSound(null)
  private readonly make: typeof open
  private readonly listeners = new Set<() => void>()

  constructor(make = open) {
    this.make = make
  }

  /** Pone la pieza de una civilización. Con `again`, se repite hasta que se quite. */
  play(civ: CivId, again: boolean): void {
    this.again = again
    if (civ === this.civ) return
    this.drop()
    this.civ = civ
    this.track = this.make(civ, () => this.ended(), () => this.stop())
    this.sync()
    this.announce()
  }

  stop(): void {
    if (!this.civ) return
    this.drop()
    this.announce()
  }

  setSound(sound: Sound): void {
    this.sound = sound
    if (this.running) this.track?.volume(this.gain)
    this.sync()
  }

  /** Con el juego tapado o en otra pestaña, la música espera. */
  setHidden(hidden: boolean): void {
    this.hidden = hidden
    this.sync()
  }

  /** Se aparta durante unos milisegundos, para que se oiga bien otra cosa. */
  hush(ms: number): void {
    const { track } = this
    if (!track || !this.running) return
    clearTimeout(this.hushed)
    track.fade(this.gain, this.gain * HUSHED, HUSH_IN)
    this.hushed = setTimeout(() => {
      if (this.track === track && this.running) track.fade(this.gain * HUSHED, this.gain, FADE_IN)
    }, ms)
  }

  /** Avisa cuando empieza o deja de sonar una pieza. */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private announce(): void {
    for (const listener of this.listeners) listener()
  }

  /** El oído nota más los cambios cuando se oye poco: por eso el volumen va al cuadrado. */
  private get gain(): number {
    return this.sound.silencio ? 0 : (this.sound.musica / 100) ** 2
  }

  /** Arranca o para la pieza según haga falta. */
  private sync(): void {
    const wanted = this.track !== null && this.rest === undefined && !this.hidden && this.gain > 0
    if (wanted === this.running) return
    this.running = wanted
    if (!wanted) return void this.track?.pause()
    this.track!.play()
    this.track!.fade(0, this.gain, FADE_IN)
  }

  private ended(): void {
    if (!this.again) return this.stop()
    this.running = false
    this.rest = setTimeout(() => {
      this.rest = undefined
      this.sync()
    }, REST)
  }

  /** Quita la pieza, apagándola poco a poco si se estaba oyendo. */
  private drop(): void {
    clearTimeout(this.rest)
    this.rest = undefined
    const { track, running } = this
    this.track = this.civ = null
    this.running = false
    if (!track) return
    if (running) track.fade(this.gain, 0, FADE_OUT)
    setTimeout(() => track.unload(), running ? FADE_OUT + 100 : 0)
  }
}

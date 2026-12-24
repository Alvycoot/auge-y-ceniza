import { Howl, Howler } from 'howler'
import cortes from '../data/cortes.json' with { type: 'json' }
import sonidos from '../data/sonidos.json' with { type: 'json' }
import { clamp } from '../sim/maths.ts'
import { createRng } from '../sim/random.ts'
import { normalizeSound, type Sound } from './music.ts'

export type SoundName = keyof typeof sonidos.tipos

interface Kind {
  /** De 0 a 1. */
  volumen: number
  /** Milisegundos que pasan como poco entre dos, y cuántos caben a la vez. */
  descanso: number
  juntos: number
  /** Lleva notas: siempre sale igual de agudo. */
  afinado?: boolean
}

/** Cómo se oye uno: lo fuerte que suena, de 0 a 1; hacia qué lado, de -1 a 1, y lo agudo que sale. */
export interface Voice {
  volume: number
  pan: number
  rate: number
}

/** Lo que hace sonar de verdad los trozos del archivo. */
export interface Speaker {
  /** ¿Se puede oír ya algo? El navegador no deja hasta el primer clic. */
  readonly ready: boolean
  play(name: SoundName, take: number, voice: Voice): void
}

/** Desde dónde se escucha: el punto del suelo al que mira la cámara y lo lejos que está. */
export interface Ear {
  readonly x: number
  readonly z: number
  readonly distance: number
}

/** Ruidos del mapa que se oyen a la vez como mucho. Los avisos y los clics siempre entran. */
const MOST = 18
/** Casillas a las que un ruido se oye entero: más allá, cada vez menos. */
const NEAR = 14
/** Lo que cuenta la altura de la cámara, y hasta dónde se oye, en veces su distancia. */
const HEIGHT = 0.55
const REACH = 0.95
/** Lo que llega a apartarse hacia un lado lo que pasa en el borde de la pantalla. */
const SIDE = 0.7
/** Cada vez sale algo más agudo o más grave, para que no canse. */
const DETUNE = 0.06

/** Todos van en un solo archivo, y de cada uno se sabe dónde empieza y cuánto dura. */
function open(): Speaker {
  const sprite = Object.fromEntries(Object.entries(cortes).flatMap(([name, cuts]) => cuts.map(([start, length], take) => [`${name}-${take}`, [start, length] as [number, number]])))
  // Si se apagara solo tras un rato en silencio, el siguiente golpe llegaría tarde.
  Howler.autoSuspend = false
  const howl = new Howl({ src: `${import.meta.env.BASE_URL}assets/sonidos.mp3`, sprite, volume: 0, pool: 2 * MOST })
  return {
    get ready() {
      return howl.state() === 'loaded' && Howler.ctx?.state === 'running'
    },
    play(name, take, { volume, pan, rate }) {
      const id = howl.play(`${name}-${take}`)
      // El lado va primero: al cambiarlo, Howler vuelve a empezar el sonido.
      if (pan) howl.stereo(pan, id)
      howl.rate(rate, id)
      howl.volume(volume, id)
    },
  }
}

/**
 * Los ruidos del juego, hechos con `npm run sonidos`. Se encarga de que no se amontonen: de cada
 * uno se sabe lo fuerte que suena, el descanso entre dos y cuántos caben a la vez (`sonidos.json`).
 */
export class Sounds {
  /** Desde dónde se escucha el mapa, o `null` si no hay ninguno. */
  ear: Ear | null = null
  private sound: Sound = normalizeSound(null)
  private readonly speaker: Speaker
  private readonly now: () => number
  private readonly rng = createRng('sonidos')
  /** Los que están sonando y cuándo acaban, y cuándo empezó el último de cada uno. */
  private voices: { name: SoundName; until: number; world: boolean }[] = []
  private readonly last = new Map<SoundName, number>()
  /** Lo que ha pasado en el mapa desde el último fotograma: de cada ruido, el que más se oye. */
  private readonly heard = new Map<SoundName, { volume: number; pan: number; rate: number }>()

  constructor(make = open, now = () => performance.now()) {
    this.speaker = make()
    this.now = now
  }

  setSound(sound: Sound): void {
    this.sound = sound
  }

  /** El oído nota más los cambios cuando se oye poco: por eso el volumen va al cuadrado. */
  private get gain(): number {
    return this.sound.silencio ? 0 : (this.sound.efectos / 100) ** 2
  }

  /** Un sonido que no viene de ningún sitio del mapa: avisos, clics y lo que se oye de fondo. */
  cue(name: SoundName, volume = 1, pan = 0): void {
    this.emit(name, { volume, pan, rate: 1 }, false)
  }

  /** Algo que pasa en un punto del mapa. Se oye en el siguiente `flush`, si no está demasiado lejos. */
  noise(name: SoundName, x: number, z: number, volume = 1, rate = 1): void {
    if (!this.ear) return
    const { x: earX, z: earZ, distance } = this.ear
    const [dx, dz] = [x - earX, z - earZ]
    if (Math.max(Math.abs(dx), Math.abs(dz)) > distance * REACH) return
    const loud = volume * Math.min(1, NEAR / Math.hypot(dx, dz, distance * HEIGHT)) ** 0.9
    if (loud > (this.heard.get(name)?.volume ?? 0)) this.heard.set(name, { volume: loud, pan: clamp(dx / (distance * 0.5), -1, 1) * SIDE, rate })
  }

  /** Suelta lo que ha pasado en el mapa. Se llama una vez por fotograma. */
  flush(): void {
    for (const [name, voice] of this.heard) this.emit(name, voice, true)
    this.heard.clear()
  }

  private emit(name: SoundName, { volume, pan, rate }: Voice, world: boolean): void {
    const { gain, speaker } = this
    if (gain === 0 || !speaker.ready) return
    const { volumen, descanso, juntos, afinado }: Kind = sonidos.tipos[name]
    const now = this.now()
    if (now - (this.last.get(name) ?? -Infinity) < descanso) return
    this.voices = this.voices.filter(({ until }) => until > now)
    if (this.voices.filter((voice) => voice.name === name).length >= juntos) return
    if (world && this.voices.filter((voice) => voice.world).length >= MOST) return
    const cuts = cortes[name]
    const take = this.rng.int(0, cuts.length - 1)
    // Lo que lleva notas no se desafina.
    const speed = afinado ? rate : rate * this.rng.range(1 - DETUNE, 1 + DETUNE)
    this.last.set(name, now)
    this.voices.push({ name, until: now + cuts[take]![1]! / speed, world })
    speaker.play(name, take, { volume: clamp(volume * volumen * gain, 0, 1), pan, rate: speed })
  }
}

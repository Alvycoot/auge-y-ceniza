import { version } from '../../package.json'
import type { Difficulty } from '../sim/ai/levels.ts'
import type { MapSettings } from '../sim/map/types.ts'
import { MISSIONS, type MissionId } from '../sim/missions/mission.ts'
import type { Match, SavedMatch } from './match.ts'
import type { Side } from './sides.ts'

/** Hay que subirlo cuando las partidas de la versión anterior del juego ya no se puedan seguir. */
export const FORMAT = 1
/** Partidas que se guardan solas y se conservan: al guardarse otra más, se borra la más vieja. */
export const KEPT = 5
/** Milisegundos entre dos guardados automáticos. */
export const EVERY = 60_000
/** Milisegundos que se espera a que lleguen las rutas pedidas. Si tardan más, se guarda igual y se vuelven a pedir al abrirla. */
const PATIENCE = 1000
/** Milisegundos que se espera a la foto. No es imprescindible: si tarda más, se guarda con la anterior. */
const PHOTO_LIMIT = 1500

/** Lo que se enseña de una partida guardada sin tener que abrirla. */
export interface Card {
  id: string
  /** ¿Se guardó sola? */
  auto: boolean
  /** Con qué formato y qué versión del juego se guardó, y cuándo. */
  format: number
  version: string
  date: number
  settings: MapSettings
  /** Huella del mapa: si al rehacerlo sale otra, la partida no se puede seguir. */
  fingerprint: string
  sides: readonly Side[]
  difficulty: Difficulty
  /** La misión que es, si es una, y la versión de su guion. */
  mission?: { id: MissionId; version: number }
  /** Segundos de partida y edad en la que estaba quien juega. */
  seconds: number
  age: number
  photo: Blob | null
}

/** La partida entera y hacia dónde miraba la cámara. */
export interface SavedGame {
  match: SavedMatch
  camera: Spot
}
interface Spot {
  x: number
  z: number
  distance: number
}

/** Donde se guardan las partidas: en el juego, el navegador; en las pruebas, la memoria. */
export interface Shelf {
  list(): Promise<Card[]>
  read(id: string): Promise<SavedGame | undefined>
  write(card: Card, game: SavedGame): Promise<void>
  remove(ids: readonly string[]): Promise<void>
}

/** ¿Se guardó con una versión del juego, y de su misión, que sigue valiendo? */
export const canOpen = ({ format, mission }: Pick<Card, 'format' | 'mission'>): boolean => format === FORMAT && (!mission || MISSIONS[mission.id]?.version === mission.version)

/** Qué ha pasado al guardar o al leer, en cristiano. */
export function troubleText(error: unknown): string {
  if (error instanceof Error && error.name === 'QuotaExceededError') return 'No queda sitio en el navegador: borra alguna partida guardada'
  return 'Este navegador no deja guardar partidas'
}

/** La lista de partidas guardadas. */
export class Saves {
  /** De la más nueva a la más vieja, o `null` hasta que se han leído. */
  cards: readonly Card[] | null = null
  /** Por qué no se ha podido guardar o leer la última vez, o `null` si ha ido bien. */
  trouble: string | null = null
  private readonly shelf: Shelf
  private readonly listeners = new Set<() => void>()

  constructor(shelf: Shelf) {
    this.shelf = shelf
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private set(cards: readonly Card[], trouble: string | null = null): void {
    this.cards = cards.toSorted((a, b) => b.date - a.date)
    this.trouble = trouble
    for (const listener of this.listeners) listener()
  }

  /** Hace algo en el almacén. Si falla lo apunta, y quien lo ha pedido también se entera. */
  private async attempt<T>(what: () => Promise<T>): Promise<T> {
    try {
      return await what()
    } catch (error) {
      this.set(this.cards ?? [], troubleText(error))
      throw error
    }
  }

  /** Vuelve a leer la lista: puede haber cambiado en otra pestaña. No falla nunca. */
  async refresh(): Promise<void> {
    await this.attempt(async () => this.set(await this.shelf.list())).catch(() => {})
  }

  async keep(card: Card, game: SavedGame): Promise<void> {
    await this.attempt(async () => {
      await this.shelf.write(card, game)
      // Si aún no se ha leído la lista, se lee ahora: sin ella no se sabría cuáles sobran.
      const cards = [card, ...(this.cards ?? (await this.shelf.list())).filter(({ id }) => id !== card.id)]
      const old = cards.filter(({ auto }) => auto).toSorted((a, b) => b.date - a.date).slice(KEPT)
      if (old.length > 0) await this.shelf.remove(old.map(({ id }) => id))
      this.set(cards.filter((one) => !old.includes(one)))
    })
  }

  read(id: string): Promise<SavedGame | undefined> {
    return this.attempt(() => this.shelf.read(id))
  }

  async remove(id: string): Promise<void> {
    await this.attempt(async () => {
      await this.shelf.remove([id])
      this.set((this.cards ?? []).filter((card) => card.id !== id))
    })
  }
}

interface Wish {
  auto: boolean
  since: number
  done(): void
  fail(error: unknown): void
}

/** Lo que el guardián necesita saber de la pantalla. */
export interface Screen {
  /** Hacia dónde mira la cámara. */
  camera(): Spot
  /** Una foto de lo que se acaba de dibujar. */
  photo(): Promise<Blob | null>
}

/** Lo que se apunta en la ficha de una partida. */
export const cardOf = (match: Match): Omit<Card, 'id' | 'auto' | 'photo'> => {
  const { settings, report } = match.simulation.map
  const { sides, mission, seconds, me } = match
  return {
    format: FORMAT,
    version,
    date: Date.now(),
    settings,
    fingerprint: report.fingerprint,
    sides,
    difficulty: match.difficulty ?? 'normal',
    ...(mission && { mission: { id: mission.id, version: MISSIONS[mission.id].version } }),
    seconds,
    age: me.age,
  }
}

/** Guarda la partida en curso: sola cada cierto tiempo, y cuando se le pide. */
export class Keeper {
  private readonly saves: Saves
  private readonly screen: Screen
  private match: Match | null = null
  /** El hueco en el que se guarda sola esta partida. */
  private slot = ''
  private photo: Blob | null = null
  /** ¿Es el primer fotograma de esta partida? */
  private fresh = false
  /** Cuándo se guardó sola por última vez, en qué paso y con cuántas órdenes esperando. */
  private time = 0
  private tick = -1
  private queued = 0
  /** La ficha de la última copia automática. */
  private newest: Card | null = null
  private wishes: Wish[] = []
  /** ¿Se ha avisado ya de que esta partida no se puede guardar sola? */
  private warned = false
  private count = 0

  constructor(saves: Saves, screen: Screen) {
    this.saves = saves
    this.screen = screen
  }

  /** Empieza a cuidar de otra partida. Si se ha abierto una que se guardó sola, sigue en el mismo hueco. */
  follow(match: Match | null, card?: Card): void {
    this.match = match
    this.slot = card?.auto ? card.id : this.newId('auto')
    this.photo = card?.photo ?? null
    this.fresh = true
    // Una partida nueva se guarda en cuanto lleva algo que perder. Una abierta ya está guardada.
    this.time = card ? performance.now() : -Infinity
    this.tick = match?.tick ?? -1
    this.queued = match?.queued ?? 0
    this.warned = false
    // Lo que se pidiera para la anterior ya no se puede hacer.
    for (const { done } of this.wishes.splice(0)) done()
  }

  private newId(kind: 'auto' | 'mano'): string {
    return `${kind}-${Date.now().toString(36)}-${++this.count}`
  }

  /** Guarda en cuanto se pueda, que suele ser en el fotograma siguiente. */
  save(auto: boolean): Promise<void> {
    if (!this.match || this.match.outcome) return Promise.resolve()
    return new Promise((done, fail) => this.wishes.push({ auto, since: performance.now(), done, fail }))
  }

  /** Se llama justo después de dibujar cada fotograma: es cuando se puede hacer la foto. */
  update(now: number): void {
    const { match, wishes } = this
    if (!match) return
    if (match.outcome) return this.finish()
    // La primera foto da un tirón, porque pone en marcha su hilo. Si se hace nada más empezar, el telón lo tapa.
    if (this.fresh) this.screen.photo().catch(() => {})
    this.fresh = false
    // Cada minuto, y también al parar el juego: es lo que se suele hacer antes de irse, y hay cierres que no avisan.
    const due = match.pace === 0 || now - this.time > EVERY
    if (match.atStake && due && match.tick !== this.tick && wishes.length === 0) {
      this.time = now
      this.save(true).catch(() => {
        if (!this.warned) match.say(`La partida no se está guardando. ${this.saves.trouble}`, 'mal')
        this.warned = true
      })
    }
    if (wishes.length === 0 || (!match.settled && now - wishes[0]!.since < PATIENCE)) return
    const late = new Promise<null>((resolve) => setTimeout(() => resolve(null), PHOTO_LIMIT))
    const photo = Promise.race([this.screen.photo(), late]).catch(() => null)
    for (const { auto, done, fail } of wishes.splice(0)) this.write(auto, photo).then(done, fail)
  }

  private async write(auto: boolean, photo: Promise<Blob | null>): Promise<void> {
    const match = this.match!
    // La partida se copia ahora; la foto puede tardar un poco más.
    const { card, game } = this.pack(match, auto)
    card.photo = (await photo) ?? card.photo
    if (this.match === match) this.photo = card.photo
    // Mientras llegaba la foto puede haberse guardado algo más nuevo en el mismo hueco. Y si ha acabado, ya no hay nada que seguir.
    const old = auto && this.newest !== card && this.newest?.id === card.id
    if (!old && !match.outcome) await this.saves.keep(card, game)
  }

  private pack(match: Match, auto: boolean): { card: Card; game: SavedGame } {
    // Solo estos tres números: lo que da la pantalla puede llevar detrás el terreno entero, que no se puede guardar.
    const { x, z, distance } = this.screen.camera()
    const card: Card = { ...cardOf(match), id: auto ? this.slot : this.newId('mano'), auto, photo: this.photo }
    if (auto) {
      this.time = performance.now()
      this.tick = match.tick
      this.queued = match.queued
      this.newest = card
    }
    return { card, game: { match: match.save(), camera: { x, z, distance } } }
  }

  /** La página se va o se tapa: se guarda ya, con la última foto que haya. */
  rescue(): void {
    const { match } = this
    if (!match?.atStake || (match.tick === this.tick && match.queued === this.queued)) return
    const { card, game } = this.pack(match, true)
    this.saves.keep(card, game).catch(() => {})
  }

  /** La partida ha acabado: no tiene sentido ofrecer seguirla. */
  private finish(): void {
    const { slot } = this
    this.follow(null)
    this.saves.remove(slot).catch(() => {})
  }
}

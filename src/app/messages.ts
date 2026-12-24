import recursos from '../data/recursos.json' with { type: 'json' }
import type { Refusal } from '../sim/economy/economy.ts'
import type { SiteProblem } from '../sim/economy/placement.ts'
import { AGES, BUILDINGS, isWalkable, type Bag } from '../sim/economy/rules.ts'
import { missing, type Player } from '../sim/economy/treasury.ts'
import type { GameEvent } from '../sim/events.ts'
import { RESOURCES } from '../sim/map/types.ts'

/** Aviso corto en pantalla. */
export interface Message {
  id: number
  text: string
  /** `mal`: algo no se puede hacer o va a frenar la partida. */
  tone: 'bien' | 'mal'
  /** Segundos que le quedan. */
  left: number
  /** Sitio del que habla: al pulsar en el aviso se va allí. */
  place?: { x: number; y: number }
}

const nameOf = (id: (typeof RESOURCES)[number]) => recursos.tipos[id].nombre.toLowerCase()

/** «a», «a y b», «a, b y c». La y pasa a ser e delante de i. */
export function listOf(words: readonly string[]): string {
  const last = words.at(-1) ?? ''
  return words.length < 2 ? last : `${words.slice(0, -1).join(', ')} ${/^h?i(?!e)/i.test(last) ? 'e' : 'y'} ${last}`
}

/** Lo que falta para pagar algo, con cantidades. */
export function shortage(player: Pick<Player, 'stock'>, cost: Bag): string {
  const lacks = missing(player, cost).map((id) => {
    const k = RESOURCES.indexOf(id)
    return `${cost[k]! - player.stock[k]!} de ${nameOf(id)}`
  })
  return lacks.length ? `Faltan ${listOf(lacks)}` : ''
}

/** Por qué no se puede pedir algo. `age` es la edad que hace falta. */
export function refusalText(refusal: Refusal, player: Pick<Player, 'stock'>, cost: Bag, age = 0): string {
  if (refusal === 'recursos') return shortage(player, cost)
  if (refusal === 'edad') return `Llega con la ${AGES[age]!.nombre}`
  return refusal === 'cola' ? 'La cola está llena' : 'Ya estás pasando de edad'
}

export const SITE_TEXT: Record<SiteProblem, string> = {
  fuera: 'Se sale del mapa',
  oculto: 'Ese terreno está sin explorar',
  ocupado: 'Hay algo en medio',
  pegado: 'Demasiado pegado a otro edificio',
  inclinado: 'El suelo está muy inclinado',
  paso: 'Cerraría el paso',
}

/** Lo que se dice cuando atacan a alguien de los tuyos. */
export const ALARM_TEXT = { tropa: 'Atacan a tus tropas', aldeano: 'Atacan a tus aldeanos', edificio: 'Atacan tus edificios' } as const

/** Lo que se cuenta a un bando de cada suceso, o `null` si no hace falta decir nada. */
export function eventText(event: GameEvent, player: number): Pick<Message, 'text' | 'tone'> | null {
  if (event.kind === 'razed') {
    const name = BUILDINGS[event.type].nombre.toLowerCase()
    if (event.from < 0) return null
    if (event.player === player) return { text: event.done ? `Han derribado tu ${name}` : `Han destruido una obra: ${name}`, tone: 'mal' }
    return event.from === player && event.done ? { text: `Has derribado un edificio rival: ${name}`, tone: 'bien' } : null
  }
  if (event.kind === 'fallen') return event.player === player ? null : { text: `El jugador ${event.player + 1} se ha quedado sin centro urbano y deja la partida`, tone: 'bien' }
  if (!('player' in event) || event.player !== player) return null
  // Los cultivos se plantan de diez en diez: contarlos todos taparía lo demás.
  if (event.kind === 'built') return isWalkable(event.building) ? null : { text: `${BUILDINGS[event.building].nombre}: obra terminada`, tone: 'bien' }
  if (event.kind === 'aged') return { text: `Empieza la ${AGES[event.age]!.nombre}`, tone: 'bien' }
  if (event.kind === 'broke') return { text: 'Faltan recursos para seguir reparando', tone: 'mal' }
  if (event.kind === 'full') return { text: 'No hay sitio para nadie más: construye casas', tone: 'mal' }
  return null
}

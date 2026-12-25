import recursos from '../data/recursos.json' with { type: 'json' }
import { CIVS } from '../sim/civs.ts'
import type { Refusal } from '../sim/economy/economy.ts'
import type { SiteProblem } from '../sim/economy/placement.ts'
import { AGES, BUILDINGS, isWalkable, UNIT_COST, type Bag } from '../sim/economy/rules.ts'
import { missing, type Player } from '../sim/economy/treasury.ts'
import type { GameEvent } from '../sim/events.ts'
import { RESOURCES, type ResourceId } from '../sim/map/types.ts'
import type { Mission } from '../sim/missions/mission.ts'
import { UNIT_STATS } from '../sim/units.ts'
import { sideName, type Side } from './sides.ts'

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

/** Un recurso en mitad de una frase: «madera». */
export const resourceName = (id: ResourceId): string => recursos.tipos[id].nombre.toLowerCase()

/** «a», «a y b», «a, b y c». La y pasa a ser e delante de i. */
export function listOf(words: readonly string[]): string {
  const last = words.at(-1) ?? ''
  return words.length < 2 ? last : `${words.slice(0, -1).join(', ')} ${/^h?i(?!e)/i.test(last) ? 'e' : 'y'} ${last}`
}

/** Unos recursos con sus cantidades: «30 de madera y 10 de oro». */
const amounts = (bag: Bag): string => listOf(bag.flatMap((count, k) => (count > 0 ? [`${count} de ${resourceName(RESOURCES[k]!)}`] : [])))

/** Lo que falta para pagar algo, con cantidades. */
export function shortage(player: Pick<Player, 'stock'>, cost: Bag): string {
  const lacks = missing(player, cost)
  return lacks.length ? `Faltan ${amounts(cost.map((price, k) => (lacks.includes(RESOURCES[k]!) ? price - player.stock[k]! : 0)))}` : ''
}

/** Por qué no se puede pedir algo. `age` es la edad que hace falta. */
export function refusalText(refusal: Refusal, player: Pick<Player, 'stock'>, cost: Bag, age = 0): string {
  if (refusal === 'recursos') return shortage(player, cost)
  if (refusal === 'edad') return `Llega con la ${AGES[age]!.nombre}`
  if (refusal === 'tope') return 'Ya tienes todos los que puedes tener'
  return refusal === 'cola' ? 'La cola está llena' : 'Ya estás pasando de edad'
}

/** Por qué no se puede entrenar una tropa. */
export function trainingText(refusal: Refusal, player: Pick<Player, 'stock'>, unit: number): string {
  const { nombre, edad, tope } = UNIT_STATS[unit]!
  if (refusal === 'tope' && tope === 1) return `Ya tienes un ${nombre.toLowerCase()}: solo podrás entrenar otro si lo pierdes`
  return refusalText(refusal, player, UNIT_COST[unit]!, edad)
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
export const ALARM_TEXT = { tropa: 'Atacan a tus tropas', aldeano: 'Atacan a tus aldeanos', carreta: 'Atacan a las carretas', explorador: 'Atacan a tu explorador', edificio: 'Atacan tus edificios' } as const

/** Lo que se dice cuando cambia un objetivo de una misión. De los nuevos ya habla quien los encarga. */
export function goalText({ goal, state }: Extract<GameEvent, { kind: 'goal' }>, { objetivos }: Mission): Pick<Message, 'text' | 'tone'> | null {
  const { texto } = objetivos.find(({ id }) => id === goal)!
  if (state === 'hecho') return { text: `Objetivo cumplido: ${texto}`, tone: 'bien' }
  return state === 'fallado' ? { text: `Objetivo perdido: ${texto}`, tone: 'mal' } : null
}

/** Lo que se cuenta a un bando de cada suceso, o `null` si no hace falta decir nada. */
export function eventText(event: GameEvent, player: number, sides: readonly Side[], nameOf = (other: number) => sideName(other, sides.length)): Pick<Message, 'text' | 'tone'> | null {
  if (event.kind === 'razed') {
    const name = BUILDINGS[event.type].nombre.toLowerCase()
    if (event.from < 0) return null
    if (event.player === player) return { text: `${event.done ? `Han derribado tu ${name}` : `Han destruido una obra: ${name}`}${event.loot ? '. Se llevan un botín' : ''}`, tone: 'mal' }
    if (event.from !== player || !(event.done || event.loot)) return null
    return { text: `Has derribado un edificio rival: ${name}${event.loot ? `. Botín: ${amounts(event.loot)}` : ''}`, tone: 'bien' }
  }
  if (event.kind === 'fallen') return event.player === player ? null : { text: `${nameOf(event.player)} (${CIVS[sides[event.player]!.civ].nombre.toLowerCase()}) se queda sin centro urbano y deja la partida`, tone: 'bien' }
  if (!('player' in event) || event.player !== player) return null
  // De quien solo puede haber uno se echa de menos cada baja, y conviene saber que tiene remedio.
  if (event.kind === 'died') return event.from >= 0 && UNIT_STATS[event.type]!.tope === 1 ? { text: `Has perdido a tu ${UNIT_STATS[event.type]!.nombre.toLowerCase()}. Puedes entrenar otro en el centro urbano`, tone: 'mal' } : null
  // Los cultivos se plantan de diez en diez: contarlos todos taparía lo demás.
  if (event.kind === 'built') return isWalkable(event.building) ? null : { text: `${BUILDINGS[event.building].nombre}: obra terminada`, tone: 'bien' }
  if (event.kind === 'aged') return { text: `Empieza la ${AGES[event.age]!.nombre}`, tone: 'bien' }
  if (event.kind === 'broke') return { text: 'Faltan recursos para seguir reparando', tone: 'mal' }
  if (event.kind === 'full') return { text: 'No hay sitio para nadie más: construye casas', tone: 'mal' }
  if (event.kind === 'explored') return { text: 'Tu explorador ya ha visto todo lo que puede ver sin arriesgarse', tone: 'bien' }
  return null
}

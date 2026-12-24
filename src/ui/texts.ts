import dificultades from '../data/dificultades.json'
import mapas from '../data/mapas.json'
import type { Card } from '../app/saves.ts'
import { CIVS } from '../sim/civs.ts'
import { AGES } from '../sim/economy/rules.ts'
import type { MapSettings } from '../sim/map/types.ts'
import { MISSION_IDS, MISSIONS } from '../sim/missions/mission.ts'

/** «4:07», o «1:04:07» si pasa de una hora. */
export function clockText(seconds: number): string {
  const two = (n: number) => String(n).padStart(2, '0')
  const [hours, minutes] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60]
  return `${hours ? `${hours}:${two(minutes)}` : minutes}:${two(seconds % 60)}`
}

/** «24 minutos y 5 segundos». */
export function timeText(seconds: number): string {
  const [m, s] = [Math.floor(seconds / 60), seconds % 60]
  const part = (count: number, one: string) => (count === 1 ? `1 ${one}` : `${count} ${one}s`)
  return [m ? part(m, 'minuto') : '', s || !m ? part(s, 'segundo') : ''].filter(Boolean).join(' y ')
}

/** Lo que se cuenta en pausa: las órdenes no se ven cumplirse hasta que sigue el tiempo, y sin decirlo parece que no se han dado. */
export function waitingText(orders: number): string {
  if (orders === 0) return 'Puedes mirar el mapa y dar órdenes: se cumplirán al seguir.'
  return orders === 1 ? 'Una orden en espera: se cumplirá al seguir.' : `${orders} órdenes en espera: se cumplirán al seguir.`
}

const hour = new Intl.DateTimeFormat('es-ES', { hour: 'numeric', minute: '2-digit' })
const day = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long' })
const longDay = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', year: 'numeric' })

/** «Hoy a las 18:20», «ayer a las 9:05» o «23 de diciembre a las 18:20». */
export function whenText(time: number, now = Date.now()): string {
  const [then, today] = [new Date(time), new Date(now)]
  const days = Math.round((new Date(today).setHours(0, 0, 0, 0) - new Date(time).setHours(0, 0, 0, 0)) / 86_400_000)
  if (days === 0 && now - time < 60_000) return 'Hace un momento'
  const date = days === 0 ? 'Hoy' : days === 1 ? 'Ayer' : (then.getFullYear() === today.getFullYear() ? day : longDay).format(then)
  return `${date} a la${then.getHours() % 12 === 1 && then.getHours() < 2 ? '' : 's'} ${hour.format(then)}`
}

/** Para que un número no se quede al final de una línea y su «%» al principio de la siguiente. */
export const percentText = (text: string): string => text.replaceAll(' %', '\u00a0%')

/** «Llanura «ceniza»». */
export const mapText = ({ tipo, semilla }: MapSettings): string => `${mapas.tipos[tipo].nombre} «${semilla}»`

/** Cómo se llama una partida: la misión que es o, si es rápida, el mapa en el que se juega. */
export const titleText = ({ settings, mission }: Pick<Card, 'settings' | 'mission'>): string => (mission && MISSIONS[mission.id]?.nombre) ?? mapText(settings)

/** Qué partida es: con quién y contra cuántos se juega, o qué misión de la campaña. */
export function sidesText({ sides, difficulty, mission }: Pick<Card, 'sides' | 'difficulty' | 'mission'>): string {
  if (mission) return `Campaña, misión ${MISSION_IDS.indexOf(mission.id) + 1} de ${MISSION_IDS.length}, dificultad ${dificultades[difficulty].nombre.toLowerCase()}`
  const rivals = sides.length - 1
  return `${CIVS[sides[0]!.civ].nombre} contra ${rivals === 1 ? 'un rival' : `${rivals} rivales`}, dificultad ${dificultades[difficulty].nombre.toLowerCase()}`
}

/** Por dónde iba. */
export const progressText = ({ seconds, age }: Pick<Card, 'seconds' | 'age'>): string => `${clockText(seconds)} de partida, ${AGES[age]!.nombre}`

import dificultades from '../../data/dificultades.json' with { type: 'json' }

export type Difficulty = keyof typeof dificultades
export const DIFFICULTIES = Object.keys(dificultades) as Difficulty[]

/**
 * Cómo juega un rival automático. Las listas llevan un valor por edad. Ningún nivel hace
 * trampas: todos ven, recolectan y pagan igual que quien juega.
 */
export interface Level {
  nombre: string
  descripcion: string
  /** Segundos entre dos decisiones. */
  pausa: number
  /** Aldeanos que quiere tener. */
  aldeanos: number[]
  /** Aldeanos con los que empieza a ahorrar para la edad siguiente. */
  avance: number[]
  /** Minuto antes del que no pasa a cada una. */
  edades: number[]
  /** Aldeanos con los que levanta el primer cuartel. */
  cuartel: number
  /** Edificios para entrenar tropas. */
  escuelas: number[]
  /** Tope de tropas, en habitantes. */
  tropas: number[]
  /** Soldados que quiere por cada aldeano de más antes de seguir creciendo. */
  escolta: number
  torres: number[]
  centros: number
  /** Obras que lleva a la vez. */
  obras: number
  /** Primer ataque y descanso entre dos, en minutos; fuerza del primero, en soldados, y lo que crece en cada uno. */
  ataque: { minuto: number; descanso: number; tropas: number; aumento: number }
  /** No ataca hasta ser tantas veces más fuerte que el mayor ejército que ha visto; con 0, no lo mira. */
  prudencia: number
  /** Se retira si el rival es tantas veces más fuerte; con 0, nunca. */
  retirada: number
  /** Tropas nuevas que junta antes de mandarlas a un ataque en marcha; con 0, no las manda. */
  refuerzos: number
  /** Entrena lo que mejor va contra lo que ha visto. */
  contrarresta: boolean
  /** Aparta a los aldeanos del peligro y repara lo dañado. */
  cuida: boolean
}

export const LEVELS: Record<Difficulty, Level> = dificultades

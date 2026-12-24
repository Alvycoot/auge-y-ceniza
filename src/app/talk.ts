import type { Line, Script } from '../sim/missions/script.ts'

/** Segundos que se deja cada frase: unos fijos y otros por cada letra. */
const LEAST = 2.5
const LETTER = 0.055
/** Los que se queda de más la última, si detrás no viene otra. */
const LINGER = 5

/** Lo que dicen los personajes de una misión: de frase en frase y con tiempo para leerlas, sin parar la partida. */
export class Talk {
  /** Cuántas frases se han dado ya por leídas. */
  read: number
  private age = 0
  /** Cuántas había en el último vistazo. */
  private heard = 0
  private readonly script: Script

  constructor(script: Script, read = 0) {
    this.script = script
    this.read = read
  }

  /** La que se está diciendo, o `null` si no habla nadie. */
  get line(): Line | null {
    return this.script.log[this.read] ?? null
  }

  /** ¿Viene otra detrás? */
  get more(): boolean {
    return this.read + 1 < this.script.log.length
  }

  /** Pasa a la siguiente sin esperar. */
  next(): void {
    if (!this.line) return
    this.read++
    this.age = 0
  }

  /** Repite lo último que se ha contado, desde la primera frase. */
  again(): void {
    const { log } = this.script
    this.read = log.findIndex(({ tick }) => tick === log.at(-1)!.tick)
    this.age = 0
  }

  /** Deja pasar el tiempo. Devuelve `true` si ha cambiado lo que hay que enseñar. */
  advance(dt: number): boolean {
    const { line, more } = this
    const fresh = this.script.log.length !== this.heard
    this.heard = this.script.log.length
    if (!line) return fresh
    this.age += dt
    if (this.age < LEAST + line.text.length * LETTER + (more ? 0 : LINGER)) return fresh
    this.next()
    return true
  }
}

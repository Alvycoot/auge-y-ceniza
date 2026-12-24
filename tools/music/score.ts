/** Cómo se escribe la música: notas con letras, acordes rotos y golpes con equis. */

/** Una nota, con el momento y la duración en tiempos desde el principio de su parte. */
export interface Note {
  at: number
  length: number
  /** Número de tecla: 60 es el do central y cada semitono suma uno. */
  pitch: number
  force: number
  /** Nota muy corta que la adorna al entrar. */
  grace?: number
}

const STEPS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }

/** De «F#4» a su número. */
export function pitchOf(name: string): number {
  const match = /^([A-G])([#b]?)(\d)$/.exec(name)
  if (!match) throw new Error(`No es una nota: ${name}`)
  return STEPS[match[1]!]! + (match[2] === '#' ? 1 : match[2] === 'b' ? -1 : 0) + 12 * (Number(match[3]) + 1)
}

/**
 * Una melodía escrita con letras: `D4:1.5 A4:.5 | -:4`. Detrás de los dos puntos va lo que
 * dura, en tiempos; `-` es un silencio, `(E4)D4:1` lleva un adorno y `^` marca más la nota.
 * Cada compás se cuenta, para que no se cuele un error.
 */
export function tune(text: string, beats: number): Note[] {
  const notes: Note[] = []
  for (const [k, bar] of text.trim().split('|').entries()) {
    let at = 0
    for (const token of bar.trim().split(/\s+/)) {
      const match = /^(?:\((\S+?)\))?(-|[A-G][#b]?\d):([\d.]+)(\^?)$/.exec(token)
      if (!match) throw new Error(`No se entiende «${token}» en «${bar.trim()}»`)
      const [, grace, name, long, accent] = match
      const length = Number(long)
      if (name !== '-') notes.push({ at: k * beats + at, length, pitch: pitchOf(name!), force: (accent ? 1 : 0.86) * (at === 0 ? 1.05 : 1), ...(grace ? { grace: pitchOf(grace) } : {}) })
      at += length
    }
    if (Math.abs(at - beats) > 1e-6) throw new Error(`El compás ${k + 1} dura ${at} tiempos y no ${beats}: ${bar.trim()}`)
  }
  return notes
}

/** Las mismas notas, más agudas o más graves, y más fuertes o más flojas. */
export const shift = (notes: readonly Note[], semitones: number, force = 1): Note[] => notes.map((note) => ({ ...note, pitch: note.pitch + semitones, force: note.force * force, ...(note.grace === undefined ? {} : { grace: note.grace + semitones }) }))

/** Las notas de cada acorde, de la más grave a la más aguda. */
export type Chords = Record<string, string>
const tones = (chords: Chords, name: string) => {
  const list = chords[name]
  if (!list) throw new Error(`Falta el acorde ${name}`)
  return list.split(' ').map(pitchOf)
}

/**
 * Acordes rotos. `song` dice el acorde de cada compás y `order`, qué nota suena en cada parte
 * igual del compás: `0 1 2 .` son la primera, la segunda, la tercera y un silencio.
 */
export function broken(song: string, chords: Chords, order: string, beats: number, force = 0.8): Note[] {
  const steps = order.split(' ')
  const long = beats / steps.length
  return song.split(' ').flatMap((name, bar) => {
    const pitches = tones(chords, name)
    return steps.flatMap((step, k) => (step === '.' ? [] : [{ at: bar * beats + k * long, length: long, pitch: pitches[Number(step)]!, force: force * (k === 0 ? 1.15 : k % 2 ? 0.85 : 1) }]))
  })
}

/** La misma nota de cada acorde, mantenida todo el compás. Si no cambia, no se vuelve a tocar. */
export function held(song: string, chords: Chords, tone: number, beats: number, force = 0.8): Note[] {
  const notes: Note[] = []
  for (const [bar, name] of song.split(' ').entries()) {
    const pitch = tones(chords, name)[tone]!
    const last = notes.at(-1)
    if (last?.pitch === pitch) last.length += beats
    else notes.push({ at: bar * beats, length: beats, pitch, force })
  }
  return notes
}

/** Fuerza de cada golpe: fuerte, medio y flojo. */
const BLOWS: Record<string, number> = { X: 1, x: 0.62, o: 0.34 }

/** Golpes a partes iguales de un compás: `X..x X.o.`. Los espacios son para leerlo mejor. */
export function beatsOf(pattern: string, beats: number): { at: number; force: number }[] {
  const steps = [...pattern.replaceAll(' ', '')]
  return steps.flatMap((step, k) => {
    if (step === '.') return []
    if (!(step in BLOWS)) throw new Error(`No es un golpe: ${step}`)
    return [{ at: (k * beats) / steps.length, force: BLOWS[step]! }]
  })
}

/** Parte una melodía en frases: lo que se toca de una vez, entre dos silencios. */
export function phrases(notes: readonly Note[]): Note[][] {
  const all: Note[][] = []
  for (const note of notes) {
    const last = all.at(-1)?.at(-1)
    if (last && note.at - last.at - last.length < 1e-6) all.at(-1)!.push(note)
    else all.push([note])
  }
  return all
}

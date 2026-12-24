import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { CIV_IDS, type CivId } from '../src/sim/civs.ts'
import type { Band, Piece } from '../tools/music/band.ts'
import { egipcios } from '../tools/music/egyptians.ts'
import { romanos } from '../tools/music/romans.ts'
import { beatsOf, phrases, pitchOf, tune, type Note } from '../tools/music/score.ts'
import { vikingos } from '../tools/music/vikings.ts'

const PIECES: Record<CivId, Piece> = { romanos, vikingos, egipcios }

/** Lee una partitura sin fabricar el sonido: qué notas tiene y en qué compases hay golpes. */
function read(piece: Piece) {
  const notes: (Note & { track: string })[] = []
  const drums: number[] = []
  let track = ''
  const write = (_put: unknown, _sound: unknown, list: readonly Note[], { bar }: { bar: number }) => {
    for (const note of list) notes.push({ ...note, at: note.at + bar * piece.beats, track })
  }
  piece.compose({
    track: (name: string, _place: unknown, play: (put: unknown) => void) => {
      track = name
      play(() => {})
    },
    sing: write,
    pluck: write,
    drum: (_put: unknown, _sound: unknown, _patterns: unknown, { bar, bars }: { bar: number; bars: number }) => {
      for (let k = 0; k < bars; k++) drums.push(bar + k)
    },
  } as unknown as Band)
  return { notes, drums }
}

describe('partituras', () => {
  it('cada civilización tiene su pieza publicada', () => {
    for (const civ of CIV_IDS) expect(existsSync(new URL(`../public/assets/musica-${civ}.mp3`, import.meta.url)), civ).toBe(true)
  })

  it.each(CIV_IDS)('la de los %s no tiene huecos ni se pasa del final', (civ) => {
    const piece = PIECES[civ]
    const { notes, drums } = read(piece)
    const end = piece.bars * piece.beats
    expect(notes.every(({ at, length }) => at >= 0 && at + length <= end + 1e-6)).toBe(true)
    expect(Math.max(...drums)).toBeLessThan(piece.bars)
    // Solo el último compás puede quedarse en silencio.
    for (let bar = 0; bar < piece.bars - 1; bar++) expect(notes.some(({ at, length }) => at < (bar + 1) * piece.beats && at + length > bar * piece.beats), `compás ${bar + 1}`).toBe(true)
  })

  it('son distintas: ni el compás, ni el tempo, ni las melodías se repiten', () => {
    const pieces = CIV_IDS.map((civ) => PIECES[civ])
    expect(new Set(pieces.map(({ tempo, beats }) => (tempo / beats).toFixed(2))).size).toBe(CIV_IDS.length)
    // Los pasos entre notas de la melodía principal.
    const steps = pieces.map((piece) => {
      const { notes } = read(piece)
      const main = notes.filter(({ track }) => track === notes[0]!.track)
      return main.slice(0, 40).map(({ pitch }, k) => pitch - (main[k - 1]?.pitch ?? pitch)).join(' ')
    })
    expect(new Set(steps).size).toBe(CIV_IDS.length)
  })

  it('se leen como están escritas', () => {
    expect(pitchOf('A4')).toBe(69)
    expect(pitchOf('Bb3')).toBe(pitchOf('A3') + 1)
    expect(tune('D4:1.5 (E4)D4:.5 | -:1 A4:1^', 2)).toMatchObject([{ at: 0, length: 1.5, pitch: 62 }, { at: 1.5, grace: 64 }, { at: 3, pitch: 69 }])
    expect(() => tune('D4:1 | D4:2', 2)).toThrow('El compás 1')
    expect(() => tune('H4:2', 2)).toThrow('No se entiende')
    expect(beatsOf('X..x', 4)).toEqual([{ at: 0, force: 1 }, { at: 3, force: 0.62 }])
    expect(phrases(tune('D4:1 E4:1 -:1 F4:1', 4)).map((phrase) => phrase.length)).toEqual([2, 1])
  })
})

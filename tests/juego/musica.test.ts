import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Music, normalizeSound, type Sound, type Track } from '../../src/app/music.ts'
import type { CivId } from '../../src/sim/civs.ts'

/** Una pieza de mentira que apunta lo que se le pide. */
class Fake implements Track {
  readonly log: string[] = []
  readonly civ: CivId
  readonly end: () => void
  readonly fail: () => void
  constructor(civ: CivId, end: () => void, fail: () => void) {
    this.civ = civ
    this.end = end
    this.fail = fail
  }
  play = () => this.log.push('suena')
  pause = () => this.log.push('pausa')
  volume = (value: number) => this.log.push(`volumen ${value.toFixed(2)}`)
  fade = (from: number, to: number) => this.log.push(`de ${from.toFixed(2)} a ${to.toFixed(2)}`)
  unload = () => this.log.push('fuera')
}

const at = (musica: number, silencio = false): Sound => ({ musica, efectos: 80, silencio })

describe('la música', () => {
  let tracks: Fake[]
  let music: Music
  beforeEach(() => {
    vi.useFakeTimers()
    tracks = []
    music = new Music((civ, end, fail) => {
      tracks.push(new Fake(civ, end, fail))
      return tracks.at(-1)!
    })
    music.setSound(at(50))
  })
  afterEach(() => vi.useRealTimers())

  it('entra poco a poco y no vuelve a empezar si ya es la suya', () => {
    music.play('romanos', true)
    music.play('romanos', true)
    expect(tracks).toHaveLength(1)
    expect(tracks[0]!.log).toEqual(['suena', 'de 0.00 a 0.25'])
  })

  it('en la partida descansa un rato y se repite', () => {
    music.play('vikingos', true)
    tracks[0]!.end()
    expect(music.civ).toBe('vikingos')
    vi.advanceTimersByTime(19_000)
    expect(tracks[0]!.log).toHaveLength(2)
    vi.advanceTimersByTime(2000)
    expect(tracks[0]!.log.slice(2)).toEqual(['suena', 'de 0.00 a 0.25'])
  })

  it('cuando solo se quiere oír, se acaba sola y lo cuenta', () => {
    const heard: (CivId | null)[] = []
    music.subscribe(() => heard.push(music.civ))
    music.play('egipcios', false)
    tracks[0]!.end()
    expect(heard).toEqual(['egipcios', null])
    vi.runAllTimers()
    expect(tracks[0]!.log.at(-1)).toBe('fuera')
  })

  it('al cambiar de pieza, la de antes se apaga y se suelta', () => {
    music.play('romanos', false)
    music.play('egipcios', true)
    expect(music.civ).toBe('egipcios')
    expect(tracks[0]!.log.at(-1)).toBe('de 0.25 a 0.00')
    vi.advanceTimersByTime(2000)
    expect(tracks[0]!.log.at(-1)).toBe('fuera')
    expect(tracks[1]!.log).toEqual(['suena', 'de 0.00 a 0.25'])
  })

  it('en silencio no gasta nada, y vuelve al quitarlo', () => {
    music.setSound(at(50, true))
    music.play('romanos', true)
    expect(tracks[0]!.log).toEqual([])
    music.setSound(at(100))
    expect(tracks[0]!.log).toEqual(['suena', 'de 0.00 a 1.00'])
    music.setSound(at(80))
    expect(tracks[0]!.log.at(-1)).toBe('volumen 0.64')
    music.setSound(at(0))
    expect(tracks[0]!.log.at(-1)).toBe('pausa')
  })

  it('espera mientras el juego está tapado, también si le tocaba repetirse', () => {
    music.play('romanos', true)
    music.setHidden(true)
    expect(tracks[0]!.log.at(-1)).toBe('pausa')
    music.setHidden(false)
    expect(tracks[0]!.log.slice(-2)).toEqual(['suena', 'de 0.00 a 0.25'])
    tracks[0]!.end()
    music.setHidden(true)
    const before = tracks[0]!.log.length
    vi.advanceTimersByTime(60_000)
    expect(tracks[0]!.log).toHaveLength(before)
    music.setHidden(false)
    expect(tracks[0]!.log.at(-2)).toBe('suena')
  })

  it('se aparta un momento para dejar oír otra cosa y luego vuelve', () => {
    music.play('romanos', true)
    music.hush(3000)
    expect(tracks[0]!.log.at(-1)).toBe('de 0.25 a 0.06')
    vi.advanceTimersByTime(3000)
    expect(tracks[0]!.log.at(-1)).toBe('de 0.06 a 0.25')
    // Si mientras tanto se ha callado, no vuelve sola.
    music.hush(3000)
    music.setSound(at(50, true))
    vi.advanceTimersByTime(5000)
    expect(tracks[0]!.log.at(-1)).toBe('pausa')
  })

  it('si no se puede cargar, no se queda como si sonara', () => {
    music.play('romanos', false)
    tracks[0]!.fail()
    expect(music.civ).toBeNull()
  })

  it('los ajustes guardados siempre quedan entre 0 y 100', () => {
    expect(normalizeSound(null)).toEqual({ musica: 60, efectos: 80, silencio: false })
    expect(normalizeSound({ musica: 250, efectos: 30, silencio: true })).toEqual({ musica: 100, efectos: 30, silencio: true })
    // Lo guardado con una versión sin efectos sigue valiendo.
    expect(normalizeSound({ musica: -3 })).toEqual({ musica: 0, efectos: 80, silencio: false })
    expect(normalizeSound({ musica: 'alto', efectos: null, silencio: 'sí' })).toEqual({ musica: 60, efectos: 80, silencio: false })
  })
})

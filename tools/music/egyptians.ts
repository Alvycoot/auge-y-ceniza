/** «La crecida»: danza en re, con las escalas de Oriente, para flauta de caña, laúd, arpa y darbuka. */
import type { Piece } from './band.ts'
import { DARBUKA_DUM, DARBUKA_KA, DARBUKA_TEK, FRAME_LOW, SISTRUM } from './drums.ts'
import { CHOIR, formants, type PluckSound, type VoiceSound } from './instruments.ts'
import { broken, held, shift, tune, type Chords } from './score.ts'
import { bell, highpass, lowpass } from './sound.ts'

const BEATS = 4
const CHORDS: Chords = {
  D: 'D3 A3 D4 F#4 A4',
  Gm: 'G2 D3 G3 Bb3 D4',
  Cm: 'C3 G3 C4 Eb4 G4',
  Eb: 'Eb3 Bb3 Eb4 G4 Bb4',
}
const BASS: Chords = { D: 'D2 A2', Gm: 'G1 D2', Cm: 'C2 G2', Eb: 'Eb2 Bb2' }

/** Flauta de caña: pocos armónicos y mucho aire. */
const REED_FLUTE: VoiceSound = {
  harmonics: 9,
  spectrum: (n, freq, level) => (n === 1 ? 1 : n === 2 ? 0.42 * level : 0.3 * n ** -0.9 * level) * (0.55 + formants(freq, [[620, 380, 0.7]])),
  attack: 0.06,
  release: 0.11,
  glide: 0.026,
  tongue: 0.22,
  scoop: 0.9,
  vibrato: [5.1, 19, 0.3],
  breath: 0.3,
  hiss: 0.05,
}
/** Laúd de mástil corto, con las cuerdas de dos en dos. */
const LUTE: PluckSound = { decay: 1.25, dull: 0.4, pick: 0.13, snap: 3400, course: 5, body: [[118, 3, 0.5], [235, 4, 0.55], [520, 3, 0.35], [1100, 3, 0.15]] }
/** Arpa de arco, que se pulsa hacia el centro de la cuerda. */
const HARP: PluckSound = { decay: 3.2, dull: 0.38, pick: 0.42, snap: 2600, body: [[210, 3, 0.4], [430, 3, 0.3]] }

const WATER = tune(
  `-:2 A4:2 | (Bb4)A4:1.5 G4:.5 F#4:.5 G4:.5 A4:1 | (A4)G4:1 F#4:.5 Eb4:.5 (F#4)Eb4:1.5 -:.5 | D4:.5 Eb4:.5 (G4)F#4:1 Eb4:.5 D4:1 -:.5`,
  BEATS,
)

const DANCE_SONG = 'D D D D Gm D Cm D'
const DANCE = tune(
  `D4:1^ D4:.5 Eb4:.5 F#4:1^ Eb4:.5 D4:.5 | Eb4:.5 F#4:.5 G4:1^ A4:.5 G4:.5 F#4:1 | F#4:1^ G4:.5 A4:.5 Bb4:1^ A4:.5 G4:.5 | A4:2.5^ G4:.5 F#4:.5 G4:.5
  | A4:.5^ Bb4:.5 C5:1^ Bb4:.5 A4:.5 G4:1 | A4:.5^ G4:.5 F#4:1 G4:.5 F#4:.5 Eb4:1 | G4:.5^ F#4:.5 Eb4:1 D4:.5 C4:.5 Eb4:1 | D4:3^ -:1`,
  BEATS,
)
/** La caña toca lo mismo a su manera, con más adornos. */
const DANCE_FLUTE = tune(
  `(Eb4)D4:1.5 Eb4:.5 (G4)F#4:1.5 D4:.5 | Eb4:.5 F#4:.5 (A4)G4:1.5 A4:.25 G4:.25 F#4:1 | (G4)F#4:1 G4:.5 A4:.5 (C5)Bb4:1.5 G4:.5 | (Bb4)A4:3 -:1
  | A4:.5 Bb4:.5 (D5)C5:1.5 Bb4:.25 A4:.25 G4:1 | A4:.5 G4:.5 (G4)F#4:1.5 G4:.25 F#4:.25 Eb4:1 | G4:.5 F#4:.5 (F#4)Eb4:1 D4:.5 C4:.5 Eb4:1 | (Eb4)D4:3 -:1`,
  BEATS,
)

const RIVER_SONG = 'Gm Gm Cm D Gm D Eb D'
const RIVER = tune(
  `(Eb5)D5:2^ C5:.5 Bb4:.5 C5:1 | Bb4:1 A4:.5 Bb4:.5 (A4)G4:2 | G4:.5 A4:.5 (D5)C5:1.5^ Bb4:.5 G4:1 | (Bb4)A4:3 -:1
  | D5:1.5^ Eb5:.5 D5:.5 C5:.5 Bb4:1 | (D5)C5:1.5 D5:.5 C5:.5 Bb4:.5 A4:1 | Bb4:1^ A4:.5 G4:.5 Bb4:.5 A4:.5 G4:1 | F#4:.5 G4:.5 F#4:.5 Eb4:.5 (Eb4)D4:1.5 -:.5`,
  BEATS,
)
const FAREWELL = tune('D4:1 Eb4:.5 F#4:.5 (Bb4)A4:2 | G4:.5 F#4:.5 (F#4)Eb4:1 D4:1 -:1 | (Eb4)D4:4 | -:4', BEATS)

const [INTRO, A, A2, B, A3, C, B2, A4, OUTRO] = [0, 4, 12, 20, 28, 36, 40, 48, 56]

export const egipcios: Piece = {
  tempo: 94,
  beats: BEATS,
  bars: 60,
  tail: 5,
  room: { low: 2.3, mid: 1.9, high: 1, gap: 0.028 },
  compose(band) {
    band.track('flauta de caña', { loud: -21, room: 0.42, eq: [highpass(220)] }, (put) => {
      band.sing(put, REED_FLUTE, WATER, { bar: INTRO, pan: 0.1, force: 0.85 })
      band.sing(put, REED_FLUTE, DANCE_FLUTE, { bar: A2, pan: 0.15, force: 0.85 })
      band.sing(put, REED_FLUTE, RIVER, { bar: B, pan: 0.1, force: 0.95 })
      band.sing(put, REED_FLUTE, RIVER, { bar: B2, pan: 0.1 })
      band.sing(put, REED_FLUTE, shift(DANCE_FLUTE, 12), { bar: A4, pan: 0.15, force: 0.85 })
      band.sing(put, REED_FLUTE, FAREWELL, { bar: OUTRO, pan: 0.1, force: 0.8 })
    })
    band.track('laúd', { loud: -21.5, room: 0.25, eq: [highpass(80)] }, (put) => {
      for (const [bar, force] of [[A, 0.85], [A2, 0.85], [A3, 1], [A4, 1]] as const) band.pluck(put, LUTE, DANCE, { bar, pan: -0.15, force }, { ring: 0.5 })
      // Debajo del río acompaña con golpes cortos.
      for (const [bar, force] of [[B, 0.5], [B2, 0.65]] as const) band.pluck(put, LUTE, broken(RIVER_SONG, CHORDS, '0 2 . 3 1 . 2 .', BEATS, 0.9), { bar, pan: -0.2, force }, { ring: 0.4 })
      // La misma melodía una octava más abajo, para engordarla.
      band.pluck(put, LUTE, shift(DANCE, -12, 0.7), { bar: A3, pan: -0.3 }, { ring: 0.5 })
      band.pluck(put, LUTE, shift(DANCE, -12, 0.8), { bar: A4, pan: -0.3 }, { ring: 0.5 })
      const spin = tune('D4:.5^ A4:.5 D4:.5 Bb4:.5 D4:.5^ A4:.5 G4:.5 F#4:.5 | D4:.5^ A4:.5 D4:.5 C5:.5 D4:.5^ Bb4:.5 A4:.5 G4:.5 | D4:.5^ A4:.5 D4:.5 Bb4:.5 D4:.5^ A4:.5 G4:.5 F#4:.5 | Eb4:.5^ F#4:.5 G4:.5 F#4:.5 Eb4:.5^ D4:1 -:.5', BEATS)
      band.pluck(put, LUTE, spin, { bar: C, pan: -0.15, force: 0.9 }, { ring: 0.45 })
    })
    band.track('arpa', { loud: -25, room: 0.42, eq: [highpass(70)] }, (put) => {
      band.pluck(put, HARP, broken('D D D D', CHORDS, '0 1 2 3 4 3 2 1', BEATS, 0.65), { bar: INTRO, pan: 0.3 }, { ring: 2 })
      for (const [bar, force] of [[A2, 0.6], [A3, 0.7], [A4, 0.8]] as const) band.pluck(put, HARP, broken(DANCE_SONG, CHORDS, '0 . 2 3 . 2 4 3', BEATS, 0.9), { bar, pan: 0.35, force }, { ring: 1.6 })
      for (const [bar, force] of [[B, 0.75], [B2, 0.85]] as const) band.pluck(put, HARP, broken(RIVER_SONG, CHORDS, '0 1 2 3 4 3 2 1', BEATS, 0.9), { bar, pan: 0.35, force }, { ring: 1.8 })
      band.pluck(put, HARP, broken('D D D D', CHORDS, '0 1 2 3 4 3 2 1', BEATS, 0.6), { bar: OUTRO, pan: 0.3 }, { ring: 2.4 })
    })
    band.track('voces', { loud: -27.5, room: 0.5, eq: [highpass(90), bell(430, 1, -1.5)] }, (put) => {
      for (const tone of [0, 1]) {
        band.sing(put, CHOIR, held('D D D D', CHORDS, tone, BEATS, 0.35), { bar: INTRO, pan: tone ? 0.35 : -0.35 })
        band.sing(put, CHOIR, held(RIVER_SONG, CHORDS, tone, BEATS, 0.45), { bar: B, pan: tone ? 0.35 : -0.35 })
        band.sing(put, CHOIR, held('D D D D', CHORDS, tone, BEATS, 0.4), { bar: C, pan: tone ? 0.35 : -0.35 })
        band.sing(put, CHOIR, held(RIVER_SONG, CHORDS, tone + 1, BEATS, 0.6), { bar: B2, pan: tone ? 0.35 : -0.35 })
        band.sing(put, CHOIR, held(DANCE_SONG, CHORDS, tone, BEATS, 0.6), { bar: A4, pan: tone ? 0.35 : -0.35 })
        band.sing(put, CHOIR, held('D D D', CHORDS, tone, BEATS, 0.4), { bar: OUTRO, pan: tone ? 0.35 : -0.35 })
      }
    })
    band.track('bajo', { loud: -26, room: 0.15, eq: [highpass(40), lowpass(900)] }, (put) => {
      for (const [bar, song, force] of [[A, DANCE_SONG, 0.7], [A2, DANCE_SONG, 0.8], [B, RIVER_SONG, 0.8], [A3, DANCE_SONG, 0.9], [C, 'D D D D', 0.8], [B2, RIVER_SONG, 0.9], [A4, DANCE_SONG, 1]] as const) {
        band.pluck(put, LUTE, broken(song, BASS, '0 . . 0 1 . 0 .', BEATS, 0.9), { bar, pan: 0, force }, { ring: 0.5 })
      }
      band.pluck(put, LUTE, broken('D D D', BASS, '0 . . . . . . .', BEATS, 0.8), { bar: OUTRO }, { ring: 1.5 })
    })
    band.track('darbuka', { loud: -24.5, room: 0.22, eq: [highpass(55)] }, (put) => {
      const parts = [[A, 0.6], [A2, 0.75], [B, 0.7], [A3, 0.85], [B2, 0.9], [A4, 1]] as const
      for (const [bar, force] of parts) {
        band.drum(put, DARBUKA_DUM, ['X.......x.......', 'X.......x.....x.'], { bar, bars: 8, force })
        band.drum(put, DARBUKA_TEK, ['..X...X.....X...', '..X...X.....X..x'], { bar, bars: 8, pan: 0.12, force: force * 0.8 })
        band.drum(put, DARBUKA_KA, ['....o..o..oo..oo', '...oo..o.ooo..o.'], { bar, bars: 8, pan: -0.12, force: force * 0.8 })
      }
      // Cuatro compases para lucirse.
      band.drum(put, DARBUKA_DUM, ['X.....X.X.......', 'X..X....X...X...', 'X.....X.X.......', 'X..X..X.X.......'], { bar: C, bars: 4 })
      band.drum(put, DARBUKA_TEK, ['..X.X.....X.X.X.', '..X..XX...X.X.X.', '..X.X.....XxXxXx', '..X..X..X.XxXxXx'], { bar: C, bars: 4, pan: 0.12, force: 0.9 })
      band.drum(put, DARBUKA_KA, ['.o.o.o.o.o.o.o.o', '.o..o..o.o.o.o.o', '.o.o.o.o.o......', '.o..o..o.o......'], { bar: C, bars: 4, pan: -0.12, force: 0.9 })
      band.drum(put, DARBUKA_DUM, ['X...............', 'x...............', 'X...............'], { bar: OUTRO, bars: 3, force: 0.8 })
    })
    band.track('pandero grave', { loud: -28, room: 0.3 }, (put) => {
      band.drum(put, FRAME_LOW, ['x.......', '........'], { bar: INTRO, bars: 4, pan: 0.2, force: 0.6 })
      for (const [bar, force] of [[A, 0.7], [B, 0.8], [A3, 0.9], [B2, 1], [A4, 1]] as const) band.drum(put, FRAME_LOW, ['X...x...', 'X...x.o.'], { bar, bars: 8, pan: 0.2, force })
    })
    band.track('sistros', { loud: -34, room: 0.3 }, (put) => {
      for (const [bar, force] of [[A2, 0.7], [B, 0.6], [A3, 0.85], [B2, 0.9], [A4, 1]] as const) band.drum(put, SISTRUM, ['x.o.x.o.x.o.x.oo'], { bar, bars: 8, pan: 0.45, force })
      band.drum(put, SISTRUM, 'X...o...X...o...', { bar: C, bars: 4, pan: 0.45, force: 0.8 })
    })
  },
}

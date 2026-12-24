/** «Paso de legión»: una marcha en re dórico para trompas de bronce, flauta doble, lira y tambores. */
import type { Piece } from './band.ts'
import { FRAME_EDGE, FRAME_LOW, HARNESS, MARCH_DRUM, STOMP, WAR_DRUM } from './drums.ts'
import { formants, type PluckSound, type VoiceSound } from './instruments.ts'
import { broken, held, shift, tune, type Chords } from './score.ts'
import { bell, highpass, lowpass } from './sound.ts'

const BEATS = 4
const CHORDS: Chords = {
  Dm: 'D3 A3 D4 F4 A4',
  C: 'C3 G3 C4 E4 G4',
  Am: 'A2 E3 A3 C4 E4',
  G: 'G2 D3 G3 B3 D4',
  F: 'F3 C4 F4 A4 C5',
}
const BASS: Chords = { Dm: 'D2 A2', C: 'C2 G2', Am: 'A1 E2', G: 'G1 D2', F: 'F2 C3' }

/** Tres trompas de bronce: cuanto más fuerte se sopla, más brillan. */
export const HORNS: VoiceSound = {
  harmonics: 24,
  spectrum: (n, freq, level) => (n ** -0.25 / (1 + (freq / (560 + 2900 * level ** 1.6)) ** 2.8)) * (0.35 + formants(freq, [[480, 320, 1], [1300, 560, 0.5], [2600, 700, 0.2]])),
  attack: 0.04,
  release: 0.09,
  glide: 0.012,
  tongue: 0.6,
  scoop: 0.4,
  vibrato: [4.8, 8, 0.5],
  breath: 0.02,
  hiss: 0.02,
  voices: 3,
  spread: 6,
}
/** La flauta doble griega y romana: dos cañas a la vez, algo gangosas. */
const AULOS: VoiceSound = {
  harmonics: 20,
  spectrum: (n, freq, level) => (n ** -0.45 / (1 + (freq / (2600 + 1900 * level)) ** 3.5)) * (0.3 + formants(freq, [[900, 300, 1], [2200, 450, 0.4]])),
  attack: 0.045,
  release: 0.08,
  glide: 0.016,
  tongue: 0.35,
  scoop: 0.3,
  vibrato: [5.3, 13, 0.32],
  breath: 0.05,
  hiss: 0.015,
  voices: 2,
  spread: 5,
}
export const LYRE: PluckSound = { decay: 2.6, dull: 0.27, pick: 0.2, snap: 5600, body: [[190, 3, 0.5], [410, 4, 0.35], [900, 3, 0.2]] }

const CALL = tune('D4:1.5 D4:.5 A4:2^ | A4:3 -:1 | D4:1.5 D4:.5 A3:2^ | D4:3 -:1', BEATS)
const ENDING = tune('D4:1.5 D4:.5 A4:2^ | A4:3 -:1 | D4:1.5 D4:.5 A3:2^ | D4:4^', BEATS)

const THEME_SONG = 'Dm C Dm Am G F C Dm'
const THEME = tune(
  `D4:1^ A4:1.5^ G4:.5 F4:.5 E4:.5 | G4:1.5 F4:.5 E4:1 C4:1 | D4:1 F4:1 A4:1 C5:1^ | A4:3 -:1
  | B4:1.5^ A4:.5 G4:1 D4:1 | A4:1.5^ G4:.5 F4:1 C4:1 | E4:1 F4:.5 G4:.5 A4:.5 G4:.5 E4:1 | D4:3 -:1`,
  BEATS,
)
/** La segunda voz va por debajo, en terceras y cuartas. */
const UNDER = tune(
  `A3:1 D4:1.5 D4:.5 D4:.5 C4:.5 | E4:1.5 D4:.5 C4:1 G3:1 | A3:1 D4:1 F4:1 A4:1 | E4:3 -:1
  | G4:1.5 F4:.5 D4:1 B3:1 | F4:1.5 E4:.5 C4:1 A3:1 | C4:1 D4:.5 E4:.5 F4:.5 E4:.5 C4:1 | A3:3 -:1`,
  BEATS,
)

const ANSWER_SONG = 'F C G Am F G Am Dm'
const ANSWER = tune(
  `C5:1 A4:.5 C5:.5 D5:1^ C5:1 | G4:1 A4:.5 B4:.5 C5:2 | B4:1 G4:.5 B4:.5 D5:1^ B4:1 | (B4)A4:3 -:1
  | C5:1 A4:.5 C5:.5 D5:1 E5:1^ | D5:1 B4:.5 C5:.5 D5:1 B4:1 | C5:1 B4:.5 A4:.5 G4:1 E4:1 | F4:1 E4:1 D4:1.5 -:.5`,
  BEATS,
)

const CAMP_SONG = 'Dm Am F G Dm F C Dm'
/** De noche, en el campamento: la lira sola. */
const CAMP = tune(
  `D4:.5 F4:.5 A4:1^ G4:.5 F4:.5 G4:1 | E4:.5 G4:.5 A4:1 E4:2 | F4:.5 A4:.5 C5:1^ B4:.5 A4:.5 G4:1 | D4:.5 G4:.5 B4:1 A4:2
  | D5:1^ C5:.5 A4:.5 C5:1 A4:.5 G4:.5 | A4:1 G4:.5 F4:.5 G4:1 F4:.5 E4:.5 | G4:1 E4:.5 F4:.5 G4:.5 F4:.5 E4:1 | D4:4`,
  BEATS,
)

const [INTRO, A, A2, B, A3, C, B2, A4, OUTRO] = [0, 4, 12, 20, 28, 36, 44, 52, 60]

export const romanos: Piece = {
  tempo: 92,
  beats: BEATS,
  bars: 64,
  tail: 4,
  room: { low: 2, mid: 1.6, high: 0.8, gap: 0.024 },
  compose(band) {
    band.track('trompas', { loud: -20.5, room: 0.3, eq: [highpass(110)] }, (put) => {
      band.sing(put, HORNS, CALL, { bar: INTRO, force: 0.85 })
      band.sing(put, HORNS, THEME, { bar: A, force: 0.82 })
      band.sing(put, HORNS, THEME, { bar: A2, force: 0.95 })
      band.sing(put, HORNS, THEME.filter(({ at }) => at < 16), { bar: A3, force: 0.85 })
      band.sing(put, HORNS, THEME, { bar: A4 })
      band.sing(put, HORNS, ENDING, { bar: OUTRO, force: 0.95 })
    })
    band.track('segundas trompas', { loud: -25, room: 0.35, eq: [highpass(110)] }, (put) => {
      band.sing(put, HORNS, UNDER, { bar: A2, pan: 0.35, force: 0.8 })
      band.sing(put, HORNS, UNDER, { bar: A4, pan: 0.35, force: 0.85 })
      band.sing(put, HORNS, shift(ENDING, -5).filter(({ at }) => at < 8), { bar: OUTRO, pan: 0.35, force: 0.8 })
      // Por debajo de la flauta, notas largas y suaves.
      for (const tone of [1, 2]) band.sing(put, HORNS, held(ANSWER_SONG, CHORDS, tone, BEATS, 0.42), { bar: B2, pan: tone === 1 ? -0.4 : 0.4 })
    })
    band.track('flauta doble', { loud: -22.5, room: 0.35, eq: [highpass(200)] }, (put) => {
      band.sing(put, AULOS, ANSWER, { bar: B, pan: -0.15, force: 0.8 })
      band.sing(put, AULOS, shift(THEME.filter(({ at }) => at >= 16), 0), { bar: A3, pan: -0.15, force: 0.8 })
      band.sing(put, AULOS, ANSWER, { bar: B2, pan: -0.15, force: 0.9 })
      band.sing(put, AULOS, shift(THEME, 12), { bar: A4, pan: -0.25, force: 0.55 })
    })
    band.track('lira', { loud: -25.5, room: 0.3, eq: [highpass(90)] }, (put) => {
      const strum = '0 2 3 2 1 3 2 3'
      band.pluck(put, LYRE, broken('Dm Dm Dm Dm', CHORDS, '0 1 2 3 4 3 2 1', BEATS, 0.6), { bar: INTRO, pan: -0.2 })
      band.pluck(put, LYRE, broken(THEME_SONG, CHORDS, '0 . 3 2 1 . 3 2', BEATS, 0.6), { bar: A, pan: -0.2 })
      band.pluck(put, LYRE, broken(THEME_SONG, CHORDS, strum, BEATS, 0.7), { bar: A2, pan: -0.2 })
      band.pluck(put, LYRE, broken(ANSWER_SONG, CHORDS, '0 1 2 3 4 3 2 3', BEATS, 0.8), { bar: B, pan: -0.2 })
      band.pluck(put, LYRE, broken(THEME_SONG, CHORDS, strum, BEATS, 0.7), { bar: A3, pan: -0.2 })
      band.pluck(put, LYRE, broken(ANSWER_SONG, CHORDS, '0 1 2 3 4 3 2 3', BEATS, 0.8), { bar: B2, pan: -0.2 })
      band.pluck(put, LYRE, broken(THEME_SONG, CHORDS, strum, BEATS, 0.8), { bar: A4, pan: -0.2 })
    })
    band.track('lira sola', { loud: -22.5, room: 0.4, eq: [highpass(90)] }, (put) => {
      band.pluck(put, LYRE, CAMP, { bar: C, force: 1 }, { ring: 1.8 })
      band.pluck(put, LYRE, broken(CAMP_SONG, CHORDS, '0 . . 1 . . 2 .', BEATS, 0.5), { bar: C, pan: -0.15 }, { ring: 2 })
    })
    band.track('trompas graves', { loud: -26, room: 0.25, eq: [highpass(45), lowpass(1500)] }, (put) => {
      const step = '0 . 1 .'
      for (const [bar, song, force] of [[A, THEME_SONG, 0.6], [A2, THEME_SONG, 0.75], [A3, THEME_SONG, 0.65], [A4, THEME_SONG, 0.8]] as const) band.sing(put, HORNS, broken(song, BASS, step, BEATS, 0.9), { bar, pan: 0.15, force })
      band.sing(put, HORNS, held(ANSWER_SONG, BASS, 0, BEATS, 0.5), { bar: B, pan: 0.15 })
      band.sing(put, HORNS, held(ANSWER_SONG, BASS, 0, BEATS, 0.6), { bar: B2, pan: 0.15 })
      band.sing(put, HORNS, held('Dm Dm Dm Dm', BASS, 0, BEATS, 0.5), { bar: INTRO, pan: 0.15 })
      band.sing(put, HORNS, held(CAMP_SONG, BASS, 0, BEATS, 0.35), { bar: C, pan: 0.15 })
      band.sing(put, HORNS, held('Dm Dm Dm Dm', BASS, 0, BEATS, 0.7), { bar: OUTRO, pan: 0.15 })
    })
    band.track('tambor de guerra', { loud: -23.5, room: 0.3, eq: [highpass(36)] }, (put) => {
      band.drum(put, WAR_DRUM, ['X.......', 'X.....xx'], { bar: INTRO, bars: 4, force: 0.7 })
      band.drum(put, WAR_DRUM, ['X...x...', 'X...x..x'], { bar: A, bars: 8, force: 0.8 })
      band.drum(put, WAR_DRUM, ['X..xX...', 'X..xX..x'], { bar: A2, bars: 8, force: 0.9 })
      band.drum(put, WAR_DRUM, 'x.......', { bar: B, bars: 8, force: 0.7 })
      band.drum(put, WAR_DRUM, ['X...x...', 'X...x..x'], { bar: A3, bars: 8, force: 0.85 })
      band.drum(put, WAR_DRUM, ['x.......', '........'], { bar: C, bars: 8, force: 0.5 })
      band.drum(put, WAR_DRUM, ['X.......', 'X.....x.'], { bar: B2, bars: 8, force: 0.8 })
      band.drum(put, WAR_DRUM, ['X..xX...', 'X..xX.xx'], { bar: A4, bars: 8 })
      band.drum(put, WAR_DRUM, ['X.......', 'X.....xx', 'X...X...', 'X.......'], { bar: OUTRO, bars: 4 })
    })
    band.track('tambores de marcha', { loud: -26, room: 0.3, eq: [highpass(70), bell(400, 1, -2)] }, (put) => {
      const walk = ['x.oox.o.x.oox.oo', 'x.oox.o.x.ooxoxx']
      band.drum(put, MARCH_DRUM, walk, { bar: A, bars: 8, pan: 0.25, force: 0.6 })
      band.drum(put, MARCH_DRUM, walk, { bar: A2, bars: 8, pan: 0.25, force: 0.85 })
      band.drum(put, MARCH_DRUM, walk, { bar: A3, bars: 8, pan: 0.25, force: 0.7 })
      band.drum(put, MARCH_DRUM, ['x...x...x...x.oo'], { bar: B2, bars: 8, pan: 0.25, force: 0.6 })
      band.drum(put, MARCH_DRUM, ['XoxoXoxoXoxoXoxx', 'XoxoXoxoXoxxXxXx'], { bar: A4, bars: 8, pan: 0.25, force: 0.9 })
      band.drum(put, MARCH_DRUM, ['X...x...x...x...', 'X.......x.x.xxxx', 'X.......X.......', 'X...............'], { bar: OUTRO, bars: 4, pan: 0.25, force: 0.9 })
    })
    band.track('pandero', { loud: -29, room: 0.35, eq: [highpass(60)] }, (put) => {
      for (const [bar, force] of [[B, 0.8], [C, 0.45], [B2, 1]] as const) {
        band.drum(put, FRAME_LOW, 'x..x..x.', { bar, bars: 8, pan: -0.35, force })
        band.drum(put, FRAME_EDGE, '..o.x..o', { bar, bars: 8, pan: -0.35, force: force * 0.6 })
      }
    })
    band.track('correajes', { loud: -35, room: 0.25 }, (put) => {
      for (const [bar, force] of [[A, 0.6], [A2, 0.85], [A3, 0.8], [A4, 1]] as const) band.drum(put, HARNESS, 'x.x.x.x.', { bar, bars: 8, pan: -0.3, force })
    })
    band.track('escudos', { loud: -28.5, room: 0.4 }, (put) => {
      for (const [bar, force] of [[A2, 0.7], [A4, 1]] as const) for (const side of [-0.6, 0.6]) band.drum(put, STOMP, '..X...X.', { bar, bars: 8, pan: side, force })
      band.drum(put, STOMP, ['X.......', '........', 'X...X...', 'X.......'], { bar: OUTRO, bars: 4, pan: 0 })
    })
  },
}

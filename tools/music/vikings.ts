/** «Remos en la niebla»: compás de remo en re menor para arpa de crin, cuernos largos, coro y tambores graves. */
import type { Piece } from './band.ts'
import { FRAME_EDGE, FRAME_LOW, OARS, STOMP, WAR_DRUM } from './drums.ts'
import { CHOIR, formants, type PluckSound, type VoiceSound } from './instruments.ts'
import { broken, held, shift, tune, type Chords } from './score.ts'
import { highpass, lowpass } from './sound.ts'

/** El compás va en seis corcheas: tres para echar el remo atrás y tres para tirar. */
const BEATS = 6
const CHORDS: Chords = {
  Dm: 'D3 A3 D4 F4 A4',
  C: 'C3 G3 C4 E4 G4',
  F: 'F3 C4 F4 A4 C5',
  Bb: 'Bb2 F3 Bb3 D4 F4',
  Gm: 'G2 D3 G3 Bb3 D4',
  Am: 'A2 E3 A3 C4 E4',
}
const BASS: Chords = { Dm: 'D2 A2', C: 'C2 G2', F: 'F2 C3', Bb: 'Bb1 F2', Gm: 'G1 D2', Am: 'A1 E2' }

/** Arpa de crin: dos cuerdas que se frotan a la vez con un arco basto. */
const HORSEHAIR: VoiceSound = {
  harmonics: 30,
  spectrum: (n, freq, level) => (n ** -0.55 / (1 + (freq / (2700 + 3000 * level)) ** 2.6)) * (0.3 + formants(freq, [[330, 110, 0.8], [720, 190, 0.8], [1500, 380, 0.6], [2900, 600, 0.45]])),
  attack: 0.065,
  release: 0.1,
  glide: 0.028,
  tongue: 0.3,
  scoop: 0.5,
  vibrato: [4.9, 9, 0.45],
  hiss: 0.07,
  voices: 2,
  spread: 8,
}
/** Cuernos largos de bronce, oscuros y lentos. */
const LUR: VoiceSound = {
  harmonics: 22,
  spectrum: (n, freq, level) => (n ** -0.3 / (1 + (freq / (450 + 2300 * level ** 1.7)) ** 2.8)) * (0.35 + formants(freq, [[400, 260, 1], [1050, 460, 0.45], [2200, 600, 0.15]])),
  attack: 0.075,
  release: 0.16,
  glide: 0.03,
  tongue: 0.45,
  scoop: 0.7,
  vibrato: [4.3, 9, 0.7],
  breath: 0.035,
  hiss: 0.02,
  voices: 2,
  spread: 7,
}
/** Lira del norte, de cuerdas de tripa. */
const NORTH_LYRE: PluckSound = { decay: 2, dull: 0.42, pick: 0.27, snap: 3800, body: [[165, 3, 0.6], [350, 4, 0.4], [760, 3, 0.2]] }

const ROW = tune(
  `D4:2^ E4:1 F4:2 E4:1 | D4:3 A3:3 | C4:2^ D4:1 E4:2 C4:1 | (E4)D4:5 -:1
  | F4:2^ G4:1 A4:2^ G4:1 | F4:2 E4:1 D4:3 | C4:2^ E4:1 G4:1 F4:1 E4:1 | (E4)D4:5 -:1`,
  BEATS,
)
/** Otra vuelta de lo mismo, más adornada. */
const ROW_AGAIN = tune(
  `D4:1^ D4:1 E4:1 F4:1 G4:1 E4:1 | (E4)D4:3 A3:2 C4:1 | C4:1^ D4:1 E4:1 G4:1 E4:1 C4:1 | (E4)D4:5 -:1
  | F4:1^ F4:1 G4:1 A4:2^ C5:1 | A4:1 G4:1 F4:1 D4:3 | C4:1^ E4:1 F4:1 G4:1 F4:1 E4:1 | (E4)D4:5 -:1`,
  BEATS,
)

const SEA_SONG = 'Dm C F Am Bb F C Dm'
/** Los cuernos, de barco a barco. */
const SEA = tune(
  `D4:3^ A4:3^ | G4:2 F4:1 E4:3 | F4:3^ C5:3^ | A4:5 -:1
  | Bb4:3^ A4:2 G4:1 | F4:2 G4:1 A4:3 | G4:2^ F4:1 E4:2 C4:1 | D4:5 -:1`,
  BEATS,
)
const FAR_CALL = tune('-:6 | D4:3 A4:3^ | A4:5 -:1 | -:6 | D4:3 A4:2^ G4:1 | A4:3 E4:2 -:1 | -:6 | -:6', BEATS)

const HEARTH_SONG = 'Dm Bb F C Gm Dm Am Dm'
/** Junto al fuego: la lira sola y las voces muy bajas. */
const HEARTH = tune(
  `A4:2 F4:1 D4:3 | F4:2 G4:1 F4:2 D4:1 | A4:2 C5:1 A4:3 | G4:2 E4:1 C4:3
  | Bb4:2 A4:1 G4:3 | A4:2 F4:1 D4:3 | E4:2 G4:1 E4:2 C4:1 | D4:6`,
  BEATS,
)
const LAST_CALL = tune('D4:3 A4:3^ | G4:2 F4:1 E4:3 | D4:6 | -:6 | D4:6^ | -:6', BEATS)

const [INTRO, A, A2, B, A3, C, C2, B2, A4, OUTRO] = [0, 8, 16, 24, 32, 40, 48, 56, 64, 72]

export const vikingos: Piece = {
  tempo: 196,
  beats: BEATS,
  bars: 78,
  tail: 5,
  room: { low: 2.7, mid: 2.1, high: 0.9, gap: 0.034 },
  compose(band) {
    band.track('arpa de crin', { loud: -21.5, room: 0.32, eq: [highpass(120)] }, (put) => {
      band.sing(put, HORSEHAIR, ROW, { bar: A, pan: -0.1, force: 0.75 })
      band.sing(put, HORSEHAIR, ROW_AGAIN, { bar: A2, pan: -0.1, force: 0.8 })
      band.sing(put, HORSEHAIR, ROW, { bar: A3, pan: -0.1, force: 0.9 })
      band.sing(put, HORSEHAIR, ROW_AGAIN, { bar: A4, pan: -0.1, force: 1 })
      // Con los cuernos, empuja con la misma nota una y otra vez.
      for (const [bar, force] of [[B, 0.4], [B2, 0.5]] as const) band.sing(put, HORSEHAIR, broken(SEA_SONG, CHORDS, '2 1 2 3 2 1', BEATS, 0.9), { bar, pan: -0.35, force })
    })
    band.track('bordón', { loud: -28.5, room: 0.3, eq: [highpass(60), lowpass(3500)] }, (put) => {
      // La segunda cuerda del arpa no cambia nunca de nota.
      for (const tone of [0, 1]) {
        band.sing(put, HORSEHAIR, held('Dm Dm Dm Dm Dm Dm Dm Dm', CHORDS, tone, BEATS, 0.4), { bar: INTRO, pan: tone ? 0.3 : -0.3 })
        for (const bar of [A, A2, A3, A4]) band.sing(put, HORSEHAIR, held('Dm Dm Dm Dm Dm Dm Dm Dm', CHORDS, tone, BEATS, 0.5), { bar, pan: tone ? 0.3 : -0.3 })
        band.sing(put, HORSEHAIR, held('Dm Dm Dm Dm Dm', CHORDS, tone, BEATS, 0.45), { bar: OUTRO, pan: tone ? 0.3 : -0.3 })
      }
    })
    band.track('cuernos', { loud: -21.5, room: 0.45, eq: [highpass(90)] }, (put) => {
      band.sing(put, LUR, FAR_CALL, { bar: INTRO, pan: 0.45, force: 0.5 })
      band.sing(put, LUR, SEA, { bar: B, pan: 0.1, force: 0.85 })
      band.sing(put, LUR, SEA, { bar: B2, pan: 0.1, force: 1 })
      band.sing(put, LUR, LAST_CALL, { bar: OUTRO, pan: 0.45, force: 0.6 })
    })
    band.track('cuernos graves', { loud: -25.5, room: 0.4, eq: [highpass(50), lowpass(1600)] }, (put) => {
      for (const [bar, force] of [[B, 0.6], [B2, 0.8]] as const) {
        band.sing(put, LUR, held(SEA_SONG, BASS, 0, BEATS, 0.9), { bar, pan: -0.2, force })
        band.sing(put, LUR, held(SEA_SONG, CHORDS, 1, BEATS, 0.8), { bar, pan: 0.3, force: force * 0.8 })
      }
    })
    band.track('coro', { loud: -23.5, room: 0.45, eq: [highpass(80)] }, (put) => {
      band.sing(put, CHOIR, held('Dm Dm Dm Dm Dm Dm Dm Dm', CHORDS, 0, BEATS, 0.35), { bar: INTRO, pan: 0.1 })
      // Todos la misma melodía, unos una quinta por encima de otros, como se cantaba en el norte.
      band.sing(put, CHOIR, shift(ROW, -12), { bar: A2, pan: -0.25, force: 0.65 })
      for (const [bar, force] of [[A3, 0.75], [A4, 1]] as const) {
        band.sing(put, CHOIR, shift(ROW, -12), { bar, pan: -0.3, force })
        band.sing(put, CHOIR, shift(ROW, -5), { bar, pan: 0.3, force: force * 0.62 })
      }
      for (const tone of [0, 1]) {
        band.sing(put, CHOIR, held(HEARTH_SONG, CHORDS, tone, BEATS, 0.34), { bar: C, pan: tone ? 0.35 : -0.35 })
        band.sing(put, CHOIR, held(HEARTH_SONG, CHORDS, tone, BEATS, 0.45), { bar: C2, pan: tone ? 0.35 : -0.35 })
        band.sing(put, CHOIR, held(SEA_SONG, CHORDS, tone + 1, BEATS, 0.6), { bar: B2, pan: tone ? 0.35 : -0.35 })
      }
      band.sing(put, CHOIR, held('Dm Dm Dm Dm Dm', CHORDS, 0, BEATS, 0.4), { bar: OUTRO, pan: 0.1 })
    })
    band.track('lira', { loud: -23, room: 0.4, eq: [highpass(80)] }, (put) => {
      for (const bar of [C, C2]) {
        band.pluck(put, NORTH_LYRE, HEARTH, { bar, pan: 0.05 }, { ring: 1.6 })
        band.pluck(put, NORTH_LYRE, broken(HEARTH_SONG, CHORDS, '0 . 1 2 . 1', BEATS, 0.55), { bar, pan: -0.15 }, { ring: 1.8 })
      }
      band.pluck(put, NORTH_LYRE, broken('Dm Dm Dm Dm', CHORDS, '0 1 2 . 1 .', BEATS, 0.5), { bar: INTRO + 4, pan: -0.15 }, { ring: 1.8 })
    })
    band.track('tambor de guerra', { loud: -23.5, room: 0.32, eq: [highpass(42)] }, (put) => {
      band.drum(put, WAR_DRUM, ['X.....', '......'], { bar: INTRO, bars: 4, force: 0.55 })
      band.drum(put, WAR_DRUM, ['X.....', 'X....x'], { bar: INTRO + 4, bars: 4, force: 0.65 })
      band.drum(put, WAR_DRUM, ['X..x..', 'X..x.x'], { bar: A, bars: 8, force: 0.75 })
      band.drum(put, WAR_DRUM, ['X..x..', 'X..x.x'], { bar: A2, bars: 8, force: 0.85 })
      band.drum(put, WAR_DRUM, ['X.xX..', 'X.xX.x'], { bar: B, bars: 8, force: 0.9 })
      band.drum(put, WAR_DRUM, ['X..x..', 'X.xx.x'], { bar: A3, bars: 8, force: 0.9 })
      band.drum(put, WAR_DRUM, ['x.....', '......'], { bar: C, bars: 8, force: 0.45 })
      band.drum(put, WAR_DRUM, ['x.....', 'x....o'], { bar: C2, bars: 8, force: 0.6 })
      band.drum(put, WAR_DRUM, ['X.xX..', 'X.xXxx'], { bar: B2, bars: 8 })
      band.drum(put, WAR_DRUM, ['X.xX.x', 'X.xXxx'], { bar: A4, bars: 8 })
      band.drum(put, WAR_DRUM, ['X.....', 'X.....', 'X.....', '......', 'X.....', '......'], { bar: OUTRO, bars: 6, force: 0.8 })
    })
    band.track('pandero', { loud: -27, room: 0.35, eq: [highpass(70)] }, (put) => {
      for (const [bar, force] of [[A, 0.6], [A2, 0.75], [B, 0.8], [A3, 0.9], [B2, 1], [A4, 1]] as const) {
        band.drum(put, FRAME_LOW, ['x.o.x.o.x.o.', 'x.o.x.oox.xo'], { bar, bars: 8, pan: 0.4, force })
        band.drum(put, FRAME_EDGE, ['....o.....o.', '....o...o.oo'], { bar, bars: 8, pan: 0.4, force: force * 0.6 })
      }
      band.drum(put, FRAME_LOW, 'o.....', { bar: C2, bars: 8, pan: 0.4, force: 0.7 })
    })
    band.track('remos', { loud: -33.5, room: 0.4 }, (put) => {
      band.drum(put, OARS, 'x..o..', { bar: INTRO + 4, bars: 4, pan: -0.35, force: 0.45 })
      for (const [bar, force] of [[A, 0.5], [A2, 0.6], [B, 0.75], [A3, 0.75], [B2, 0.9], [A4, 1]] as const) for (const side of [-0.5, 0.5]) band.drum(put, OARS, 'x..o..', { bar, bars: 8, pan: side, force })
    })
    band.track('pisadas', { loud: -27, room: 0.45 }, (put) => {
      for (const [bar, force] of [[A3, 0.75], [B2, 0.85], [A4, 1]] as const) for (const side of [-0.6, 0.55]) band.drum(put, STOMP, '...X..', { bar, bars: 8, pan: side, force })
    })
  },
}

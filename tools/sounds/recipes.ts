/**
 * Las recetas de todos los ruidos del juego. No hay ninguna grabación: cada golpe es la suma de
 * lo que vibra (madera, piedra o metal) y del chasquido del choque.
 *
 * Los avisos usan solo las notas re y la, que encajan con la música de las tres civilizaciones.
 */
import { FRAME_LOW, HARNESS, MARCH_DRUM, STOMP, strike, WAR_DRUM, type DrumSound } from '../music/drums.ts'
import { CHOIR, pluck, sing, type Sung } from '../music/instruments.ts'
import { HORNS, LYRE } from '../music/romans.ts'
import { bell, echo, highpass, lowpass, type Chance, type Signal } from '../music/sound.ts'
import { breeze, fall, hill, line, Mix, whistle, type Curve } from './kit.ts'

export interface Recipe {
  /** Cuántas veces se hace: cada una sale algo distinta, para que no canse. */
  takes: number
  make(luck: Chance, take: number): Signal
}

// --- Materiales ---

/** Un trozo de madera: cuanto más grande, más grave y más tarda en callarse. */
const wood = (freq: number, ring: number, snap = 1): DrumSound => ({ freq, modes: [[1, 0.55, ring * 0.85], [1.61, 0.5, ring * 0.7], [2.32, 0.5, ring], [3.05, 0.36, ring * 0.6], [3.87, 0.34, ring * 0.75], [5.24, 0.24, ring * 0.45], [6.71, 0.16, ring * 0.35]], bend: [0.14, 0.01], hit: [freq * 2.5, 5600, snap * 1.5, 0.055] })
/** Piedra: casi no vibra y chasca mucho. */
const stone = (freq: number, ring: number): DrumSound => ({ freq, modes: [[1, 0.4, ring], [1.47, 0.42, ring * 1.2], [2.09, 0.3, ring * 0.8], [2.87, 0.2, ring * 0.55]], hit: [freq * 0.75, 10_000, 1, 0.03] })
/** Una hoja de metal: muchas vibraciones que no casan entre ellas y cada una se calla a su aire. */
const blade = (luck: Chance, freq: number, ring: number, snap = 1): DrumSound => ({
  freq,
  modes: [1, 1.24, 1.53, 1.78, 2.17, 2.46, 2.91, 3.32, 3.77, 4.3, 4.9].map((ratio, k) => [luck.around(ratio, 0.04), luck.around([0.3, 0.26, 0.36, 0.24, 0.32, 0.2, 0.24, 0.16, 0.16, 0.1, 0.08][k]!, 0.35), (ring * luck.range(0.3, 1.15)) / (1 + k * 0.09)] as const),
  hit: [1800, 11_500, snap * 1.8, 0.03],
})
/** Tierra: un golpe sordo y un crujido. */
const soil = (luck: Chance, force = 1): Signal =>
  new Mix(0.3)
    .add(strike({ freq: 92, modes: [[1, 0.8, 0.08], [1.7, 0.35, 0.05]], bend: [0.35, 0.02], hit: [180, 1500, 0.7, 0.05] }, force, luck))
    .scatter(luck, 0.004, 0.13, line([0, 420], [0.13, 90]), () => crumb(luck, 700, 3600), (t) => 1.7 * fall(0.001, 0.22)(t)).out
/** Una miga: el ruidito de una china o de una astilla. */
const crumb = (luck: Chance, low: number, high: number): Signal => {
  const seconds = luck.range(0.004, 0.018)
  const freq = low * (high / low) ** luck.range(0, 1)
  return breeze(luck, seconds * 2, () => freq, 2.2, fall(0.0005, seconds))
}
/** Cosas que se rozan: ropa, hojas, papel. */
const rustle = (luck: Chance, seconds: number, low: number, high: number, flutter: number, swell = hill(seconds, 0.7)): Signal => {
  const beats = Array.from({ length: Math.ceil(seconds * flutter) + 2 }, () => luck.range(0.15, 1))
  const shake: Curve = (t) => {
    const at = t * flutter
    const k = Math.floor(at)
    return beats[k]! + (beats[k + 1]! - beats[k]!) * (at - k)
  }
  return new Mix(seconds).add(breeze(luck, seconds, () => Math.sqrt(low * high), 0.6, (t) => shake(t) * swell(t))).through(highpass(low), lowpass(high)).out
}

// --- Música de los avisos ---

const D3 = 50
const A3 = 57
const D4 = 62
const E4 = 64
const A4 = 69
const D5 = 74
const A5 = 81

const lyre = (luck: Chance, notes: readonly (readonly [at: number, pitch: number, force: number])[], ring = 1.1): Signal => {
  const mix = new Mix(notes.at(-1)![0] + ring)
  for (const [at, pitch, force] of notes) mix.add(pluck(LYRE, pitch, ring, force, luck), at)
  return mix.out
}
const sung = (notes: readonly (readonly [at: number, length: number, pitch: number, force: number])[]): Sung[] => notes.map(([at, length, pitch, force]) => ({ at, length, pitch, force }))
/** Le pone el eco de un patio. */
const hall = (signal: Signal, amount: number, tail = 0.9): Signal => {
  const dry = new Float32Array(signal.length + Math.round(tail * 44_100))
  dry.set(signal)
  const [left, right] = echo([dry, dry], { low: tail, mid: tail * 0.85, high: tail * 0.5, gap: 0.018 })
  return dry.map((value, i) => value + ((left[i]! + right[i]!) / 2) * amount)
}

// --- Las recetas ---

export const RECIPES = {
  // Trabajar.
  hacha: {
    takes: 4,
    make: (luck) =>
      new Mix(0.4)
        .add(strike(wood(luck.range(168, 215), 0.2, 1.25), 0.95, luck))
        .add(strike(wood(luck.range(620, 760), 0.06, 0.7), 0.5, luck), 0.002, 0.5)
        .scatter(luck, 0.015, 0.12, () => 55, () => crumb(luck, 1800, 5200), fall(0.001, 0.16)).out,
  },
  pico: {
    takes: 4,
    make: (luck) =>
      new Mix(0.4)
        .add(strike(stone(luck.range(2050, 2750), 0.24), 0.8, luck))
        .add(strike({ freq: luck.range(150, 185), modes: [[1, 0.8, 0.09], [2.4, 0.3, 0.05]], hit: [250, 1600, 0.8, 0.04] }, 0.9, luck), 0, 0.9)
        .scatter(luck, 0.05, 0.3, line([0, 70], [0.25, 12]), () => crumb(luck, 1500, 6000), fall(0.001, 0.4)).out,
  },
  azada: { takes: 3, make: (luck) => soil(luck) },
  bayas: { takes: 3, make: (luck) => new Mix(0.34).add(rustle(luck, 0.3, 2300, 8500, 34)).scatter(luck, 0.05, 0.26, () => 24, () => crumb(luck, 1200, 3200)).out },
  martillo: {
    takes: 4,
    make: (luck) =>
      new Mix(0.26)
        .add(strike(wood(luck.range(330, 430), 0.15, 1.1), 0.9, luck))
        .add(strike({ freq: luck.range(2900, 3500), modes: [[1, 0.3, 0.2], [1.61, 0.22, 0.15], [2.4, 0.12, 0.1]], hit: [3000, 9000, 0.35, 0.012] }, 0.7, luck), 0.001, 0.45).out,
  },
  /** Cruje, cae y da en el suelo a los 1,1 segundos: lo mismo que tarda en verse. */
  arbol: {
    takes: 2,
    make: (luck) =>
      new Mix(2.5)
        .add(strike(wood(luck.range(190, 240), 0.16, 1.4), 1, luck), 0.02, 0.8)
        .scatter(luck, 0.06, 1.0, line([0, 9], [0.5, 26], [0.95, 70]), () => strike(wood(luck.range(260, 900), luck.range(0.03, 0.08), 1.2), luck.range(0.3, 0.7), luck), line([0, 0.55], [1, 0.3]))
        .add(breeze(luck, 1.25, line([0, 500], [1.1, 1700]), 0.7, line([0, 0], [0.4, 0.12], [1.08, 0.75], [1.2, 0])))
        .add(strike({ freq: 58, modes: [[1, 1, 0.42], [1.8, 0.4, 0.2]], bend: [0.7, 0.05], hit: [70, 900, 1.2, 0.16] }, 1, luck), 1.1, 1.5)
        .add(rustle(luck, 1.1, 1600, 7500, 30, fall(0.03, 1.5)), 1.08, 1.1)
        .scatter(luck, 1.12, 1.9, line([0, 45], [0.6, 6]), () => strike(wood(luck.range(350, 1300), 0.03, 1.2), luck.range(0.2, 0.6), luck), fall(0.001, 1.1)).out,
  },

  // Pelear.
  espada: {
    takes: 6,
    make: (luck, take) => {
      const mix = new Mix(0.8)
      // Unas veces choca hoja con hoja y otras, hoja con escudo.
      const shield = take % 3 === 2
      mix.add(strike(blade(luck, luck.range(1500, 2050), shield ? 0.2 : 0.5), 0.9, luck), 0, shield ? 0.35 : 0.7)
      if (!shield) mix.add(strike(blade(luck, luck.range(2300, 3100), 0.42), 0.8, luck), luck.range(0, 0.004), 0.6)
      mix.add(strike(wood(luck.range(230, 310), shield ? 0.19 : 0.08, 1.1), 0.9, luck), 0.001, shield ? 1.15 : 0.5)
      if (take % 3 === 1) mix.add(breeze(luck, 0.2, line([0, 3400], [0.18, 6800]), 2.4, fall(0.03, 0.26)), 0.012, 1.5)
      return mix.out
    },
  },
  arco: {
    takes: 4,
    make: (luck) =>
      new Mix(0.34)
        .add(strike({ freq: luck.range(128, 165), modes: [[1, 0.7, 0.16], [2.03, 0.45, 0.11], [3.1, 0.3, 0.08], [4.2, 0.2, 0.05]], bend: [0.25, 0.012], hit: [1100, 5200, 0.7, 0.012] }, 0.8, luck))
        .add(breeze(luck, 0.3, line([0, 4200], [0.25, 1500]), 1.1, fall(0.012, 0.3)), 0.004, 0.75).out,
  },
  flecha: {
    takes: 4,
    make: (luck) => {
      const buzz = luck.range(230, 290)
      return new Mix(0.26)
        .add(strike(wood(luck.range(240, 330), 0.1, 1.3), 0.9, luck))
        .add(whistle(0.2, () => buzz, (t) => fall(0.002, 0.2)(t) * (0.55 + 0.45 * Math.cos(t * 190)), 0.6), 0.002, 0.2).out
    },
  },
  catapulta: {
    takes: 2,
    make: (luck) =>
      new Mix(1)
        .add(strike({ freq: luck.range(66, 74), modes: [[1, 1, 0.3], [2.1, 0.6, 0.16], [3.3, 0.35, 0.1]], bend: [0.4, 0.03], hit: [160, 2600, 1, 0.05] }, 1, luck))
        .add(strike(wood(luck.range(150, 180), 0.16, 1.2), 1, luck), 0.012, 0.9)
        .add(breeze(luck, 0.75, line([0, 1150], [0.7, 380]), 1, fall(0.06, 0.85)), 0.02, 1.1)
        .scatter(luck, 0.12, 0.7, line([0, 26], [0.5, 9]), () => strike(wood(luck.range(320, 700), 0.05, 0.8), 0.35, luck), fall(0.001, 1)).out,
  },
  piedra: {
    takes: 3,
    make: (luck) =>
      new Mix(1.2)
        .add(strike({ freq: luck.range(52, 62), modes: [[1, 1.2, 0.42], [1.9, 0.5, 0.2]], bend: [0.9, 0.05], hit: [60, 1100, 1.4, 0.2] }, 1, luck), 0, 1.2)
        .add(strike(stone(luck.range(800, 1100), 0.06), 0.9, luck), 0.001, 0.7)
        .scatter(luck, 0.02, 1, line([0, 150], [0.3, 50], [0.9, 9]), () => (luck.range(0, 1) < 0.3 ? strike(stone(luck.range(700, 2200), 0.05), 0.5, luck) : crumb(luck, 600, 4200)), (t) => 2 * fall(0.001, 1.4)(t)).out,
  },
  /** Un edificio que se viene abajo: cruje, retumba y siguen cayendo trozos. */
  derrumbe: {
    takes: 2,
    make: (luck) =>
      new Mix(3.1)
        .add(strike(wood(luck.range(150, 190), 0.2, 1.4), 1, luck), 0, 1)
        .add(strike(wood(luck.range(230, 280), 0.14, 1.4), 0.9, luck), 0.11, 0.8)
        .add(breeze(luck, 2.6, line([0, 240], [2.4, 95]), 0.8, line([0, 0], [0.16, 1], [0.7, 0.7], [2.5, 0])), 0.05, 2.6)
        .add(strike({ freq: 48, modes: [[1, 1.2, 0.7]], bend: [0.6, 0.08], hit: [50, 500, 1, 0.3] }, 1, luck), 0.2, 1.3)
        .scatter(luck, 0.08, 2.7, line([0, 46], [0.6, 30], [1.6, 9], [2.6, 3]), () => (luck.range(0, 1) < 0.55 ? strike(wood(luck.range(120, 620), luck.range(0.05, 0.13), 1.2), luck.range(0.4, 1), luck) : strike(stone(luck.range(420, 1500), 0.05), luck.range(0.3, 0.9), luck)), line([0, 0.9], [0.8, 0.65], [2.6, 0.25]))
        .scatter(luck, 0.2, 2.9, line([0, 90], [2.6, 12]), () => crumb(luck, 700, 4500), line([0, 0.8], [2.7, 0.3]))
        .add(breeze(luck, 2.8, () => 2600, 0.6, line([0, 0], [0.4, 0.22], [2.7, 0])), 0.1).out,
  },
  /** Un edificio en llamas: un soplo grave y muchos chasquidos. */
  fuego: {
    takes: 3,
    make: (luck) =>
      new Mix(1.7)
        .add(breeze(luck, 1.7, line([0, 190], [0.8, 260], [1.7, 200]), 0.8, (t) => hill(1.7, 0.8)(t) * 0.8))
        .scatter(luck, 0.05, 1.55, () => 42, () => crumb(luck, 900, 6500), hill(1.7, 0.4))
        .scatter(luck, 0.1, 1.4, () => 5, () => strike(wood(luck.range(700, 1700), 0.03, 1.6), luck.range(0.4, 0.9), luck), () => 0.7).out,
  },
  /** Alguien cae: las rodillas, el cuerpo y las hebillas. */
  caida: {
    takes: 4,
    make: (luck) => {
      const late = luck.range(0.13, 0.19)
      return new Mix(0.55)
        .add(strike({ freq: luck.range(105, 125), modes: [[1, 0.8, 0.07]], bend: [0.3, 0.02], hit: [150, 1100, 0.6, 0.04] }, 0.7, luck), 0, 0.6)
        .add(strike({ freq: luck.range(74, 88), modes: [[1, 1, 0.12], [1.8, 0.4, 0.07]], bend: [0.45, 0.025], hit: [120, 1300, 0.9, 0.07] }, 1, luck), late)
        .add(rustle(luck, 0.22, 500, 3200, 26), late - 0.05, 0.55)
        .add(strike(HARNESS, 0.6, luck), late + 0.01, 0.4).out
    },
  },
  /** Una tropa a pie: muchas pisadas que no caen del todo a la vez. */
  pasos: {
    takes: 4,
    make: (luck) => {
      const mix = new Mix(0.42)
      for (let k = 0; k < 9; k++) mix.add(strike({ freq: luck.range(85, 135), modes: [[1, 0.5, 0.045]], bend: [0.3, 0.02], hit: [240, 2300, 1, 0.045] }, luck.range(0.35, 0.9), luck), Math.max(0, luck.around(0.1, 0.9)))
      for (let k = 0; k < 3; k++) mix.add(strike(HARNESS, luck.range(0.2, 0.45), luck), luck.range(0.02, 0.2), 0.5)
      return mix.out
    },
  },
  /** Caballos al trote. */
  cascos: {
    takes: 4,
    make: (luck) => {
      const mix = new Mix(0.46)
      for (const at of [0, 0.075, 0.21, 0.285]) mix.add(strike({ freq: luck.range(170, 230), modes: [[1, 0.7, 0.08], [2.7, 0.45, 0.05]], bend: [0.25, 0.012], hit: [380, 3200, 1, 0.035] }, luck.range(0.6, 1), luck), Math.max(0, at + luck.range(-0.012, 0.012)))
      return mix.out
    },
  },

  // Mandar.
  clic: { takes: 1, make: (luck) => strike({ freq: 1080, modes: [[1, 0.6, 0.022], [1.93, 0.35, 0.014]], hit: [1500, 6500, 0.6, 0.008] }, 0.7, luck) },
  elegir_tropa: { takes: 3, make: (luck) => new Mix(0.24).add(strike(HARNESS, 0.6, luck), 0.015, 0.8).add(strike(STOMP, 0.45, luck), 0, 0.8).out },
  elegir_aldeano: { takes: 3, make: (luck) => new Mix(0.24).add(strike(wood(luck.range(430, 520), 0.05, 0.7), 0.5, luck)).add(strike(wood(luck.range(560, 640), 0.04, 0.7), 0.45, luck), 0.075, 0.8).out },
  elegir_edificio: { takes: 1, make: (luck) => new Mix(0.5).add(strike(FRAME_LOW, 0.5, luck)).add(strike(wood(300, 0.07, 0.6), 0.45, luck), 0.004, 0.7).out },
  orden: { takes: 3, make: (luck) => new Mix(0.4).add(strike(MARCH_DRUM, 0.42, luck)).add(strike(MARCH_DRUM, 0.62, luck), 0.085).out },
  /** Una hoja que sale de la vaina, y el tambor. */
  ataque: {
    takes: 2,
    make: (luck) =>
      new Mix(0.95)
        .add(breeze(luck, 0.3, line([0, 2500], [0.26, 7200]), 4, line([0, 0], [0.05, 0.5], [0.24, 1], [0.29, 0])), 0, 2)
        .add(strike(blade(luck, luck.range(2300, 2600), 0.4, 0.2), 0.7, luck), 0.2, 0.55)
        .add(strike(WAR_DRUM, 0.85, luck), 0.2, 0.9).out,
  },
  colocar: { takes: 2, make: (luck) => new Mix(0.4).add(strike(wood(luck.range(125, 145), 0.13, 1), 0.9, luck)).add(soil(luck, 0.7), 0.012, 0.6).out },
  /** Dos golpes sordos: eso no se puede. */
  error: { takes: 1, make: (luck) => new Mix(0.3).add(strike({ freq: 205, modes: [[1, 0.9, 0.08], [2.4, 0.3, 0.04]], hit: [300, 1700, 0.35, 0.014] }, 0.8, luck)).add(strike({ freq: 168, modes: [[1, 0.9, 0.1], [2.4, 0.3, 0.05]], hit: [260, 1500, 0.35, 0.014] }, 0.85, luck), 0.115).out },
  /** Un pergamino que se despliega: alguien va a hablar. */
  mensaje: { takes: 2, make: (luck) => new Mix(0.42).add(rustle(luck, 0.36, 1500, 7800, 40)).scatter(luck, 0.03, 0.3, () => 30, () => crumb(luck, 2500, 6500)).out },

  // Avisar.
  obra: {
    takes: 1,
    make: (luck) => hall(new Mix(1.7).add(strike(wood(360, 0.08, 1), 0.7, luck), 0, 0.7).add(strike(wood(390, 0.08, 1), 0.85, luck), 0.15, 0.8).add(lyre(luck, [[0, A4, 0.6], [0.13, D5, 0.75]]), 0.32, 0.8).out, 0.25),
  },
  listo: { takes: 2, make: (luck) => new Mix(0.5).add(strike(STOMP, 0.7, luck)).add(strike(HARNESS, 0.55, luck), 0.03, 0.7).add(strike(MARCH_DRUM, 0.4, luck), 0.12, 0.6).out },
  edad: {
    takes: 1,
    make: (luck) =>
      hall(
        new Mix(3)
          .add(sing(HORNS, sung([[0, 0.2, D4, 0.75], [0.22, 0.2, D4, 0.8], [0.44, 1.55, A4, 1]]), luck), 0)
          .add(sing(HORNS, sung([[0, 1.55, D4, 0.8]]), luck), 0.44, 0.6)
          .add(strike(WAR_DRUM, 0.8, luck), 0, 0.6)
          .add(strike(WAR_DRUM, 1, luck), 0.44, 0.8)
          .add(lyre(luck, [[0, D4, 0.6], [0.09, A4, 0.65], [0.18, D5, 0.7], [0.27, A5, 0.75]], 1.6), 0.5, 0.55).out,
        0.4,
        1.3,
      ),
  },
  /** El cuerno de guerra: algo va mal. */
  aviso: { takes: 1, make: (luck) => hall(new Mix(1.5).add(sing(HORNS, sung([[0, 0.24, D4, 0.9], [0.27, 0.75, A3, 1]]), luck)).add(strike(WAR_DRUM, 0.7, luck), 0.27, 0.45).out, 0.35, 1.1) },
  objetivo: { takes: 1, make: (luck) => hall(new Mix(2).add(strike(FRAME_LOW, 0.5, luck), 0, 0.5).add(lyre(luck, [[0, D4, 0.6], [0.1, A4, 0.65], [0.2, D5, 0.7], [0.34, A5, 0.85]], 1.5)).out, 0.3) },
  perdido: { takes: 1, make: (luck) => hall(new Mix(1.9).add(strike(WAR_DRUM, 0.6, luck), 0, 0.5).add(sing(HORNS, sung([[0, 0.4, A3, 0.6], [0.44, 0.9, D3, 0.65]]), luck)).out, 0.35, 1.1) },
  victoria: {
    takes: 1,
    make: (luck) => {
      const mix = new Mix(5.4)
      mix.add(sing(HORNS, sung([[0, 0.34, D4, 0.8], [0.36, 0.16, D4, 0.75], [0.54, 0.5, A4, 0.95], [1.08, 0.34, A4, 0.8], [1.44, 0.16, A4, 0.8], [1.62, 2.7, D5, 1]]), luck))
      mix.add(sing(HORNS, sung([[0, 0.5, D4, 0.7], [0.54, 0.5, E4, 0.7], [1.08, 2.7, A4, 0.85]]), luck), 0.54, 0.55)
      mix.add(sing(CHOIR, sung([[0, 2.7, D4, 0.9]]), luck), 1.62, 0.7).add(sing(CHOIR, sung([[0, 2.7, A3, 0.9]]), luck), 1.62, 0.7)
      for (const [at, force] of [[0, 0.8], [0.54, 0.85], [1.08, 0.8], [1.35, 0.6], [1.62, 1], [2.7, 0.7], [3.24, 0.9]] as const) mix.add(strike(WAR_DRUM, force, luck), at, 0.6)
      mix.add(lyre(luck, [[0, D4, 0.6], [0.1, A4, 0.65], [0.2, D5, 0.7], [0.3, A5, 0.8]], 1.8), 1.66, 0.5)
      return hall(mix.out, 0.45, 1.6)
    },
  },
  derrota: {
    takes: 1,
    make: (luck) => {
      const mix = new Mix(5.6)
      mix.add(sing(HORNS, sung([[0, 0.8, A3, 0.6], [0.95, 0.8, E4 - 12, 0.6], [1.9, 2.4, D3, 0.65]]), luck), 0.1, 0.8)
      mix.add(sing(CHOIR, sung([[0, 1.8, A3, 0.6], [1.9, 2.5, D3, 0.65]]), luck), 0.1, 0.9)
      for (const [at, force] of [[0.1, 0.7], [2, 0.8], [3.2, 0.5]] as const) mix.add(strike(WAR_DRUM, force, luck), at, 0.7)
      return hall(mix.out, 0.45, 1.6)
    },
  },

  // Lo que se oye de fondo.
  pajaro: {
    takes: 6,
    make: (luck, take) => {
      const mix = new Mix(2.2)
      const note = (at: number, seconds: number, from: number, to: number, force = 1, rich = 0.05) => mix.add(whistle(seconds, line([0, from], [seconds * 0.4, (from + to) / 2], [seconds, to]), hill(seconds, 0.6), rich), at, force)
      const high = luck.around(1, 0.08)
      if (take === 0 || take === 3) {
        // Dos notas que se repiten, como un carbonero.
        for (let k = 0; k < 4 + take / 3; k++) {
          note(k * 0.27, 0.11, 4500 * high, 4300 * high, 0.8)
          note(k * 0.27 + 0.13, 0.12, 3500 * high, 3350 * high)
        }
      } else if (take === 1 || take === 4) {
        // Un trino que crece.
        for (let k = 0; k < 15; k++) note(k * 0.07, 0.055, (5400 - k * 60) * high, (3700 - k * 40) * high, 0.35 + k * 0.045)
        note(1.12, 0.2, 3000 * high, 4600 * high, 0.9)
      } else {
        // Un mirlo: notas largas y aflautadas y un adorno al final.
        let at = 0
        for (const [seconds, from, to] of [[0.17, 2150, 2450], [0.12, 2700, 2300], [0.22, 1850, 1980], [0.14, 2350, 2900], [0.1, 2600, 2200]] as const) {
          note(at, luck.around(seconds, 0.15), luck.around(from, 0.06) * high, luck.around(to, 0.06) * high, 1, 0.12)
          at += seconds + luck.range(0.03, 0.08)
        }
        for (let k = 0; k < 5; k++) note(at + k * 0.045, 0.035, luck.range(4200, 6200), luck.range(4200, 6200), 0.3)
      }
      return hall(mix.out, 0.35, 0.7)
    },
  },
  /** Una paloma torcaz, a lo lejos. */
  paloma: {
    takes: 1,
    make: (luck) => {
      const mix = new Mix(2.6)
      for (const [at, seconds, force] of [[0, 0.2, 0.7], [0.3, 0.42, 1], [0.86, 0.4, 0.85], [1.42, 0.2, 0.7], [1.7, 0.3, 0.75]] as const) {
        const freq = line([0, 455], [seconds * 0.35, 500], [seconds, 470])
        mix.add(whistle(seconds, freq, hill(seconds, 0.7), 0.12), at, force).add(breeze(luck, seconds, freq, 6, hill(seconds, 0.7)), at, force * 1.2)
      }
      return hall(mix.out, 0.5, 0.9)
    },
  },
  /** El grito de un águila entre las peñas. */
  aguila: {
    takes: 2,
    make: (luck) => {
      const mix = new Mix(1.9)
      for (const [at, seconds] of [[0, 0.75], [0.95, 0.5]] as const) {
        const freq = line([0, 2300], [0.07, 3100], [seconds * 0.5, 2900], [seconds, 2150])
        const rough = luck.range(230, 280)
        mix.add(whistle(seconds, freq, (t) => hill(seconds, 0.45)(t) * (0.72 + 0.28 * Math.sin(t * rough)), 0.45), at, at ? 0.7 : 1).add(breeze(luck, seconds, freq, 5, hill(seconds, 0.6)), at, 0.9)
      }
      return hall(mix.out, 0.8, 1.4)
    },
  },
  viento: {
    takes: 2,
    make: (luck) => {
      const seconds = luck.range(4.2, 5)
      const [a, b, c] = [luck.range(260, 380), luck.range(480, 640), luck.range(300, 420)]
      const wobble = luck.range(2.2, 3.4)
      return new Mix(seconds)
        .add(breeze(luck, seconds, line([0, a], [seconds * 0.45, b], [seconds, c]), 1.6, (t) => hill(seconds, 1.5)(t) * (0.8 + 0.2 * Math.sin(t * wobble))))
        .add(breeze(luck, seconds, line([0, 900], [seconds * 0.5, 1700], [seconds, 1000]), 0.8, (t) => hill(seconds, 2)(t) * 0.3)).out
    },
  },
  /** El agua que llega a la orilla y se retira. */
  orilla: {
    takes: 3,
    make: (luck) => {
      const seconds = luck.range(2.8, 3.4)
      return new Mix(seconds)
        .add(breeze(luck, seconds, line([0, 380], [seconds * 0.4, 1250], [seconds, 520]), 0.6, line([0, 0], [seconds * 0.38, 1], [seconds * 0.5, 0.8], [seconds, 0])))
        .scatter(luck, 0.5, seconds - 0.4, line([0, 6], [1, 20], [2.4, 4]), () => {
          const from = luck.range(380, 900)
          return whistle(0.05, line([0, from], [0.05, from * 1.7]), fall(0.004, 0.06))
        }, () => 0.22).out
    },
  },
  /** Grillos: cada canto son tres roces muy seguidos. */
  grillos: {
    takes: 2,
    make: (luck) => {
      const mix = new Mix(3)
      for (const [pitch, force, every, first] of [[4350, 1, 0.46, 0.05], [4780, 0.5, 0.57, 0.2]] as const) for (let at = first; at < 2.6; at += luck.around(every, 0.04)) for (let k = 0; k < 3; k++) mix.add(whistle(0.022, () => pitch, hill(0.022), 0.04), at + k * 0.031, force)
      return mix.through(highpass(2500)).out
    },
  },
} satisfies Record<string, Recipe>

export type SoundName = keyof typeof RECIPES

/** Lo que se quita o se añade a todos para que se oigan claros en cualquier altavoz. */
export const POLISH = [highpass(45), bell(2800, 0.8, 1.5), lowpass(15_500)] as const

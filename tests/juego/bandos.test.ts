import { describe, expect, it } from 'vitest'
import { alike, difference, inkOn, isColor, PALETTE } from '../../src/app/colors.ts'
import { defaultChoices, normalizeChoices, ownerOf, PLAYER, resolveSides, sideName, type Choice } from '../../src/app/sides.ts'
import bandos from '../../src/data/bandos.json' with { type: 'json' }
import { CIV_IDS } from '../../src/sim/civs.ts'
import { createRng } from '../../src/sim/random.ts'

const COLORS = PALETTE.map(({ color }) => color)
/** Todas las parejas distintas de una lista. */
const pairs = <T>(list: readonly T[]) => list.flatMap((one, k) => list.slice(k + 1).map((other) => [one, other] as const))
const choice = (part: Partial<Choice> = {}): Choice => ({ civ: 'azar', primary: null, secondary: null, ...part })

/** Contraste entre dos colores, como lo miden las normas de accesibilidad. */
function contrast(one: string, other: string): number {
  const light = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
    }) as [number, number, number]
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const [dark, bright] = [light(one), light(other)].sort((a, b) => a - b) as [number, number]
  return (bright + 0.05) / (dark + 0.05)
}

describe('colores', () => {
  it('la diferencia va de cero a uno y da igual el orden', () => {
    expect(difference('#000000', '#ffffff')).toBeCloseTo(1, 2)
    expect(difference('#c9302c', '#c9302c')).toBe(0)
    expect(difference('#c9302c', '#2f62d6')).toBe(difference('#2f62d6', '#c9302c'))
  })

  it('un tono casi igual cuenta como el mismo, y uno de otra familia no', () => {
    expect(alike('#c9302c', '#d03a30')).toBe(true)
    expect(alike('#2f62d6', '#3a6ae0')).toBe(true)
    expect(alike('#c9302c', '#2c8a45')).toBe(false)
  })

  it('en la paleta no hay dos colores que se confundan', () => {
    for (const [one, other] of pairs(PALETTE)) expect(alike(one.color, other.color), `${one.nombre} y ${other.nombre}`).toBe(false)
    expect(COLORS.every(isColor)).toBe(true)
  })

  it('los colores de cada pueblo están en la paleta y no se confunden', () => {
    const own = CIV_IDS.map((civ) => bandos.parejas[civ])
    expect(own.flat().filter((color) => !COLORS.includes(color!))).toEqual([])
    for (const [primary, secondary] of own) expect(alike(primary!, secondary!)).toBe(false)
    for (const [one, other] of pairs(own)) expect(alike(one[0]!, other[0]!)).toBe(false)
  })

  it('el emblema se lee encima de cualquier color', () => {
    for (const { nombre, color } of PALETTE) expect(contrast(color, inkOn(color)), nombre).toBeGreaterThan(3)
  })
})

describe('reparto de bandos', () => {
  it('se elija lo que se elija, no hay dos bandos con un color principal casi igual', () => {
    const rng = createRng('bandos')
    const shade = () => `#${rng.int(0, 0xffffff).toString(16).padStart(6, '0')}`
    /** A veces un color de la paleta, a veces uno cualquiera y a veces ninguno. */
    const draw = () => [null, COLORS[rng.int(0, COLORS.length - 1)]!, shade(), COLORS[rng.int(0, 3)]!][rng.int(0, 3)]!
    for (let k = 0; k < 400; k++) {
      const choices = Array.from({ length: 4 }, () => choice({ civ: ([...CIV_IDS, 'azar'] as const)[rng.int(0, 3)]!, primary: draw(), secondary: draw() }))
      const sides = resolveSides(choices, rng.int(2, 4), `semilla-${k}`)
      for (const [one, other] of pairs(sides)) expect(alike(one.primary, other.primary), `${one.primary} y ${other.primary}`).toBe(false)
      for (const [player, { civ, primary, secondary }] of sides.entries()) {
        const wanted = choices[player]!
        expect(isColor(primary) && isColor(secondary)).toBe(true)
        if (wanted.civ !== 'azar') expect(civ).toBe(wanted.civ)
        if (wanted.secondary) expect(secondary).toBe(wanted.secondary)
        else expect(alike(primary, secondary)).toBe(false)
      }
      // Lo que elige quien juega manda siempre.
      if (choices[PLAYER]!.primary) expect(sides[PLAYER]!.primary).toBe(choices[PLAYER]!.primary)
    }
  })

  it('sin elegir nada, cada uno lleva los colores de su pueblo', () => {
    const sides = resolveSides(CIV_IDS.map((civ) => choice({ civ })), 3, 'ceniza')
    expect(sides.map(({ primary, secondary }) => [primary, secondary])).toEqual(CIV_IDS.map((civ) => bandos.parejas[civ]))
  })

  it('la misma semilla reparte lo mismo, y al azar no se repite pueblo si queda alguno libre', () => {
    const seen = new Set<string>()
    for (let k = 0; k < 40; k++) {
      const sides = resolveSides(defaultChoices(), 3, `s${k}`)
      expect(resolveSides(defaultChoices(), 3, `s${k}`)).toEqual(sides)
      expect(new Set(sides.map(({ civ }) => civ)).size).toBe(3)
      seen.add(sides[1]!.civ)
    }
    expect(seen.size).toBeGreaterThan(1)
  })

  it('dice quién lleva ya un color; el que ha puesto el juego a un rival no cuenta', () => {
    const blue = '#2f62d6'
    const choices = [choice({ civ: 'romanos' }), choice({ civ: 'vikingos' }), choice({ civ: 'egipcios', primary: '#8f3cbd' })]
    const sides = resolveSides(choices, 3, 'x')
    expect(ownerOf(sides[PLAYER]!.primary, 1, choices, sides)).toBe(PLAYER)
    expect(ownerOf(sides[PLAYER]!.primary, PLAYER, choices, sides)).toBe(-1)
    expect(ownerOf('#8f3cbd', PLAYER, choices, sides)).toBe(2)
    expect(sides[1]!.primary).toBe(blue)
    expect(ownerOf(blue, PLAYER, choices, sides)).toBe(-1)
    // Si se lo queda quien juega, el rival se aparta.
    const next = resolveSides([choice({ civ: 'romanos', primary: blue }), ...choices.slice(1)], 3, 'x')
    expect(next[PLAYER]!.primary).toBe(blue)
    expect(alike(next[1]!.primary, blue)).toBe(false)
  })

  it('lo guardado que no se entienda se cambia por lo de fábrica', () => {
    expect(normalizeChoices(null)).toEqual(defaultChoices())
    expect(normalizeChoices('roto')).toEqual(defaultChoices())
    const saved = [{ civ: 'persas', primary: 'rojo', secondary: '#ABCDEF' }, { civ: 'egipcios', primary: '#112233', secondary: '#445566', extra: 1 }, null, 7]
    expect(normalizeChoices(saved)).toEqual([{ civ: 'romanos', primary: null, secondary: null }, { civ: 'egipcios', primary: '#112233', secondary: '#445566' }, choice(), choice()])
  })

  it('llama a cada bando por su nombre', () => {
    expect([0, 1].map((player) => sideName(player, 2))).toEqual(['Tú', 'Rival'])
    expect([0, 1, 2].map((player) => sideName(player, 3))).toEqual(['Tú', 'Rival 1', 'Rival 2'])
  })
})

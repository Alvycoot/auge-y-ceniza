import { describe, expect, it } from 'vitest'
import { eventText, listOf, refusalText, shortage, trainingText } from '../../src/app/messages.ts'
import { resolveSides } from '../../src/app/sides.ts'
import { SCOUT, VILLAGER } from '../../src/sim/economy/rules.ts'
import type { GameEvent } from '../../src/sim/events.ts'

const free = { primary: null, secondary: null }
const sides = resolveSides([{ civ: 'romanos', ...free }, { civ: 'vikingos', ...free }, { civ: 'egipcios', ...free }], 3, 'avisos')
/** Lo que se le cuenta a quien juega. */
const told = (event: GameEvent) => eventText(event, 0, sides)

describe('avisos', () => {
  it('junta palabras como se dicen', () => {
    expect(listOf([])).toBe('')
    expect(listOf(['oro'])).toBe('oro')
    expect(listOf(['comida', 'oro'])).toBe('comida y oro')
    expect(listOf(['comida', 'madera', 'oro'])).toBe('comida, madera y oro')
    expect(listOf(['sal', 'higos'])).toBe('sal e higos')
    expect(listOf(['agua', 'hielo'])).toBe('agua y hielo')
  })

  it('dice cuánto falta de cada recurso', () => {
    const player = { stock: [50, 0, 10, 100] }
    expect(shortage(player, [60, 0, 20, 0])).toBe('Faltan 10 de comida y 10 de oro')
    expect(shortage(player, [10, 0, 0, 0])).toBe('')
    expect(refusalText('recursos', player, [0, 30, 0, 0])).toBe('Faltan 30 de madera')
    expect(refusalText('edad', player, [], 1)).toBe('Llega con la Edad de la Fragua')
    expect(refusalText('cola', player, [])).toBe('La cola está llena')
  })

  it('cuenta lo importante y se calla lo demás', () => {
    expect(told({ kind: 'built', player: 0, building: 'casa', x: 0, y: 0 })).toEqual({ text: 'Casa: obra terminada', tone: 'bien' })
    expect(told({ kind: 'built', player: 0, building: 'cultivo', x: 0, y: 0 }), 'son muchos').toBeNull()
    expect(told({ kind: 'aged', player: 0, age: 2 })?.text).toBe('Empieza la Edad del Auge')
    expect(told({ kind: 'full', player: 0 })?.tone).toBe('mal')
    expect(told({ kind: 'broke', player: 0 })?.tone).toBe('mal')
    expect(told({ kind: 'trained', player: 0, unit: 'soldado', x: 0, y: 0 })).toBeNull()
    expect(told({ kind: 'built', player: 1, building: 'casa', x: 0, y: 0 }), 'lo de otros no se cuenta').toBeNull()
  })

  it('del explorador se avisa si cae, y se explica por qué no se puede entrenar otro', () => {
    const died = { kind: 'died', unit: 7, x: 0, y: 0 } as const
    expect(told({ ...died, player: 0, type: SCOUT, from: 1 } as GameEvent)).toEqual({ text: 'Has perdido a tu explorador. Puedes entrenar otro en el centro urbano', tone: 'mal' })
    expect(told({ ...died, player: 0, type: VILLAGER, from: 1 } as GameEvent), 'de los demás ya avisa el ataque').toBeNull()
    expect(told({ ...died, player: 1, type: SCOUT, from: 0 } as GameEvent)).toBeNull()
    const player = { stock: [10, 0, 0, 0] }
    expect(trainingText('tope', player, SCOUT)).toBe('Ya tienes un explorador: solo podrás entrenar otro si lo pierdes')
    expect(trainingText('recursos', player, SCOUT)).toBe('Faltan 50 de comida')
  })

  it('dice que ya no queda nada seguro que explorar, solo a quien explora', () => {
    expect(told({ kind: 'explored', player: 0 })).toEqual({ text: 'Tu explorador ya ha visto todo lo que puede ver sin arriesgarse', tone: 'bien' })
    expect(told({ kind: 'explored', player: 1 })).toBeNull()
  })

  it('dice quién derriba qué, y quién deja la partida', () => {
    const razed = { kind: 'razed', building: 3, type: 'torre', x: 0, y: 0, side: 2, done: true, loot: null } as const
    expect(told({ ...razed, player: 0, from: 1 })).toEqual({ text: 'Han derribado tu torre', tone: 'mal' })
    expect(told({ ...razed, player: 0, from: 1, done: false })?.text).toBe('Han destruido una obra: torre')
    expect(told({ ...razed, player: 1, from: 0 })?.tone).toBe('bien')
    expect(told({ ...razed, player: 1, from: 2 })).toBeNull()
    expect(told({ ...razed, player: 0, from: -1 }), 'lo derriba quien juega').toBeNull()
    expect(told({ kind: 'fallen', player: 1 })?.text).toBe('Rival 1 (vikingos) se queda sin centro urbano y deja la partida')
    expect(told({ kind: 'fallen', player: 0 })).toBeNull()
  })

  it('dice el botín a quien se lo lleva y a quien lo pierde', () => {
    const razed = { kind: 'razed', building: 3, type: 'torre', x: 0, y: 0, side: 2, done: true, loot: [0, 20, 0, 35] } as const
    expect(told({ ...razed, loot: [...razed.loot], player: 1, from: 0 })?.text).toBe('Has derribado un edificio rival: torre. Botín: 20 de madera y 35 de piedra')
    expect(told({ ...razed, loot: [...razed.loot], player: 0, from: 1 })?.text).toBe('Han derribado tu torre. Se llevan un botín')
  })
})

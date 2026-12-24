import { describe, expect, it } from 'vitest'
import { eventText, listOf, refusalText, shortage } from '../../src/app/messages.ts'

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
    expect(eventText({ kind: 'built', player: 0, building: 'casa', x: 0, y: 0 }, 0)).toEqual({ text: 'Casa: obra terminada', tone: 'bien' })
    expect(eventText({ kind: 'built', player: 0, building: 'cultivo', x: 0, y: 0 }, 0), 'son muchos').toBeNull()
    expect(eventText({ kind: 'aged', player: 0, age: 2 }, 0)?.text).toBe('Empieza la Edad del Auge')
    expect(eventText({ kind: 'full', player: 0 }, 0)?.tone).toBe('mal')
    expect(eventText({ kind: 'broke', player: 0 }, 0)?.tone).toBe('mal')
    expect(eventText({ kind: 'trained', player: 0, unit: 'soldado', x: 0, y: 0 }, 0)).toBeNull()
    expect(eventText({ kind: 'built', player: 1, building: 'casa', x: 0, y: 0 }, 0), 'lo de otros no se cuenta').toBeNull()
  })

  it('dice quién derriba qué, y quién deja la partida', () => {
    const razed = { kind: 'razed', building: 3, type: 'torre', x: 0, y: 0, done: true } as const
    expect(eventText({ ...razed, player: 0, from: 1 }, 0)).toEqual({ text: 'Han derribado tu torre', tone: 'mal' })
    expect(eventText({ ...razed, player: 0, from: 1, done: false }, 0)?.text).toBe('Han destruido una obra: torre')
    expect(eventText({ ...razed, player: 1, from: 0 }, 0)?.tone).toBe('bien')
    expect(eventText({ ...razed, player: 1, from: 2 }, 0)).toBeNull()
    expect(eventText({ ...razed, player: 0, from: -1 }, 0), 'lo derriba quien juega').toBeNull()
    expect(eventText({ kind: 'fallen', player: 1 }, 0)?.text).toMatch(/jugador 2/)
    expect(eventText({ kind: 'fallen', player: 0 }, 0)).toBeNull()
  })
})

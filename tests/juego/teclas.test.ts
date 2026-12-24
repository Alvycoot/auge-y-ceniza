import { describe, expect, it } from 'vitest'
import { ACTION_NAMES, actionOf, assignKey, canAssign, defaultKeys, keyLabel, normalizeKeys, SECTIONS, SLOTS, type Action } from '../../src/app/keys.ts'

const all = (keys: Record<string, string[]>) => Object.values(keys).flat()

describe('teclas', () => {
  it('las de fábrica no se repiten y todas se pueden usar', () => {
    const codes = all(defaultKeys())
    expect(new Set(codes).size).toBe(codes.length)
    expect(codes.filter((code) => !canAssign(code))).toEqual([])
  })

  it('todas las acciones tienen nombre y salen en el panel', () => {
    const shown = SECTIONS.flatMap(({ actions }) => actions)
    expect(shown.toSorted()).toEqual(Object.keys(defaultKeys()).toSorted())
    for (const action of shown) expect(ACTION_NAMES[action].length).toBeGreaterThan(2)
  })

  it('encuentra la acción de cada tecla', () => {
    expect(actionOf(defaultKeys(), 'KeyX')).toBe('parar')
    expect(actionOf(defaultKeys(), 'ArrowUp')).toBe('arriba')
    expect(actionOf(defaultKeys(), 'KeyP')).toBeNull()
  })

  it('al cambiar una tecla se la quita a quien la tuviera', () => {
    const keys = assignKey(defaultKeys(), 'parar', 0, 'KeyW')
    expect(keys.parar).toEqual(['KeyW'])
    expect(keys.arriba).toEqual(['ArrowUp'])
    expect(actionOf(keys, 'KeyW')).toBe('parar')
  })

  it('puede añadir una segunda tecla y cambiar las dos de sitio, pero no pasar de dos', () => {
    let keys = assignKey(defaultKeys(), 'parar', 1, 'KeyP')
    expect(keys.parar).toEqual(['KeyX', 'KeyP'])
    keys = assignKey(keys, 'parar', 0, 'KeyP')
    expect(keys.parar).toEqual(['KeyP'])
    for (const code of ['KeyB', 'KeyN', 'KeyM']) keys = assignKey(keys, 'parar', 1, code)
    expect(keys.parar).toHaveLength(SLOTS)
    expect(keys.parar).toEqual(['KeyP', 'KeyM'])
  })

  it('no deja usar los números de los grupos ni las teclas del sistema', () => {
    for (const code of ['Digit1', 'Numpad5', 'F5', 'Tab', 'ControlLeft', 'AltRight', '']) {
      expect(assignKey(defaultKeys(), 'parar', 0, code)).toEqual(defaultKeys())
    }
  })

  it('no toca las teclas que recibe', () => {
    const before = defaultKeys()
    assignKey(before, 'parar', 0, 'KeyW')
    expect(before).toEqual(defaultKeys())
  })

  it('lo guardado se recupera, y lo que no se entiende se cambia por lo de fábrica', () => {
    const mine = assignKey(defaultKeys(), 'base', 0, 'KeyB')
    expect(normalizeKeys(JSON.parse(JSON.stringify(mine)))).toEqual(mine)
    for (const raw of [null, 3, 'x', [], { parar: 'KeyX' }, { inventada: ['KeyJ'] }]) expect(normalizeKeys(raw)).toEqual(defaultKeys())
    expect(normalizeKeys({ parar: ['Digit1', 7, 'KeyP'] }).parar).toEqual(['KeyP'])
  })

  it('ninguna tecla guardada vale para dos acciones a la vez', () => {
    const keys = normalizeKeys({ parar: ['KeyW'], centrar: ['KeyW', 'KeyC'] } satisfies Partial<Record<Action, string[]>>)
    const codes = all(keys)
    expect(new Set(codes).size).toBe(codes.length)
  })

  it('los nombres de las teclas se entienden, y respetan la letra real del teclado', () => {
    expect(keyLabel('KeyW')).toBe('W')
    expect(keyLabel('Space')).toBe('Espacio')
    expect(keyLabel('ArrowLeft')).toBe('←')
    expect(keyLabel('KeyW', new Map([['KeyW', 'z']]))).toBe('Z')
    expect(keyLabel('Semicolon', new Map([['Semicolon', 'ñ']]))).toBe('Ñ')
  })
})

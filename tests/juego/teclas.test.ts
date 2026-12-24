import { describe, expect, it } from 'vitest'
import { ACTION_NAMES, actionOf, assignKey, canAssign, clash, defaultKeys, keyLabel, normalizeKeys, SECTIONS, SLOTS, type Action, type KeyMap } from '../../src/app/keys.ts'

const all = (keys: Record<string, string[]>) => Object.values(keys).flat()
/** Parejas de acciones que llevan la misma tecla y se estorban. */
function fights(keys: KeyMap): string[] {
  const actions = Object.keys(keys) as Action[]
  return actions.flatMap((a, k) => actions.slice(k + 1).flatMap((b) => (clash(a, b) && keys[a].some((code) => keys[b].includes(code)) ? [`${a} y ${b}`] : [])))
}

describe('teclas', () => {
  it('las de fábrica no se estorban y todas se pueden usar', () => {
    expect(fights(defaultKeys())).toEqual([])
    expect(all(defaultKeys()).filter((code) => !canAssign(code))).toEqual([])
  })

  it('una misma tecla puede hacer una cosa con tropas y otra con aldeanos o en un edificio', () => {
    const keys = { ...defaultKeys(), atacar: ['KeyF'], cultivo: ['KeyF'], entrenar: ['KeyF'] }
    expect(fights(keys)).toEqual([])
    expect(actionOf(keys, 'KeyF', 'tropas')).toBe('atacar')
    expect(actionOf(keys, 'KeyF', 'construir')).toBe('cultivo')
    expect(actionOf(keys, 'KeyF', 'edificios')).toBe('entrenar')
    expect(actionOf(keys, 'KeyX', 'edificios'), 'las que valen siempre no dependen de eso').toBe('parar')
    // Al ponerle a otra la misma tecla, solo la pierde quien se estorbe con ella.
    const next = assignKey(keys, 'cuartel', 0, 'KeyF')
    expect([next.cuartel, next.cultivo, next.atacar, next.entrenar]).toEqual([['KeyF'], [], ['KeyF'], ['KeyF']])
    expect(assignKey(keys, 'parar', 0, 'KeyF')).toMatchObject({ parar: ['KeyF'], cultivo: [], atacar: [], entrenar: [] })
  })

  it('todas las acciones tienen nombre y salen en el panel', () => {
    const shown = SECTIONS.flatMap(({ actions }) => actions)
    expect(shown.toSorted()).toEqual(Object.keys(defaultKeys()).toSorted())
    for (const action of shown) expect(ACTION_NAMES[action].length).toBeGreaterThan(2)
  })

  it('encuentra la acción de cada tecla', () => {
    expect(actionOf(defaultKeys(), 'KeyX')).toBe('parar')
    expect(actionOf(defaultKeys(), 'ArrowUp')).toBe('arriba')
    expect(actionOf(defaultKeys(), 'KeyL')).toBeNull()
  })

  it('al cambiar una tecla se la quita a quien la tuviera', () => {
    const keys = assignKey(defaultKeys(), 'parar', 0, 'KeyW')
    expect(keys.parar).toEqual(['KeyW'])
    expect(keys.arriba).toEqual(['ArrowUp'])
    expect(actionOf(keys, 'KeyW')).toBe('parar')
  })

  it('puede añadir una segunda tecla y cambiar las dos de sitio, pero no pasar de dos', () => {
    let keys = assignKey(defaultKeys(), 'parar', 1, 'KeyL')
    expect(keys.parar).toEqual(['KeyX', 'KeyL'])
    keys = assignKey(keys, 'parar', 0, 'KeyL')
    expect(keys.parar).toEqual(['KeyL'])
    for (const code of ['KeyB', 'KeyN', 'KeyM']) keys = assignKey(keys, 'parar', 1, code)
    expect(keys.parar).toHaveLength(SLOTS)
    expect(keys.parar).toEqual(['KeyL', 'KeyM'])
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

  it('ninguna tecla guardada vale para dos acciones que se estorben', () => {
    const keys = normalizeKeys({ parar: ['KeyW'], centrar: ['KeyW', 'KeyC'], casa: ['KeyF'], atacar: ['KeyF'] } satisfies Partial<Record<Action, string[]>>)
    expect(fights(keys)).toEqual([])
    expect(keys.casa).toEqual(['KeyF'])
    expect(keys.atacar).toEqual(['KeyF'])
  })

  it('los nombres de las teclas se entienden, y respetan la letra real del teclado', () => {
    expect(keyLabel('KeyW')).toBe('W')
    expect(keyLabel('Space')).toBe('Espacio')
    expect(keyLabel('ArrowLeft')).toBe('←')
    expect(keyLabel('KeyW', new Map([['KeyW', 'z']]))).toBe('Z')
    expect(keyLabel('Semicolon', new Map([['Semicolon', 'ñ']]))).toBe('Ñ')
  })
})

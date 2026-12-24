import { beforeEach, describe, expect, it } from 'vitest'
import { Selection } from '../../src/app/selection.ts'

describe('selección y grupos', () => {
  let selection: Selection
  let changes: number
  beforeEach(() => {
    selection = new Selection()
    changes = 0
    selection.onChange(() => changes++)
  })

  it('elige, cambia y suelta, siempre en orden y sin repetir', () => {
    selection.set([5, 2, 9, 2])
    expect(selection.ids).toEqual([2, 5, 9])
    selection.set([])
    expect(selection.size).toBe(0)
    expect(changes).toBe(2)
  })

  it('no avisa si no ha cambiado nada', () => {
    selection.set([1, 2])
    selection.set([2, 1])
    selection.prune(() => true)
    expect(changes).toBe(1)
  })

  it('con mayúsculas añade las que faltan, y quita solo si ya estaban todas', () => {
    selection.set([1, 2])
    selection.toggle([2, 3])
    expect(selection.ids).toEqual([1, 2, 3])
    selection.toggle([2, 3])
    expect(selection.ids).toEqual([1])
  })

  it('guarda grupos y los recupera enteros o sumados', () => {
    selection.set([1, 2])
    selection.saveGroup(1)
    selection.set([7])
    selection.saveGroup(9)
    expect(selection.recall(1)).toBe(true)
    expect(selection.ids).toEqual([1, 2])
    selection.recall(9, true)
    expect(selection.ids).toEqual([1, 2, 7])
  })

  it('un grupo no cambia al elegir otra cosa después', () => {
    selection.set([1, 2])
    selection.saveGroup(3)
    selection.set([4])
    expect(selection.group(3)).toEqual([1, 2])
  })

  it('un número vacío o fuera de rango no hace nada', () => {
    selection.set([4])
    expect(selection.recall(2)).toBe(false)
    selection.saveGroup(0)
    selection.saveGroup(10)
    expect(selection.ids).toEqual([4])
    expect(selection.group(0)).toEqual([])
    expect(selection.group(10)).toEqual([])
  })

  it('guardar sin nada elegido no borra el grupo', () => {
    selection.set([4])
    selection.saveGroup(1)
    selection.set([])
    selection.saveGroup(1)
    expect(selection.group(1)).toEqual([4])
  })

  it('olvida a las que ya no existen, también en los grupos', () => {
    selection.set([1, 2, 3])
    selection.saveGroup(1)
    selection.prune((id) => id !== 2)
    expect(selection.ids).toEqual([1, 3])
    expect(selection.group(1)).toEqual([1, 3])
  })
})

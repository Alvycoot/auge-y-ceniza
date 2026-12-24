import { float, uniform, uniformArray, vec3 } from 'three/tsl'
import { Color, type ColorRepresentation, type Node } from 'three/webgpu'

/**
 * Listas que el sombreador lee con un índice calculado en cada píxel.
 * Los tipos de Three.js no saben qué contiene la lista, así que se indica aquí.
 */
export function floatList(values: number[]) {
  const list = uniformArray(values, 'float')
  return (index: Node<'int'>) => float(list.element(index) as unknown as Node<'float'>)
}

/** Si se le dan colores ya hechos y luego se tocan, el cambio se ve en la imagen siguiente. */
export function colorList(values: readonly ColorRepresentation[]) {
  const list = uniformArray(values.map((v) => (v instanceof Color ? v : new Color(v))), 'color')
  return (index: Node<'int'>) => vec3(list.element(index) as unknown as Node<'vec3'>)
}

/** Un color listo para mezclarlo con otros. Si se le da uno ya hecho y luego se toca, el cambio se ve en la imagen siguiente. */
export const rgb = (color: string | Color) => vec3(uniform(color instanceof Color ? color : new Color(color)) as unknown as Node<'vec3'>)

/** Lo que un pase cuenta a los materiales: la profundidad de lo que se ve, que ya está dibujada. */
export interface Scenery {
  scenery: { sample(at: Node<'vec2'>): Node<'vec4'> }
}

import type { Vector3 } from 'three/webgpu'
import type { Fire } from '../../src/render/buildings/building-file.ts'
import { Shape } from '../../src/render/shape.ts'
import { put, soupOf, type Kit, type Soup, type Spot } from './kit.ts'
import { FLOOR, yard, type Ground } from './timber.ts'

/** Los edificios de una civilización, por su tipo. `casa_b` es otra casa, para que no sean todas iguales. */
export interface Style {
  designs: Record<string, (kit: Kit) => Promise<Soup>>
  /** Lo que da vueltas en el molino, con el eje en el origen, y dónde va colocado. */
  fan: { soup: Soup; hub: Vector3 }
  /** Dónde arden los braseros y las antorchas, a la altura de la llama. */
  fires: Record<string, Fire[]>
}

/** Pieza hecha por código, apoyada en el patio. */
export function own(draw: (s: Shape) => void, spot: Spot = {}): Soup {
  const s = new Shape()
  draw(s)
  return on(soupOf(s.build()), spot)
}

/** Coloca una pieza sobre el patio. */
export const on = (soup: Soup, spot: Spot) => put(soup, { ...spot, y: FLOOR + (spot.y ?? 0) })

export const base = (side: number, seed: string, ground: Ground) => soupOf(yard(side, seed, ground).build())

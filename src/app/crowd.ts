import { middleOf, type Point } from '../sim/ai/camp.ts'
import type { Units } from '../sim/units.ts'

/** Casillas a las que dos unidades cuentan como juntas. */
const TOGETHER = 12

/** Dónde está el grupo más numeroso, o `null` si no hay nadie. El punto medio de todas podría caer donde no hay ninguna. */
export function crowdOf(units: Units, ids: readonly number[]): Point | null {
  const { Position } = units.data
  let crowd: number[] = []
  for (const id of ids) {
    const near = ids.filter((other) => {
      const dx = Position.x[other]! - Position.x[id]!
      const dy = Position.y[other]! - Position.y[id]!
      return dx * dx + dy * dy < TOGETHER * TOGETHER
    })
    if (near.length > crowd.length) crowd = near
  }
  return crowd.length > 0 ? middleOf(units, crowd) : null
}

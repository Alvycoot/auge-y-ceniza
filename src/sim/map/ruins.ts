import type { Rng } from '../random.ts'
import { tileSlope } from './relief.ts'
import type { Draft } from './resources.ts'
import { Bloqueo, Suelo } from './types.ts'

/** Plantas de las ruinas: `#` es muro, `o` es columna y `.` queda libre. */
const PLANS = [
  ['#.##.#', '#....o', '......', 'o....#', '##.#.#'],
  ['o.o.o.o', '.......', '.......', 'o.o...o'],
  ['.###..', '.#..#.', '.#..#.', '..##..', '#....#'],
  ['####.#', '#.....', '#..o..', '......', '#.....'],
]

/** Reparte unas pocas ruinas por zonas llanas, lejos de las bases. */
export function placeRuins(draft: Draft, rng: Rng): void {
  const { size, bases, blocked, reserved, ground, heights } = draft
  const wanted = Math.round(size / 40)
  const sites: { x: number; y: number }[] = []

  for (let tries = 0; tries < 400 && sites.length < wanted; tries++) {
    const plan = PLANS[rng.int(0, PLANS.length - 1)]!
    const turn = rng.int(0, 3)
    const cx = rng.int(9, size - 10)
    const cy = rng.int(9, size - 10)
    if (bases.some((b) => (b.x - cx) * (b.x - cx) + (b.y - cy) * (b.y - cy) < 400)) continue
    if (sites.some((s) => (s.x - cx) * (s.x - cx) + (s.y - cy) * (s.y - cy) < 484)) continue
    if (!isFlatAndFree(cx, cy)) continue

    const rows = plan.length
    const cols = plan[0]!.length
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const mark = plan[r]![c]
        if (mark === '.') continue
        const u = c - Math.floor(cols / 2)
        const v = r - Math.floor(rows / 2)
        const [dx, dy] = turn === 0 ? [u, v] : turn === 1 ? [-v, u] : turn === 2 ? [-u, -v] : [v, -u]
        const x = cx + dx!
        const y = cy + dy!
        draft.ruins.push({ x, y, kind: mark === 'o' ? 1 : 0, height: rng.int(1, 4) })
        blocked[y * size + x] = Bloqueo.Ruina
      }
    }
    for (let y = cy - 4; y <= cy + 4; y++) for (let x = cx - 4; x <= cx + 4; x++) reserved[y * size + x] = 1
    sites.push({ x: cx, y: cy })
  }

  function isFlatAndFree(cx: number, cy: number): boolean {
    for (let y = cy - 4; y <= cy + 4; y++) {
      for (let x = cx - 4; x <= cx + 4; x++) {
        const i = y * size + x
        if (blocked[i] || reserved[i] || ground[i]! >= Suelo.Roca) return false
        if (tileSlope(heights, size, x, y) > 0.38) return false
      }
    }
    return true
  }
}

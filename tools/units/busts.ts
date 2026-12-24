import type { Speaker } from '../../src/sim/missions/mission.ts'
import { BARBARIAN, body, dress, KNIGHT, pick, ROGUE } from './dress.ts'
import { collar, wig } from './egyptians.ts'
import { human } from './kaykit.ts'
import type { Vertex } from './mesh.ts'
import { covered, drape, wear, type Cast } from './recipes.ts'
import { pauldron, plates } from './romans.ts'
import { spangenhelm } from './vikings.ts'

/** Un personaje de la campaña: lo que lleva puesto, sus colores y los del fondo de su retrato, de arriba abajo. */
export interface Bust {
  soup: Vertex[]
  primary: string
  secondary: string
  backdrop: readonly [string, string]
  /** Hacia dónde mira, en radianes: 0 es de frente. */
  turn: number
  /** Lo que da luz propia: no le afecta la de fuera. */
  glow?: Vertex[]
}

const HEAD = human('head')
/** Los ojos de todos los personajes de KayKit. */
const EYES = '2,0'

/** Los cuatro que hablan en la campaña, hechos con las mismas piezas que las tropas. */
export function busts({ knight, rogue, barbarian }: Cast): Record<Speaker, Bust> {
  const mail = dress(pick(knight, ['Knight_Body']), { [KNIGHT.plate]: '#7d848c', [KNIGHT.under]: 'primary', [KNIGHT.cape]: null, [KNIGHT.ribbon]: null })
  const cape = dress(pick(knight, ['Knight_Cape']), { [KNIGHT.cape]: 'primary' })
  const nile = '#8a5433'
  const linen = dress(pick(rogue, ['Rogue_Body']), { [ROGUE.tunic]: '#ece3cf', [ROGUE.scarf]: nile, [ROGUE.strap]: '#ece3cf' })
  const iron = '#5d5855'
  const shadow = '#1a1514'
  return {
    marcia: {
      soup: [
        ...dress(pick(rogue, ['Rogue_Head', 'Rogue_ArmLeft', 'Rogue_ArmRight']), { [ROGUE.skin]: '#d79a72', [ROGUE.gloves]: '#d79a72', [ROGUE.hair]: '#8f857c', [ROGUE.tunic]: 'primary', [ROGUE.scarf]: 'primary' }),
        ...mail,
        ...drape(plates(), mail),
        ...wear(pauldron(1), human('upperarml')),
        ...wear(pauldron(-1), human('upperarmr')),
        ...cape,
      ],
      primary: '#a5281f',
      secondary: '#e0b04a',
      backdrop: ['#5b2a22', '#26160f'],
      turn: 0.5,
    },
    haldor: {
      soup: [
        ...dress([...pick(barbarian, body('Barbarian')), ...covered(barbarian, 'Barbarian_Head')], { [BARBARIAN.skin]: '#efb898', [BARBARIAN.gloves]: '#efb898', [BARBARIAN.beard]: '#b5521c', [BARBARIAN.tunic]: 'primary', [BARBARIAN.sleeves]: 'primary', [BARBARIAN.fur]: '#ddd2bd' }),
        ...dress(pick(barbarian, ['Barbarian_Cape']), {}),
        ...wear(spangenhelm(), HEAD),
      ],
      primary: '#2f6a8f',
      secondary: '#d9a441',
      backdrop: ['#2c4657', '#121d24'],
      turn: 0.4,
    },
    nebet: {
      soup: [
        ...dress(pick(rogue, ['Rogue_ArmLeft', 'Rogue_ArmRight']), { [ROGUE.skin]: nile, [ROGUE.gloves]: nile, [ROGUE.tunic]: nile, [ROGUE.scarf]: nile }),
        ...dress(covered(rogue, 'Rogue_Head', true), { [ROGUE.skin]: nile, [ROGUE.hair]: '#241d1b' }),
        ...linen,
        ...drape(collar(), linen),
        ...wear(wig(), HEAD),
      ],
      primary: '#1f8a86',
      secondary: '#e0a935',
      backdrop: ['#6b5226', '#2a1f0f'],
      turn: 0.5,
    },
    tizon: {
      soup: [
        ...dress(pick(knight, [...body('Knight'), 'Knight_Helmet']), { [KNIGHT.plate]: iron, [KNIGHT.trim]: 'secondary', [KNIGHT.dark]: '#2b2827', [KNIGHT.under]: 'secondary', [KNIGHT.cape]: null, [KNIGHT.ribbon]: null, [KNIGHT.buckle]: 'secondary' }),
        ...dress(pick(knight, ['Knight_Head']), { [KNIGHT.skin]: shadow, [KNIGHT.hair]: shadow, [EYES]: null }),
        ...cape,
      ],
      glow: dress(pick(knight, ['Knight_Head']), { [KNIGHT.skin]: null, [KNIGHT.hair]: null, [EYES]: '#ff8a3a' }),
      primary: '#6b6560',
      secondary: '#e2692c',
      backdrop: ['#4a3026', '#120e0d'],
      turn: 0.35,
    },
  }
}

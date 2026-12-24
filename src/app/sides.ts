import bandos from '../data/bandos.json' with { type: 'json' }
import type { Livery } from '../render/liveries.ts'
import { CIV_IDS, type CivId } from '../sim/civs.ts'
import { createRng } from '../sim/random.ts'
import { alike, isColor, PALETTE } from './colors.ts'

/** Bando de quien juega. */
export const PLAYER = 0
/** Bandos que caben en una partida. */
const MOST = 4

/** La civilización y los dos colores de un bando. */
export type Side = Livery

/** Lo que se ha elegido para un bando. Con `azar` y con `null`, decide el juego. */
export interface Choice {
  civ: CivId | 'azar'
  primary: string | null
  secondary: string | null
}

/** Los colores que le van a cada civilización: el principal y el secundario. */
const PAIRS = bandos.parejas as unknown as Record<CivId, readonly [string, string]>
const COLORS = PALETTE.map(({ color }) => color)
const OPEN: Choice = { civ: 'azar', primary: null, secondary: null }

export const defaultChoices = (): Choice[] => Array.from({ length: MOST }, (_, player) => ({ ...OPEN, civ: player === PLAYER ? 'romanos' : 'azar' }))

/** Completa lo guardado con lo de fábrica y descarta lo que no se entienda. */
export function normalizeChoices(raw: unknown): Choice[] {
  const saved: unknown[] = Array.isArray(raw) ? raw : []
  return defaultChoices().map((choice, player) => {
    const { civ, primary, secondary } = (saved[player] ?? {}) as Partial<Record<keyof Choice, unknown>>
    return {
      civ: civ === 'azar' ? civ : (CIV_IDS.find((id) => id === civ) ?? choice.civ),
      primary: isColor(primary) ? primary : null,
      secondary: isColor(secondary) ? secondary : null,
    }
  })
}

/** Reparte las civilizaciones que se han dejado al azar: antes las que no lleve nadie. */
function drawCivs(wanted: readonly Choice['civ'][], seed: string): CivId[] {
  const rng = createRng(`bandos-${seed}`)
  const used = new Set<string>(wanted)
  return wanted.map((civ) => {
    if (civ !== 'azar') return civ
    const unused = CIV_IDS.filter((id) => !used.has(id))
    const pool = unused.length > 0 ? unused : CIV_IDS
    const drawn = pool[rng.int(0, pool.length - 1)]!
    used.add(drawn)
    return drawn
  })
}

/**
 * Decide cómo queda cada bando. Los colores elegidos a mano mandan y los demás se apartan
 * de ellos: nunca hay dos principales casi iguales. La misma semilla reparte siempre lo mismo.
 */
export function resolveSides(choices: readonly Choice[], count: number, seed: string): Side[] {
  const all = Array.from({ length: count }, (_, player) => choices[player] ?? OPEN)
  const civs = drawCivs(all.map(({ civ }) => civ), seed)
  const primaries: (string | null)[] = all.map(() => null)
  const free = (color: string) => primaries.every((other) => other === null || !alike(other, color))
  for (const [player, { primary }] of all.entries()) if (primary && free(primary)) primaries[player] = primary
  for (const [player, civ] of civs.entries()) primaries[player] ??= [PAIRS[civ][0], ...COLORS].find(free)!
  return civs.map((civ, player) => {
    const primary = primaries[player]!
    // El que pone el juego tiene que resaltar sobre el principal.
    const secondary = all[player]!.secondary ?? [PAIRS[civ][1], ...COLORS.toReversed()].find((color) => !alike(color, primary))!
    return { civ, primary, secondary }
  })
}

/**
 * Quién lleva ya un color principal casi igual, o -1 si está libre para ese bando. Los que ha
 * puesto el juego a los rivales no cuentan, porque se apartan solos.
 */
export function ownerOf(color: string, player: number, choices: readonly Choice[], sides: readonly Side[]): number {
  return sides.findIndex(({ primary }, other) => other !== player && (other === PLAYER || choices[other]?.primary === primary) && alike(primary, color))
}

/** Cómo se llama a un bando en los paneles. */
export const sideName = (player: number, count: number): string => (player === PLAYER ? 'Tú' : count > 2 ? `Rival ${player}` : 'Rival')

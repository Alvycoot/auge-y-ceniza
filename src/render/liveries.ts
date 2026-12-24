import { Color } from 'three/webgpu'
import type { CivId } from '../sim/civs.ts'
import type { UnitType } from '../sim/units.ts'

/** Cómo viste un bando: el estilo de su civilización y sus dos colores. */
export interface Livery {
  readonly civ: CivId
  readonly primary: string
  readonly secondary: string
  /** Tropas que puede llevar además de las que sabe entrenar: las que da una misión. */
  readonly gifts?: readonly UnitType[]
}

/** Bandos que caben en una partida. */
const MOST = 4

/**
 * Los colores de los bandos. Todos los materiales leen estas mismas listas en cada imagen:
 * para cambiar un color basta con tocarlas, sin rehacer nada.
 */
export class TeamColors {
  readonly primary = Array.from({ length: MOST }, () => new Color())
  readonly secondary = Array.from({ length: MOST }, () => new Color())

  set(liveries: readonly Livery[]): void {
    for (const [player, { primary, secondary }] of liveries.entries()) {
      this.primary[player]!.set(primary)
      this.secondary[player]!.set(secondary)
    }
  }
}

/** Nombre del modelo de algo: el de su civilización o, si no hay, el que comparten todas. */
export function styled(models: Readonly<Record<string, unknown>>, name: string, civ: CivId): string {
  const own = `${name}_${civ}`
  return own in models ? own : name
}

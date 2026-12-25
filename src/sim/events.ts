import type { Bag, BuildingType } from './economy/rules.ts'
import type { GoalState } from './missions/script.ts'
import type { Civilian, UnitType } from './units.ts'

/** Algo que merece la pena contar en pantalla, dibujar o hacer sonar. */
export type GameEvent =
  | { kind: 'built'; player: number; building: BuildingType; x: number; y: number }
  | { kind: 'trained'; player: number; unit: UnitType; x: number; y: number }
  | { kind: 'aged'; player: number; age: number }
  /** Falta sitio para lo que hay en cola. */
  | { kind: 'full'; player: number }
  /** No hay con qué pagar una reparación. */
  | { kind: 'broke'; player: number }
  /** Ha caído una unidad. `from` es el bando que la ha derribado, o -1. */
  | { kind: 'died'; player: number; from: number; unit: number; type: number; x: number; y: number; faceX: number; faceY: number }
  /** Ha caído un edificio o una obra. `x` e `y` son su centro y `loot`, lo que se lleva quien lo derriba, si es de los que saquean. */
  | { kind: 'razed'; player: number; from: number; building: number; type: BuildingType; x: number; y: number; side: number; done: boolean; loot: Bag | null }
  /** Han hecho daño a un bando. Como mucho, un aviso por bando y paso. */
  | { kind: 'hurt'; player: number; from: number; what: 'tropa' | Civilian | 'edificio'; x: number; y: number }
  /** Ha caído una piedra. */
  | { kind: 'crash'; x: number; y: number }
  /** Un bando se ha quedado sin centros urbanos: deja la partida. */
  | { kind: 'fallen'; player: number }
  /** Un bando ha ganado: es el único que queda o lo dice la misión. */
  | { kind: 'won'; player: number }
  /** Quien explora por su cuenta ha visto ya todo lo que podía ver sin arriesgarse. Se dice una vez. */
  | { kind: 'explored'; player: number }
  /** Un objetivo de la misión aparece, se cumple o se pierde. */
  | { kind: 'goal'; goal: string; state: GoalState }

export type Report = (event: GameEvent) => void

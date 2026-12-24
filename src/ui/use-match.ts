import { useCallback, useSyncExternalStore } from 'react'
import type { Engine } from '../app/engine.ts'
import type { Match } from '../app/match.ts'
import type { BuildingType } from '../sim/economy/rules.ts'

/** La partida en curso. Repinta quien lo usa cuando cambian la selección, los grupos o los avisos. */
export function useMatch(engine: Engine): Match | null {
  useSyncExternalStore(
    useCallback((listener) => engine.onMatch(listener), [engine]),
    () => engine.version,
  )
  return engine.match
}

/** Lo que hará el siguiente clic: colocar un edificio, avanzar atacando o nada especial. */
export const useClickMode = (engine: Engine): BuildingType | 'atacar' | null =>
  useSyncExternalStore(
    useCallback((listener) => engine.commander.onMode(listener), [engine]),
    () => (engine.commander.aiming ? 'atacar' : engine.commander.placing),
  )

/**
 * Para lo que cambia solo mientras pasa el tiempo. `read` resume en un texto lo que se va a
 * enseñar; se mira varias veces por segundo y solo se repinta si ha cambiado.
 */
export function usePulse(engine: Engine, read: () => string): void {
  useSyncExternalStore(
    useCallback((listener) => engine.onPulse(listener), [engine]),
    read,
  )
}

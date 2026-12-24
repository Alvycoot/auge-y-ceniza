import { useCallback, useSyncExternalStore } from 'react'
import type { Engine } from '../app/engine.ts'
import type { Match } from '../app/match.ts'

/** La partida en curso. Repinta quien lo usa cuando cambian la selección, los grupos o los avisos. */
export function useMatch(engine: Engine): Match | null {
  useSyncExternalStore(
    useCallback((listener) => engine.onMatch(listener), [engine]),
    () => engine.version,
  )
  return engine.match
}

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

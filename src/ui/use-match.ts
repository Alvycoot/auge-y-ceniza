import { useSyncExternalStore } from 'react'
import type { Engine } from '../app/engine.ts'
import type { Match } from '../app/match.ts'

/** La partida en curso. Repinta quien lo usa cuando cambian la selección, los grupos o las tropas. */
export function useMatch(engine: Engine): Match | null {
  useSyncExternalStore(
    (listener) => engine.onMatch(listener),
    () => engine.version,
  )
  return engine.match
}

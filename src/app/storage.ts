import { normalizeQuality, type Quality } from '../render/quality.ts'
import { normalizeKeys, type KeyMap } from './keys.ts'

const QUALITY_KEY = 'auge-y-ceniza/graficos'
const KEYS_KEY = 'auge-y-ceniza/teclas'

/** Los ajustes se guardan en el navegador. Si está bloqueado, se juega igual con los de fábrica. */
function load<T>(key: string, normalize: (raw: unknown) => T): T {
  try {
    return normalize(JSON.parse(localStorage.getItem(key) ?? 'null'))
  } catch {
    return normalize(null)
  }
}

function save(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Sin permiso para guardar: no es un error para quien juega.
  }
}

export const loadQuality = (): Quality => load(QUALITY_KEY, normalizeQuality)
export const saveQuality = (quality: Quality) => save(QUALITY_KEY, quality)
export const loadKeys = (): KeyMap => load(KEYS_KEY, normalizeKeys)
export const saveKeys = (keys: KeyMap) => save(KEYS_KEY, keys)

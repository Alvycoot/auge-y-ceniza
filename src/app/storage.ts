import { normalizeQuality, type Quality } from '../render/quality.ts'

const QUALITY_KEY = 'auge-y-ceniza/graficos'

/** Los ajustes se guardan en el navegador. Si está bloqueado, se juega igual con los de fábrica. */
export function loadQuality(): Quality {
  try {
    return normalizeQuality(JSON.parse(localStorage.getItem(QUALITY_KEY) ?? 'null'))
  } catch {
    return normalizeQuality(null)
  }
}

export function saveQuality(quality: Quality): void {
  try {
    localStorage.setItem(QUALITY_KEY, JSON.stringify(quality))
  } catch {
    // Sin permiso para guardar: no es un error para quien juega.
  }
}

import calidad from '../data/calidad.json'
import { clamp } from '../sim/maths.ts'

export type QualityLevel = keyof typeof calidad.niveles

/** Lo que solo se puede poner o quitar. */
export const SWITCHES = ['suavizado', 'oclusion', 'relieve', 'resplandor', 'contorno', 'fondo', 'reflejos', 'niebla', 'hojas'] as const
export type Switch = (typeof SWITCHES)[number]

/** Cada efecto se puede cambiar por separado; los niveles son solo puntos de partida. */
export interface Quality extends Record<Switch, boolean> {
  /** Líneas verticales como máximo; por encima se dibuja a menos resolución. */
  lineas: number
  /** Índice en `calidad.sombras`: 0 las quita. */
  sombras: number
  /** Hierba, flores y piedrecitas: de 0 a 1. */
  detalle: number
}

export const QUALITY_LEVELS = Object.keys(calidad.niveles) as QualityLevel[]
export const SHADOW_PRESETS = calidad.sombras
export const qualityOf = (level: QualityLevel): Quality => ({ ...calidad.niveles[level] })

/** Nivel que coincide con unos ajustes, o `null` si están personalizados. */
export function levelOf(quality: Quality): QualityLevel | null {
  return QUALITY_LEVELS.find((level) => Object.entries(calidad.niveles[level]).every(([key, value]) => quality[key as keyof Quality] === value)) ?? null
}

/** Completa y corrige unos ajustes guardados, que pueden venir de otra versión. */
export function normalizeQuality(input: unknown): Quality {
  const raw = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>
  // Lo que falte, por ser de una versión anterior, sale del nivel que coincide en todo lo demás.
  const fits = (level: QualityLevel) => Object.entries(calidad.niveles[level]).every(([key, value]) => raw[key] === undefined || raw[key] === value)
  const base = qualityOf((['media', ...QUALITY_LEVELS] as const).find(fits) ?? 'media')
  const number = (key: 'lineas' | 'sombras' | 'detalle', min: number, max: number) => {
    const v = raw[key]
    return typeof v === 'number' && Number.isFinite(v) ? clamp(v, min, max) : base[key]
  }
  const switches = Object.fromEntries(SWITCHES.map((key) => [key, typeof raw[key] === 'boolean' ? raw[key] : base[key]])) as Record<Switch, boolean>
  return {
    ...switches,
    lineas: Math.round(number('lineas', 480, 4320)),
    sombras: Math.round(number('sombras', 0, SHADOW_PRESETS.length - 1)),
    detalle: number('detalle', 0, 1),
  }
}

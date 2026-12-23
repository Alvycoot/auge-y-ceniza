import calidad from '../data/calidad.json'
import { clamp } from '../sim/maths.ts'

export type QualityLevel = keyof typeof calidad.niveles

/** Cada efecto se puede cambiar por separado; los niveles son solo puntos de partida. */
export interface Quality {
  /** Líneas verticales como máximo; por encima se dibuja a menos resolución. */
  lineas: number
  suavizado: boolean
  /** Índice en `calidad.sombras`: 0 las quita. */
  sombras: number
  oclusion: boolean
  relieve: boolean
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
  const base = qualityOf('media')
  if (typeof input !== 'object' || input === null) return base
  const raw = input as Record<string, unknown>
  const number = (key: 'lineas' | 'sombras' | 'detalle', min: number, max: number) => {
    const v = raw[key]
    return typeof v === 'number' && Number.isFinite(v) ? clamp(v, min, max) : base[key]
  }
  const flag = (key: 'suavizado' | 'oclusion' | 'relieve') => (typeof raw[key] === 'boolean' ? (raw[key] as boolean) : base[key])
  return {
    lineas: Math.round(number('lineas', 480, 4320)),
    suavizado: flag('suavizado'),
    sombras: Math.round(number('sombras', 0, SHADOW_PRESETS.length - 1)),
    oclusion: flag('oclusion'),
    relieve: flag('relieve'),
    detalle: number('detalle', 0, 1),
  }
}

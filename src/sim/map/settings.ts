import { clamp } from '../maths.ts'
import { MAP_SIZES, MAP_TYPES, type MapSettings } from './types.ts'

export const DEFAULT_SETTINGS: MapSettings = {
  semilla: 'ceniza',
  tipo: 'llanura',
  tamano: 'mediano',
  jugadores: 2,
  agua: 35,
  bosques: 50,
  riqueza: 50,
}

export const SEED_MAX_LENGTH = 24

const percent = (v: unknown, fallback: number) => {
  const n = Number(v)
  return v === null || v === '' || !Number.isFinite(n) ? fallback : clamp(Math.round(n), 0, 100)
}

/** Completa y corrige unos ajustes que pueden venir de un enlace o de una partida guardada. */
export function normalizeSettings(input: Partial<Record<keyof MapSettings, unknown>>): MapSettings {
  const d = DEFAULT_SETTINGS
  const semilla = String(input.semilla ?? '').trim().slice(0, SEED_MAX_LENGTH)
  const jugadores = Math.round(Number(input.jugadores ?? d.jugadores))
  return {
    semilla: semilla || d.semilla,
    tipo: MAP_TYPES.find((t) => t === input.tipo) ?? d.tipo,
    tamano: MAP_SIZES.find((t) => t === input.tamano) ?? d.tamano,
    jugadores: Number.isFinite(jugadores) ? clamp(jugadores, 2, 4) : d.jugadores,
    agua: percent(input.agua ?? null, d.agua),
    bosques: percent(input.bosques ?? null, d.bosques),
    riqueza: percent(input.riqueza ?? null, d.riqueza),
  }
}

/** Ajustes en forma de enlace, para compartir un mapa. */
export function settingsToQuery(settings: MapSettings): string {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(settings)) params.set(key, String(value))
  return params.toString()
}

export function settingsFromQuery(query: string): MapSettings {
  return normalizeSettings(Object.fromEntries(new URLSearchParams(query)))
}

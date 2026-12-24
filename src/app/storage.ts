import juego from '../data/juego.json'
import { normalizeQuality, type Quality } from '../render/quality.ts'
import { DIFFICULTIES, type Difficulty } from '../sim/ai/levels.ts'
import { normalizeSettings } from '../sim/map/settings.ts'
import type { MapSettings } from '../sim/map/types.ts'
import { normalizeProgress, type Progress } from './campaign.ts'
import { normalizeKeys, type KeyMap } from './keys.ts'
import { normalizeSound, type Sound } from './music.ts'
import { normalizeChoices, type Choice } from './sides.ts'

const QUALITY_KEY = `${juego.clave}/graficos`
const KEYS_KEY = `${juego.clave}/teclas`
const DIFFICULTY_KEY = `${juego.clave}/dificultad`
const SIDES_KEY = `${juego.clave}/bandos`
const SOUND_KEY = `${juego.clave}/sonido`
const MAP_KEY = `${juego.clave}/mapa`
const CAMPAIGN_KEY = `${juego.clave}/campana`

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
export const loadDifficulty = (): Difficulty => load(DIFFICULTY_KEY, (raw) => DIFFICULTIES.find((level) => level === raw) ?? 'normal')
export const saveDifficulty = (difficulty: Difficulty) => save(DIFFICULTY_KEY, difficulty)
export const loadChoices = (): Choice[] => load(SIDES_KEY, normalizeChoices)
export const saveChoices = (choices: readonly Choice[]) => save(SIDES_KEY, choices)
/** Los últimos ajustes del mapa de la partida rápida. */
export const loadMap = (): MapSettings => load(MAP_KEY, (raw) => normalizeSettings((raw ?? {}) as Partial<MapSettings>))
export const saveMap = (settings: MapSettings) => save(MAP_KEY, settings)
export const loadSound = (): Sound => load(SOUND_KEY, normalizeSound)
export const saveSound = (sound: Sound) => save(SOUND_KEY, sound)
/** Las misiones ganadas. */
export const loadProgress = (): Progress => load(CAMPAIGN_KEY, normalizeProgress)
export const saveProgress = (progress: Progress) => save(CAMPAIGN_KEY, progress)

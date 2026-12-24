import type { Terrain } from '../render/camera-rig.ts'
import type { Weather } from '../render/daylight.ts'
import { Flight, type Waypoint } from '../render/flight.ts'
import { normalizeSettings } from '../sim/map/settings.ts'
import type { Base, GameMap } from '../sim/map/types.ts'
import type { Side } from './sides.ts'

/** El fondo del menú: siempre el mismo mapa, con un pueblo de cada civilización. */
export const SCENE_MAP = normalizeSettings({ semilla: 'portada', tipo: 'llanura', tamano: 'pequeno', jugadores: 3, agua: 40, bosques: 55 })
export const SCENE_SIDES: readonly Side[] = [
  { civ: 'romanos', primary: '#c9302c', secondary: '#edbd2e' },
  { civ: 'vikingos', primary: '#2f62d6', secondary: '#f2ece0' },
  { civ: 'egipcios', primary: '#17b3ad', secondary: '#edbd2e' },
]

/** Amanece, y queda niebla en las hondonadas. */
export const SCENE_WEATHER: Weather = { dawn: 0.8, mist: 0 }

/** Casillas por segundo a las que vuela la cámara. */
const SPEED = 1.5

/** Una vuelta por los pueblos: pasa despacio por delante de cada uno y cruza el campo hasta el siguiente. */
export function sceneFlight({ bases, size }: GameMap, terrain: Terrain): Flight {
  const path = bases.flatMap((base: Base): Waypoint[] => {
    const [x, z] = [base.x + 0.5, base.y + 0.5]
    return [
      { x: x - 16, z: z + 24, height: 9, lookX: x - 2, lookZ: z },
      { x: x + 10, z: z + 22, height: 8, lookX: x + 2, lookZ: z },
    ]
  })
  return new Flight(path.map((point) => ({ ...point, z: Math.min(point.z, size + 10) })), terrain, SPEED)
}

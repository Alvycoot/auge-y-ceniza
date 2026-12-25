import type { BuildingType } from '../sim/economy/rules.ts'
import { generateMap } from '../sim/map/generate.ts'
import { normalizeSettings } from '../sim/map/settings.ts'
import { InstantPaths } from '../sim/paths/service.ts'
import { TICKS } from '../sim/ticks.ts'
import { Match } from './match.ts'
import { cardOf, type Saves } from './saves.ts'
import { PLAYER, resolveSides } from './sides.ts'

/**
 * Partidas preparadas para probar un cambio sin tener que jugar hasta llegar a él. Solo las hay
 * en desarrollo: al abrir el juego con `?prueba=cuarteles` queda una guardada, lista en «Continuar».
 */
const TRIALS: Record<string, (match: Match) => void> = {
  /** Cinco cuarteles juntos y otro que queda fuera de la imagen, dos galerías, casas y recursos de sobra. */
  cuarteles(match) {
    match.me.age = 1
    match.me.stock.fill(4000)
    for (const [dx, dy] of [[-12, 8], [-6, 9], [0, 9], [6, 9], [12, 8]]) put(match, 'cuartel', dx!, dy!)
    for (const [dx, dy] of [[-13, 0], [13, 0]]) put(match, 'galeria', dx!, dy!)
    for (let dx = -12; dx <= 12; dx += 4) put(match, 'casa', dx, -9)
    for (const dx of [21, 30]) put(match, 'torre', dx, 3)
    put(match, 'cuartel', 36, 3)
  },
}

/** Levanta un edificio en el hueco más cercano a un punto, en casillas desde el centro de la base. */
function put(match: Match, type: BuildingType, dx: number, dy: number): void {
  const { x, y } = match.base!
  for (let r = 0; r < 12; r++) {
    for (let ty = y + dy - r; ty <= y + dy + r; ty++) {
      for (let tx = x + dx - r; tx <= x + dx + r; tx++) {
        if (Math.max(Math.abs(tx - x - dx), Math.abs(ty - y - dy)) < r || match.economy.site(PLAYER, type, tx, ty).problem) continue
        match.economy.found(type, PLAYER, tx, ty)
        // Cada edificio deja ver un poco más allá: sin eso no se podría poner el siguiente.
        match.advance(1 / TICKS)
        return
      }
    }
  }
}

/** Prepara una de esas partidas y la guarda. ¿Existía? */
export async function prepareTrial(saves: Saves, name: string): Promise<boolean> {
  const trial = Object.hasOwn(TRIALS, name) && TRIALS[name]
  if (!trial) return false
  const map = generateMap(normalizeSettings({ semilla: 'prueba', tipo: 'llanura', tamano: 'mediano', jugadores: 2 }))
  const free = { primary: null, secondary: null }
  const sides = resolveSides([{ civ: 'romanos', ...free }, { civ: 'vikingos', ...free }], 2, 'prueba')
  const match = new Match(map, (grid) => new InstantPaths(grid), { sides, difficulty: 'facil' })
  trial(match)
  while (match.tick < TICKS) match.advance(1 / TICKS)
  const { x, y } = match.base!
  await saves.keep({ ...cardOf(match), id: `prueba-${name}`, auto: false, photo: null }, { match: match.save(), camera: { x, z: y + 5, distance: 52 } })
  return true
}

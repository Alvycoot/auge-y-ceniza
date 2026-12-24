import { describe, expect, it } from 'vitest'
import tropas from '../../src/data/tropas.json' with { type: 'json' }
import { composeArmy, Match } from '../../src/app/match.ts'
import { generateMap } from '../../src/sim/map/generate.ts'
import { normalizeSettings } from '../../src/sim/map/settings.ts'
import { InstantPaths } from '../../src/sim/paths/service.ts'
import { worstOverlap } from '../simulacion/ayudas.ts'

const map = generateMap(normalizeSettings({ semilla: 'pruebas', tipo: 'llanura', tamano: 'pequeno', jugadores: 3 }))
const start = (army = 30) => new Match(map, (grid) => new InstantPaths(grid), army)
const mine = (match: Match) => match.units.all.filter(match.isMine)
/** Deja pasar unos segundos a un ritmo de fotogramas fijo. */
function play(match: Match, seconds: number, fps = 60): void {
  for (let k = 0; k < Math.round(seconds * fps); k++) match.advance(1 / fps)
}

/** Rutas que no llegan hasta que se abre el paso. */
class HeldPaths extends InstantPaths {
  open = false

  override has(id: number): boolean {
    return this.open && super.has(id)
  }
}

describe('ejércitos', () => {
  it('se reparten según los porcentajes y siempre suman lo pedido', () => {
    for (const size of [0, 1, 7, 30, 100, 250, 500]) expect(composeArmy(size, tropas.ejercito.reparto)).toHaveLength(size)
    const army = composeArmy(100, tropas.ejercito.reparto)
    expect(army.filter((type) => type === 'soldado')).toHaveLength(50)
    expect(army.filter((type) => type === 'jinete')).toHaveLength(15)
  })

  it('cada bando empieza con sus tropas, sin pisarse', () => {
    const match = start(100)
    expect(mine(match)).toHaveLength(100)
    const players = match.units.all.map((id) => match.units.data.Unit.player[id])
    expect(new Set(players)).toEqual(new Set([0, 1, 2]))
    expect(worstOverlap(match.simulation)).toBeLessThan(0.02)
  })

  it('hay sitio para 500', () => {
    const match = start(500)
    expect(mine(match)).toHaveLength(500)
    expect(worstOverlap(match.simulation)).toBeLessThan(0.02)
  })

  it('al cambiar de ejército se sueltan la selección y los grupos', () => {
    const match = start(30)
    match.selection.set(mine(match))
    match.saveGroup(1)
    const others = match.units.all.length - 30
    match.setArmy(100)
    expect(match.armySize).toBe(100)
    expect(match.units.all).toHaveLength(others + 100)
    expect(match.selected).toEqual([])
    expect(match.selection.group(1)).toEqual([])
  })
})

describe('partida', () => {
  it('va igual a 30, 60 o 144 imágenes por segundo', () => {
    const hashes = [30, 60, 144].map((fps) => {
      const match = start()
      match.selection.set(mine(match))
      match.move(48, 48)
      play(match, 4, fps)
      // Al contar fracciones de segundo puede quedar un paso a medias: se iguala.
      while (match.simulation.tick < 80) match.simulation.step()
      expect(match.simulation.tick).toBe(80)
      return match.simulation.hash()
    })
    expect(new Set(hashes).size).toBe(1)
  })

  it('tras un parón no intenta recuperar todo el tiempo de golpe', () => {
    const match = start()
    match.advance(30)
    expect(match.simulation.tick).toBeLessThan(6)
  })

  it('si falta una ruta espera, y sigue en cuanto llega', () => {
    let paths!: HeldPaths
    const match = new Match(map, (grid) => (paths = new HeldPaths(grid)), 30)
    match.selection.set(mine(match))
    match.move(map.bases[1]!.x, map.bases[1]!.y)
    play(match, 1)
    const stopped = match.simulation.tick
    expect(stopped).toBeLessThan(8)
    expect(match.between).toBeLessThanOrEqual(1)
    paths.open = true
    play(match, 1)
    expect(match.simulation.tick).toBeGreaterThan(stopped + 15)
  })

  it('enseña el destino y el sitio de cada unidad, y luego los borra', () => {
    const match = start()
    match.selection.set(mine(match).slice(0, 10))
    match.move(48, 48)
    expect(match.goals).toHaveLength(1)
    play(match, 0.2)
    expect(match.goals).toHaveLength(11)
    play(match, 1.5)
    expect(match.goals).toHaveLength(0)
  })

  it('las tropas de otro bando se miran, pero no obedecen ni se guardan en grupos', () => {
    const match = start()
    const foe = match.units.all.find((id) => !match.isMine(id))!
    match.selection.set([foe])
    expect(match.watching).toBe(true)
    match.saveGroup(1)
    match.move(48, 48)
    play(match, 0.5)
    expect(match.units.isMoving(foe)).toBe(false)
    expect(match.goals).toHaveLength(0)
    expect(match.selection.group(1)).toEqual([])
  })

  it('cuenta las tropas elegidas por tipo', () => {
    const match = start(100)
    const counts = Object.fromEntries(match.countTypes(mine(match)).map(({ type, count }) => [type, count]))
    expect(counts).toEqual({ aldeano: 10, soldado: 50, jinete: 15, arquero: 25 })
  })
})

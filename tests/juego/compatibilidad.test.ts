import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { deserialize, serialize } from 'node:v8'
import { gunzipSync, gzipSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { Match, RECORD, type SavedMatch } from '../../src/app/match.ts'
import { FORMAT } from '../../src/app/saves.ts'
import { defaultChoices, PLAYER, resolveSides, type Side } from '../../src/app/sides.ts'
import type { Board } from '../../src/sim/ai/camp.ts'
import { Rival } from '../../src/sim/ai/rival.ts'
import { generateMap } from '../../src/sim/map/generate.ts'
import { normalizeSettings } from '../../src/sim/map/settings.ts'
import { SCOUT } from '../../src/sim/economy/rules.ts'
import type { MapSettings } from '../../src/sim/map/types.ts'
import { InstantPaths } from '../../src/sim/paths/service.ts'
import type { WalkGrid } from '../../src/sim/paths/walk-grid.ts'
import { TICKS } from '../../src/sim/simulation.ts'

/**
 * Una partida guardada de verdad, con la que se comprueba que las que la gente tiene en su
 * navegador se siguen abriendo. Si esta prueba falla es que ya no se abren: o se arregla, o se
 * sube `FORMAT` y se rehace la muestra, borrando el archivo y pasando esta misma prueba.
 */
const FILE = new URL('./partida-guardada.bin', import.meta.url)
/** Lo bastante para que haya de todo: otra edad, cultivos, ejércitos y alguna batalla. */
const MINUTES = 13

interface Sample {
  format: number
  settings: MapSettings
  fingerprint: string
  sides: Side[]
  hash: string
  match: SavedMatch
}

const paths = (grid: WalkGrid) => new InstantPaths(grid)

function makeSample(): void {
  const map = generateMap(normalizeSettings({ semilla: 'muestra', tipo: 'bosque', tamano: 'pequeno', jugadores: 3 }))
  const sides = resolveSides(defaultChoices(), 3, 'muestra')
  const match = new Match(map, paths, { sides, difficulty: 'dificil' })
  const rivals = Reflect.get(match.simulation, 'rivals') as Rival[]
  // Por quien juega decide otro rival. No se guarda: al seguir la partida, su bando se queda sin órdenes nuevas.
  rivals.push(new Rival(Reflect.get(rivals[0]!, 'board') as Board, PLAYER, 'dificil'))
  while (match.tick < MINUTES * 60 * TICKS && !match.outcome) match.advance(1 / TICKS)
  if (match.outcome) throw new Error(`Ha acabado a los ${match.seconds} segundos: hacen falta menos minutos u otra semilla`)
  rivals.pop()
  match.selection.set(match.army.slice(0, 12))
  match.saveGroup(1)
  const sample: Sample = { format: FORMAT, settings: map.settings, fingerprint: map.report.fingerprint, sides, hash: match.simulation.hash(), match: match.save() }
  writeFileSync(FILE, gzipSync(serialize(sample), { level: 9 }))
}

describe('partidas guardadas con versiones anteriores', () => {
  it('se siguen abriendo', { timeout: 60_000 }, () => {
    if (!existsSync(FILE) && !process.env.CI) makeSample()
    const sample = deserialize(gunzipSync(readFileSync(FILE))) as Sample
    expect(sample.format).toBe(FORMAT)
    const map = generateMap(sample.settings)
    expect(map.report.fingerprint).toBe(sample.fingerprint)
    const match = new Match(map, paths, { sides: sample.sides, difficulty: 'dificil', saved: sample.match })
    expect(match.simulation.hash()).toBe(sample.hash)
    expect(match.selection.group(1).length).toBeGreaterThan(0)
    // Los centros urbanos medían entonces una casilla menos por lado, y así se quedan.
    expect([...match.economy.buildings.all].filter(({ type }) => type === 'centro').map(({ side }) => side)).toEqual([5, 5, 5])
    // Tampoco había exploradores: cada uno puede entrenar el suyo.
    expect(match.countTypes(match.units.all).some(({ type }) => type === 'explorador')).toBe(false)
    match.me.stock.fill(500)
    expect(match.refusesTraining(SCOUT)).toBeNull()

    match.paused = false
    const from = match.tick
    while (match.tick < from + 90 * TICKS && !match.outcome) match.advance(1 / TICKS)
    expect(match.units.all.length).toBeGreaterThan(20)
    const { x, y } = match.units.data.Position
    for (const id of match.units.all) expect(Number.isFinite(x[id]) && Number.isFinite(y[id])).toBe(true)
    expect(match.history.army.length).toBe(Math.floor(match.tick / TICKS / RECORD) + 1)
    for (const { stock } of match.economy.players) for (const amount of stock) expect(amount).toBeGreaterThanOrEqual(0)
  })
})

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
 * Partidas guardadas de verdad, con las que se comprueba que las que la gente tiene en su
 * navegador se siguen abriendo: una por cada versión publicada que empezó a guardar algo nuevo.
 * Si esta prueba falla es que ya no se abren. O se arregla, o se sube `FORMAT`, se quitan de aquí
 * las anteriores y se rehace la última, borrando su archivo y pasando esta misma prueba.
 */
const SAMPLES = [
  // Los centros urbanos medían una casilla menos por lado, y así se quedan. Tampoco había exploradores.
  { version: '0.6', side: 5, scouts: false },
  { version: '0.9', side: 6, scouts: true },
]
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

function makeSample(file: URL): void {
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
  // Tres paradas en fila: la primera orden borra lo que estuvieran haciendo.
  const { x, y } = match.base!
  for (const [dx, dy] of [[9, 0], [9, 9], [0, 9]] as const) match.move(x + dx, y + dy, dy > 0)
  match.advance(1 / TICKS)
  const sample: Sample = { format: FORMAT, settings: map.settings, fingerprint: map.report.fingerprint, sides, hash: match.simulation.hash(), match: match.save() }
  writeFileSync(file, gzipSync(serialize(sample), { level: 9 }))
}

describe('partidas guardadas con versiones anteriores', () => {
  it.each(SAMPLES)('las de la $version se siguen abriendo', { timeout: 60_000 }, ({ version, side, scouts }) => {
    const file = new URL(`./partida-${version}.bin`, import.meta.url)
    if (!existsSync(file) && !process.env.CI) makeSample(file)
    const sample = deserialize(gunzipSync(readFileSync(file))) as Sample
    expect(sample.format).toBe(FORMAT)
    const map = generateMap(sample.settings)
    expect(map.report.fingerprint).toBe(sample.fingerprint)
    const match = new Match(map, paths, { sides: sample.sides, difficulty: 'dificil', saved: sample.match })
    expect(match.simulation.hash()).toBe(sample.hash)
    expect(match.selection.group(1).length).toBeGreaterThan(0)
    const seats = [...match.economy.buildings.all].filter(({ type }) => type === 'centro')
    expect(seats.map((seat) => seat.side)).toEqual([side, side, side])
    match.selection.set(match.units.all.filter(match.isMine))
    expect(match.scouts).toHaveLength(scouts ? 1 : 0)
    expect(match.exploring).toBe(scouts)
    // Quien no tiene explorador puede entrenar el suyo.
    match.me.stock.fill(500)
    match.selection.setBuildings([seats.find(({ player }) => player === PLAYER)!.id])
    expect(match.chosen).toHaveLength(1)
    expect(match.refusesTraining(SCOUT)).toBe(scouts ? 'tope' : null)
    match.selection.set(match.selection.group(1))
    expect(match.route.stops).toHaveLength(scouts ? 3 : 0)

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

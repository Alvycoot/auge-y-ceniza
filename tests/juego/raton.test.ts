import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Commander } from '../../src/app/commander.ts'
import { Match } from '../../src/app/match.ts'
import { PLAYER, resolveSides } from '../../src/app/sides.ts'
import type { View } from '../../src/render/view.ts'
import type { Building } from '../../src/sim/economy/buildings.ts'
import { BUILDINGS, type BuildingType } from '../../src/sim/economy/rules.ts'
import { generateMap } from '../../src/sim/map/generate.ts'
import { normalizeSettings } from '../../src/sim/map/settings.ts'
import { InstantPaths } from '../../src/sim/paths/service.ts'

const map = generateMap(normalizeSettings({ semilla: 'pruebas', tipo: 'llanura', tamano: 'pequeno', jugadores: 2 }))
const sides = resolveSides([{ civ: 'romanos', primary: null, secondary: null }, { civ: 'vikingos', primary: null, secondary: null }], 2, 'pruebas')
/** Pantalla de prueba, con una cámara que mira desde el sur inclinada 45 grados. */
const [WIDE, TALL, TILE, TILT] = [1200, 800, 16, Math.SQRT1_2]

describe('elegir edificios con el ratón', () => {
  let match: Match
  let commander: Commander
  let clock: number
  /** El punto del mapa que se ve en el centro de la pantalla. */
  let look: { x: number; z: number }
  let canvas: HTMLElement
  /** Las señales que se le ponen al mapa y que miran los estilos. */
  let marks: Set<string>

  const project = (x: number, y: number, z: number, out: { x: number; y: number; depth: number }) => {
    out.x = WIDE / 2 + (x - look.x) * TILE
    out.y = TALL / 2 + (z - look.z - y) * TILT * TILE
    out.depth = 100 - (z + y) * TILT
    return true
  }

  beforeEach(() => {
    clock = 1000
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    vi.stubGlobal('window', new EventTarget())
    vi.spyOn(performance, 'now').mockImplementation(() => clock)
    match = new Match(map, (grid) => new InstantPaths(grid), { sides })
    look = { x: match.base!.x, z: match.base!.y }
    marks = new Set()
    const toggleAttribute = (name: string, on: boolean) => (on ? marks.add(name) : marks.delete(name))
    canvas = Object.assign(new EventTarget(), { style: {}, toggleAttribute, setPointerCapture() {}, getBoundingClientRect: () => ({ left: 0, top: 0, right: WIDE, bottom: TALL, width: WIDE, height: TALL }) }) as unknown as HTMLElement
    const { Position } = match.units.data
    const view = { projector: () => project, terrainAt: () => null, floorOf: () => 0, tallOf: ({ type }: Building) => BUILDINGS[type].alto, units: { shown: { x: Position.x, y: new Float32Array(Position.x.length), z: Position.y } } }
    commander = new Commander(canvas, view as unknown as View)
    commander.match = match
    commander.setEnabled(true)
  })
  afterEach(() => {
    commander.dispose()
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  /** Pone un edificio propio y terminado en el primer hueco que haya junto a la base. */
  function put(type: BuildingType): Building {
    const { x, y } = match.base!
    for (let r = 5; r < 20; r++) for (let dx = -r; dx <= r; dx++) for (const dy of [-r, r]) if (match.economy.site(PLAYER, type, x + dx, y + dy).problem === null) {
      const building = match.economy.found(type, PLAYER, x + dx, y + dy)
      match.advance(0.06)
      return building
    }
    throw new Error('No cabe en ningún sitio')
  }
  /** Un clic en la pared de un edificio, a cierto tiempo del anterior. */
  function click({ x, y, side }: Building, { after = 1000, shift = false, ctrl = false } = {}): void {
    clock += after
    const at = { x: 0, y: 0, depth: 0 }
    project(x + side / 2, 0.4, y + side, at)
    for (const type of ['pointerdown', 'pointerup']) canvas.dispatchEvent(Object.assign(new Event(type), { button: 0, clientX: at.x, clientY: at.y, shiftKey: shift, ctrlKey: ctrl, pointerId: 1 }))
  }
  const ids = (...list: Building[]) => list.map(({ id }) => id).sort((a, b) => a - b)

  it('un clic elige uno, y un doble clic todos los iguales que se ven', () => {
    const [first, second, third] = [put('cuartel'), put('cuartel'), put('cuartel')]
    const house = put('casa')
    click(first)
    expect(match.selection.buildings).toEqual([first.id])
    click(first, { after: 450 })
    expect(match.selection.buildings).toEqual(ids(first, second, third))
    click(house)
    expect(match.selection.buildings).toEqual([house.id])
  })

  it('dos clics despacio, o en dos distintos, no son un doble clic', () => {
    const [first, second] = [put('cuartel'), put('cuartel')]
    click(first)
    click(first, { after: 600 })
    expect(match.selection.buildings).toEqual([first.id])
    click(second, { after: 100 })
    expect(match.selection.buildings).toEqual([second.id])
  })

  it('mientras pueda venir el segundo clic, el panel que se abre deja pasar el ratón', () => {
    const barracks = put('cuartel')
    click(barracks)
    expect(marks).toContain('data-doble')
    vi.advanceTimersByTime(300)
    click(barracks, { after: 300 })
    expect(marks).toContain('data-doble')
    vi.advanceTimersByTime(300)
    expect(marks, 'cuenta desde el primero').not.toContain('data-doble')
    click(barracks)
    canvas.dispatchEvent(Object.assign(new Event('pointermove'), { clientX: 0, clientY: 0 }))
    expect(marks, 'el cursor se ha ido: puede ir al panel').not.toContain('data-doble')
    click(barracks)
    commander.setEnabled(false)
    expect(marks, 'se ha abierto un menú').not.toContain('data-doble')
  })

  it('los que quedan fuera de la pantalla no entran, pero se pueden sumar después', () => {
    const all = Array.from({ length: 6 }, () => put('cuartel'))
    const { x: middle } = match.base!
    const [east, west] = [all.filter(({ x }) => x >= middle), all.filter(({ x, side }) => x + side <= middle)]
    const [other] = west
    expect(Math.min(east.length, west.length)).toBeGreaterThan(1)
    // Los que quedarían a medias se quitan: esos sí cuentan como vistos.
    for (const one of all) if (!east.includes(one) && !west.includes(one)) match.economy.raze(one, -1)
    match.advance(0.06)
    // El borde izquierdo de la pantalla cae justo en medio de la base.
    look.x = middle + WIDE / 2 / TILE
    click(east[0]!, { ctrl: true })
    expect(match.selection.buildings, 'con Ctrl basta un clic').toEqual(ids(...east))
    look.x = middle - WIDE / 2 / TILE
    click(other!, { shift: true })
    expect(match.selection.buildings).toEqual(ids(...east, other!))
    click(other!, { shift: true, after: 200 })
    expect(match.selection.buildings, 'doble clic con mayúsculas').toEqual(ids(...east, ...west))
    click(other!, { shift: true })
    expect(match.selection.buildings, 'otro clic lo quita').toEqual(ids(...east, ...west.slice(1)))
  })

  it('con mayúsculas no se mezclan edificios distintos ni se pierde lo elegido', () => {
    const barracks = put('cuartel')
    const house = put('casa')
    click(barracks)
    click(house, { shift: true })
    expect(match.selection.buildings).toEqual([barracks.id])
    expect(match.messages.at(-1)!.text).toBe('Solo se eligen juntos edificios iguales y ya terminados')
    const villagers = match.units.all.filter(match.isMine)
    match.selection.set(villagers)
    click(house, { shift: true })
    expect(match.selected).toEqual(villagers)
  })

  it('las obras y los edificios de otros se eligen de uno en uno', () => {
    const barracks = put('cuartel')
    const site = match.economy.buildings.add('cuartel', PLAYER, barracks.x + 5, barracks.y)
    match.advance(0.06)
    click(site)
    click(site, { after: 100 })
    expect(match.selection.buildings).toEqual([site.id])
    click(barracks, { shift: true })
    expect(match.selection.buildings).toEqual([barracks.id])
    click(barracks, { after: 100 })
    expect(match.selection.buildings, 'la obra no obedece: no entra').toEqual([barracks.id])
  })
})

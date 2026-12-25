import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Commander } from '../../src/app/commander.ts'
import { Match } from '../../src/app/match.ts'
import { PLAYER, resolveSides } from '../../src/app/sides.ts'
import type { View } from '../../src/render/view.ts'
import type { Building } from '../../src/sim/economy/buildings.ts'
import { BUILDINGS, type BuildingType } from '../../src/sim/economy/rules.ts'
import { generateMap } from '../../src/sim/map/generate.ts'
import { normalizeSettings } from '../../src/sim/map/settings.ts'
import { RESOURCES } from '../../src/sim/map/types.ts'
import { InstantPaths } from '../../src/sim/paths/service.ts'
import { Task } from '../../src/sim/units.ts'

const map = generateMap(normalizeSettings({ semilla: 'pruebas', tipo: 'llanura', tamano: 'pequeno', jugadores: 2 }))
const sides = resolveSides([{ civ: 'romanos', primary: null, secondary: null }, { civ: 'vikingos', primary: null, secondary: null }], 2, 'pruebas')
/** Pantalla de prueba, con una cámara que mira desde el sur inclinada 45 grados. */
const [WIDE, TALL, TILE, TILT] = [1200, 800, 16, Math.SQRT1_2]

describe('el ratón sobre el mapa', () => {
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
    const terrainAt = (u: number, v: number) => ({ x: look.x + ((u - 0.5) * WIDE) / TILE, y: 0, z: look.z + ((v - 0.5) * TALL) / TILT / TILE })
    const view = {
      projector: () => project,
      terrainAt,
      landscape: { heightAt: () => 0 },
      floorOf: () => 0,
      tallOf: ({ type }: Building) => BUILDINGS[type].alto,
      units: { shown: { x: Position.x, y: new Float32Array(Position.x.length), z: Position.y } },
    }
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
  /** Lo que dice el letrero al llevar el cursor a un punto del mapa, a la altura del pecho de una tropa. */
  function hintAt(x: number, y: number): string | null {
    clock += 1000
    const at = { x: 0, y: 0, depth: 0 }
    project(x, 0.5, y, at)
    let said: string | null = null
    commander.onHint = (hint) => {
      said = hint && hint.text
    }
    canvas.dispatchEvent(Object.assign(new Event('pointermove'), { clientX: at.x, clientY: at.y }))
    commander.update()
    return said
  }
  const hintOver = (unit: number) => hintAt(match.units.data.Position.x[unit]!, match.units.data.Position.y[unit]!)
  /** Deja a una tropa en un punto del mapa. */
  function stand(unit: number, x: number, y: number): void {
    const { Position } = match.units.data
    Position.x[unit] = x
    Position.y[unit] = y
  }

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

  it('al señalar a un aldeano propio se lee lo que lleva, aunque esté pegado a su árbol', () => {
    const [one] = match.units.all.filter(match.isMine)
    expect(hintOver(one!)).toBe('Sin trabajo')
    const { nodes } = match
    const { load } = match.units.data.Job
    const far = (k: number) => Math.hypot(nodes.x[k]! - look.x, nodes.y[k]! - look.z)
    const tree = [...nodes.kind.keys()].filter((k) => RESOURCES[nodes.kind[k]!] === 'madera').reduce((a, b) => (far(b) < far(a) ? b : a))
    match.selection.set([one!])
    match.command({ kind: 'node', id: tree }, nodes.x[tree]!, nodes.y[tree]!)
    for (let k = 0; k < 60 * 60 && load[one!]! < 6; k++) match.advance(1 / 60)
    const cut = match.units.data.Job.target[one!]!
    look = { x: nodes.x[cut]! + 0.5, z: nodes.y[cut]! + 0.5 }
    stand(one!, look.x, look.z + 0.2)
    expect(hintOver(one!)).toBe('Recoge madera: 6 / 10')
    expect(match.hover, 'el árbol se sigue señalando: es adonde iría la orden').not.toBeNull()
    stand(one!, look.x + 6, look.z)
    expect(hintAt(look.x, look.z), 'sin nadie delante, el árbol').toBe(`Árbol: quedan ${nodes.left[cut]!} de madera`)
  })

  it('delante de un edificio se lee lo del aldeano, y si está detrás, lo del edificio', () => {
    const [one] = match.units.all.filter(match.isMine)
    const barracks = put('cuartel')
    stand(one!, barracks.x + 2, barracks.y + barracks.side + 0.4)
    expect(hintOver(one!)).toBe('Sin trabajo')
    stand(one!, barracks.x + 2, barracks.y - 0.6)
    expect(hintOver(one!)).toBe('Cuartel')
  })

  describe('con mayúsculas, unas órdenes detrás de otras', () => {
    /** Pulsa en un punto del suelo; con el botón derecho si no se dice otra cosa. */
    function press(x: number, y: number, { button = 2, shift = false } = {}): void {
      clock += 1000
      const at = { x: 0, y: 0, depth: 0 }
      project(x, 0, y, at)
      canvas.dispatchEvent(Object.assign(new Event('pointerdown'), { button, clientX: at.x, clientY: at.y, shiftKey: shift, ctrlKey: false, pointerId: 1 }))
    }
    /** Lo que tienen mandado las elegidas, por orden. */
    const list = () => match.simulation.squadsOf(match.selected).map(({ doing, pending }) => [doing, ...pending].map(({ kind, x, y }) => `${kind} ${x.toFixed(1)} ${y.toFixed(1)}`))
    const release = (key: string) => window.dispatchEvent(Object.assign(new Event('keyup'), { key }))
    let soldiers: number[]
    /** Tres puntos separados y sin nada cerca. */
    let spots: [number, number][]

    beforeEach(() => {
      const { x, y } = match.base!
      soldiers = match.simulation.spawn(PLAYER, ['soldado', 'soldado', 'jinete'], x, y + 7)
      match.advance(0.06)
      match.selection.set(soldiers)
      spots = []
      const { nodes, simulation: { grid } } = match
      for (let r = 6; r < 20; r++) for (let dx = -r; dx <= r; dx++) for (const dy of [-r, r]) {
        const [ax, ay] = [x + dx + 0.5, y + dy + 0.5]
        const isClear = !grid.blocked[Math.floor(ay) * grid.size + Math.floor(ax)] && [...nodes.x.keys()].every((k) => Math.hypot(nodes.x[k]! + 0.5 - ax, nodes.y[k]! + 0.5 - ay) > 3)
        if (isClear && spots.length < 3 && spots.every(([bx, by]) => Math.hypot(bx - ax, by - ay) > 10)) spots.push([ax, ay])
      }
      expect(spots).toHaveLength(3)
    })
    const text = (kind: string) => spots.map(([x, y]) => `${kind} ${x.toFixed(1)} ${y.toFixed(1)}`)

    it('cada clic derecho se suma a los anteriores, y uno normal los borra', () => {
      press(...spots[0]!)
      press(...spots[1]!, { shift: true })
      press(...spots[2]!, { shift: true })
      expect(list()).toEqual([text('move')])
      match.advance(0.06)
      expect(list()).toEqual([text('move')])
      press(...spots[1]!)
      expect(list()).toEqual([[text('move')[1]]])
    })

    it('los tres con mayúsculas valen igual, y las tropas pasan por los tres', () => {
      for (const spot of spots) press(...spot, { shift: true })
      expect(list()).toEqual([text('move')])
      const { Position } = match.units.data
      const passed = new Set<number>()
      const order: number[] = []
      for (let k = 0; k < 60 * 60; k++) {
        match.advance(1 / 60)
        spots.forEach(([x, y], place) => {
          if (passed.has(place) || !soldiers.every((id) => Math.hypot(Position.x[id]! - x, Position.y[id]! - y) < 3)) return
          passed.add(place)
          order.push(place)
        })
      }
      expect(order).toEqual([0, 1, 2])
      expect(list()).toEqual([])
    })

    it('el camino se ve en cuanto se marca, también en pausa, y solo el de las elegidas', () => {
      match.paused = true
      expect(match.route.stops).toEqual([])
      for (const spot of spots) press(...spot, { shift: true })
      const { route } = match
      expect(route.stops.map(({ turn, x, z }) => `${turn} ${x.toFixed(1)} ${z.toFixed(1)}`)).toEqual(spots.map(([x, y], k) => `${k + 1} ${x.toFixed(1)} ${y.toFixed(1)}`))
      expect(route.starts).toMatchObject([{ ids: soldiers }])
      expect(match.route, 'mientras no cambie nada, no se rehace').toBe(route)
      match.selection.set(soldiers.slice(0, 1))
      expect(match.route.starts).toMatchObject([{ ids: soldiers.slice(0, 1) }])
      match.selection.set([])
      expect(match.route.stops).toEqual([])
      match.selection.set(soldiers)
      press(...spots[1]!)
      expect(match.route.stops, 'una orden suelta no lleva número').toEqual([])
    })

    it('un aldeano va a dos sitios y acaba en el recurso', () => {
      const [one] = match.units.all.filter((id) => match.isMine(id) && match.isVillager(id))
      match.selection.set([one!])
      const { nodes } = match
      const far = (k: number) => Math.hypot(nodes.x[k]! - look.x, nodes.y[k]! - look.z)
      const mine = [...nodes.kind.keys()].filter((k) => RESOURCES[nodes.kind[k]!] === 'oro').reduce((a, b) => (far(b) < far(a) ? b : a))
      press(...spots[0]!, { shift: true })
      press(...spots[1]!, { shift: true })
      match.command({ kind: 'node', id: mine }, 0, 0, true)
      expect(list()).toEqual([[...text('move').slice(0, 2), `gather ${(nodes.x[mine]! + 0.5).toFixed(1)} ${(nodes.y[mine]! + 0.5).toFixed(1)}`]])
      for (let k = 0; k < 60 * 60; k++) match.advance(1 / 60)
      expect(match.units.data.Job.task[one!]).toBe(Task.Gather)
      expect(match.units.data.Job.target[one!]).toBe(mine)
    })

    it('al avanzar atacando se señalan varios, y al soltar mayúsculas se deja de señalar', () => {
      commander.aim(true)
      release('Shift')
      expect(commander.aiming, 'sin haber señalado ninguno, sigue').toBe(true)
      press(...spots[0]!, { button: 0, shift: true })
      press(...spots[1]!, { button: 0, shift: true })
      expect(commander.aiming).toBe(true)
      expect(list()).toEqual([text('assault').slice(0, 2)])
      release('Control')
      expect(commander.aiming).toBe(true)
      release('Shift')
      expect(commander.aiming).toBe(false)
      commander.aim(true)
      press(...spots[2]!, { button: 0 })
      expect(commander.aiming).toBe(false)
      expect(list()).toEqual([[text('assault')[2]]])
    })

    it('la salida de los edificios es una sola, con mayúsculas o sin ellas', () => {
      const barracks = put('cuartel')
      match.selection.setBuildings([barracks.id])
      press(...spots[0]!, { shift: true })
      press(...spots[1]!, { shift: true })
      match.advance(0.06)
      expect(barracks.rally!.x).toBeCloseTo(spots[1]![0])
      expect(barracks.rally!.y).toBeCloseTo(spots[1]![1])
    })

    it('solo se enseña el sitio de cada una cuando salen ya', () => {
      press(...spots[0]!)
      match.advance(0.06)
      expect(match.goals.filter(({ small }) => small)).toHaveLength(3)
      press(...spots[1]!, { shift: true })
      match.advance(0.06)
      expect(match.goals).toHaveLength(1)
      expect(match.goals[0]!.x).toBeCloseTo(spots[1]![0])
    })
  })

  it('de los demás no se cuenta: ni de los soldados propios ni de los aldeanos rivales', () => {
    const { x, y } = match.base!
    const [soldier] = match.simulation.spawn(PLAYER, ['soldado'], x, y + 9)
    const [rival] = match.simulation.spawn(1, ['aldeano'], x + 3, y + 9)
    match.advance(0.06)
    expect(hintOver(soldier!)).toBeNull()
    expect(hintOver(rival!)).toBe('Aldeano rival')
  })
})

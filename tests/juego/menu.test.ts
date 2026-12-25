import { afterEach, describe, expect, it, vi } from 'vitest'
import { Commander } from '../../src/app/commander.ts'
import { Match } from '../../src/app/match.ts'
import { SCENE_MAP, SCENE_SIDES, sceneFlight } from '../../src/app/scene.ts'
import { resolveSides } from '../../src/app/sides.ts'
import { loadMap, saveMap } from '../../src/app/storage.ts'
import { Flight } from '../../src/render/flight.ts'
import { createLandscape } from '../../src/render/landscape.ts'
import type { View } from '../../src/render/view.ts'
import { CIV_IDS } from '../../src/sim/civs.ts'
import { generateMap } from '../../src/sim/map/generate.ts'
import { normalizeSettings } from '../../src/sim/map/settings.ts'
import { InstantPaths } from '../../src/sim/paths/service.ts'
import { clockText, percentText, progressText, sidesText, timeText, titleText, waitingText, whenText } from '../../src/ui/texts.ts'

afterEach(() => vi.unstubAllGlobals())

describe('la cámara del menú', () => {
  const flat = { size: 64, maxHeight: 6, heightAt: () => 0 }
  const at = (x: number, z: number) => ({ x, z, height: 8, lookX: x, lookZ: z - 20 })

  it('pasa por todos los puntos y vuelve al primero', () => {
    const path = [at(10, 10), at(50, 10), at(50, 50), at(10, 50)]
    for (const [k, point] of path.entries()) expect(new Flight(path, flat, 2, k).pose()).toMatchObject({ position: { x: point.x, y: 8, z: point.z }, target: { x: point.lookX, y: 1, z: point.lookZ } })
    const flight = new Flight(path, flat, 2, 3.999)
    flight.update(1)
    expect(flight.at).toBeLessThan(1)
  })

  it('vuela por los tres pueblos sin saltos y sin acercarse demasiado al suelo', () => {
    const map = generateMap(SCENE_MAP)
    expect(map.bases).toHaveLength(SCENE_SIDES.length)
    expect(new Set(SCENE_SIDES.map(({ civ }) => civ))).toEqual(new Set(CIV_IDS))
    const land = createLandscape(map)
    const flight = sceneFlight(map, { size: map.size, maxHeight: land.maxHeight, heightAt: land.heightAt })
    let [last, longest, lowest, seconds] = [flight.pose().position, 0, Infinity, 0]
    const near = map.bases.map(() => Infinity)
    for (let before = -1; flight.at > before; seconds += 1 / 30) {
      before = flight.at
      flight.update(1 / 30)
      const { position } = flight.pose()
      longest = Math.max(longest, Math.hypot(position.x - last.x, position.y - last.y, position.z - last.z))
      lowest = Math.min(lowest, position.y - land.heightAt(position.x, position.z))
      for (const [k, base] of map.bases.entries()) near[k] = Math.min(near[k]!, Math.hypot(position.x - base.x, position.z - base.y))
      last = position
    }
    expect(longest).toBeLessThan(0.15)
    expect(lowest).toBeGreaterThan(4)
    expect(Math.max(...near)).toBeLessThan(30)
    // Ni tan deprisa que maree ni tan despacio que parezca una foto.
    expect(seconds).toBeGreaterThan(60)
    expect(seconds).toBeLessThan(600)
  })
})

describe('Escape durante la partida', () => {
  const map = generateMap(normalizeSettings({ semilla: 'escape', tipo: 'llanura', tamano: 'pequeno', jugadores: 2 }))
  const free = { primary: null, secondary: null }

  function setUp() {
    const page = new EventTarget()
    vi.stubGlobal('window', page)
    for (const name of ['HTMLElement', 'HTMLInputElement', 'HTMLTextAreaElement', 'HTMLButtonElement']) vi.stubGlobal(name, class {})
    const commander = new Commander(Object.assign(new EventTarget(), { style: {}, toggleAttribute() {} }) as unknown as HTMLElement, {} as View)
    const match = new Match(map, (grid) => new InstantPaths(grid), { sides: resolveSides([{ civ: 'romanos', ...free }, { civ: 'vikingos', ...free }], 2, 'escape'), difficulty: 'normal' })
    commander.match = match
    commander.enabled = true
    const opened = vi.fn()
    commander.onMenu = opened
    const press = (repeat = false) => page.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { code: 'Escape', repeat }))
    return { commander, match, opened, press }
  }

  it('primero deja lo que se está colocando, luego lo elegido, y al final abre el menú', () => {
    const { commander, match, opened, press } = setUp()
    match.selection.set(match.idle)
    commander.place('casa')
    expect(commander.placing).toBe('casa')
    press()
    expect([commander.placing, match.selected.length]).toEqual([null, match.idle.length])
    press()
    expect(match.selected).toEqual([])
    expect(opened).not.toHaveBeenCalled()
    press()
    expect(opened).toHaveBeenCalledTimes(1)
  })

  it('no lo abre con la tecla mantenida, ni cuando no se está jugando', () => {
    const { commander, opened, press } = setUp()
    press(true)
    commander.setEnabled(false)
    press()
    expect(opened).not.toHaveBeenCalled()
  })
})

describe('los ajustes del último mapa', () => {
  it('se recuerdan, y si lo guardado no vale se usan los de fábrica', () => {
    const kept = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) })
    expect(loadMap()).toEqual(normalizeSettings({}))
    const chosen = normalizeSettings({ semilla: 'mio', tipo: 'desierto', tamano: 'grande', jugadores: 4, agua: 10, bosques: 20, riqueza: 90 })
    saveMap(chosen)
    expect(loadMap()).toEqual(chosen)
    for (const rubbish of ['esto no vale', '7', '[]', 'null', '{"tipo":"luna","jugadores":99,"agua":"mucha"}']) {
      kept.set([...kept.keys()][0]!, rubbish)
      expect(loadMap(), rubbish).toEqual(normalizeSettings(loadMap()))
      expect(loadMap().tipo, rubbish).toBe('llanura')
    }
  })
})

describe('textos de los menús', () => {
  it('dicen cuándo se guardó una partida', () => {
    const now = new Date(2026, 2, 10, 18, 30).getTime()
    const when = (...parts: [number, number, number, number, number]) => whenText(new Date(...parts).getTime(), now)
    expect(whenText(now - 20_000, now)).toBe('Hace un momento')
    expect(when(2026, 2, 10, 13, 5)).toBe('Hoy a las 13:05')
    expect(when(2026, 2, 10, 1, 5)).toBe('Hoy a la 1:05')
    expect(when(2026, 2, 10, 0, 5)).toBe('Hoy a las 0:05')
    expect(when(2026, 2, 9, 23, 59)).toBe('Ayer a las 23:59')
    expect(when(2026, 1, 28, 9, 0)).toBe('28 de febrero a las 9:00')
    expect(when(2025, 11, 31, 9, 0)).toBe('31 de diciembre de 2025 a las 9:00')
    // El día que cambia la hora solo tiene 23.
    expect(whenText(new Date(2026, 2, 28, 0, 10).getTime(), new Date(2026, 2, 29, 0, 5).getTime())).toBe('Ayer a las 0:10')
  })

  it('de una misión guardada dicen cuál es', () => {
    const mission = { id: 'vado', version: 1 } as const
    expect(titleText({ settings: SCENE_MAP, mission })).toBe('El vado')
    expect(sidesText({ sides: [...SCENE_SIDES], difficulty: 'facil', mission })).toBe('Campaña, misión 2 de 6, dificultad fácil')
  })

  it('dicen el tiempo de partida y contra quién es', () => {
    expect([5, 247, 3600, 3847].map(clockText)).toEqual(['0:05', '4:07', '1:00:00', '1:04:07'])
    expect([0, 1, 60, 61, 125].map(timeText)).toEqual(['0 segundos', '1 segundo', '1 minuto', '1 minuto y 1 segundo', '2 minutos y 5 segundos'])
    expect(sidesText({ sides: [...SCENE_SIDES], difficulty: 'dificil' })).toBe('Romanos contra 2 rivales, dificultad difícil')
    expect(sidesText({ sides: SCENE_SIDES.slice(1), difficulty: 'facil' })).toBe('Vikingos contra un rival, dificultad fácil')
    expect(progressText({ seconds: 501, age: 1 })).toBe('8:21 de partida, Edad de la Fragua')
    expect([0, 1, 5].map(waitingText)).toEqual(['Puedes mirar el mapa y dar órdenes: se cumplirán al seguir.', 'Una orden en espera: se cumplirá al seguir.', '5 órdenes en espera: se cumplirán al seguir.'])
    expect(titleText({ settings: SCENE_MAP })).toContain(SCENE_MAP.semilla)
    expect(percentText('Construyen un 25 % más deprisa')).toBe('Construyen un 25\u00a0% más deprisa')
  })
})

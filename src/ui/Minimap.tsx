import { useEffect, useRef, type PointerEvent } from 'react'
import type { Engine } from '../app/engine.ts'
import type { Match } from '../app/match.ts'
import type { Stop } from '../render/units/route.ts'
import { isWalkable } from '../sim/economy/rules.ts'
import type { GameMap } from '../sim/map/types.ts'
import { paintMap } from './map-image.ts'

/** Milisegundos entre dos repintados: con 30 por segundo se ve fluido y no cuesta nada. */
const EVERY = 33

/** Imagen del terreno, a tantos píxeles por casilla. */
function groundOf(map: GameMap, scale: number, bare: boolean): HTMLCanvasElement {
  const { width, data } = paintMap(map, scale, [], bare)
  const ground = document.createElement('canvas')
  ground.width = ground.height = width
  ground.getContext('2d')!.putImageData(new ImageData(data, width, width), 0, 0)
  return ground
}

/** Lo que tapa la niebla, a un píxel por casilla: al estirarlo se suaviza solo. */
class VeilImage {
  private readonly canvas = document.createElement('canvas')
  private readonly image: ImageData
  private version = -1

  constructor(size: number) {
    this.canvas.width = this.canvas.height = size
    this.image = new ImageData(size, size)
  }

  draw(pen: CanvasRenderingContext2D, veil: Match['veil'], side: number): void {
    if (!veil) return
    if (veil.version !== this.version) {
      const { data } = this.image
      for (let k = 0; k < veil.now.length; k++) data.set([22, 19, 19, veil.now[k] ? 0 : veil.ever[k] ? 125 : 255], k * 4)
      this.canvas.getContext('2d')!.putImageData(this.image, 0, 0)
      this.version = veil.version
    }
    pen.drawImage(this.canvas, 0, 0, side, side)
  }
}

/** Segundos que se señala un ataque en el minimapa. */
const ALARM_TIME = 4

/** Mapa pequeño con las tropas, los edificios y el trozo que se ve. Clic izquierdo: ir allí. Clic derecho: mandar allí; con mayúsculas, después de lo que ya tengan mandado. */
export function Minimap({ engine, match }: { engine: Engine; match: Match }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const { map } = match.simulation

  useEffect(() => {
    const target = canvas.current!
    const pen = target.getContext('2d')!
    const scale = Math.max(2, Math.ceil(400 / map.size))
    const ground = groundOf(map, scale, false)
    const brush = ground.getContext('2d')!
    // Debajo de cada árbol y cada mina: es lo que se ve cuando se acaban.
    const bare = groundOf(map, scale, true)
    const veil = new VeilImage(map.size)
    let erased = 0

    let request = 0
    let last = 0
    const paint = (now: number) => {
      request = requestAnimationFrame(paint)
      if (now - last < EVERY) return
      last = now
      const side = Math.round(target.clientWidth * devicePixelRatio)
      if (side === 0) return
      if (target.width !== side) target.width = target.height = side
      const tile = side / map.size
      for (; erased < match.gone.length; erased++) {
        const node = match.gone[erased]!
        const at = [map.nodes.x[node]! * scale, map.nodes.y[node]! * scale, scale, scale] as const
        brush.drawImage(bare, ...at, ...at)
      }
      pen.imageSmoothingQuality = 'high'
      pen.drawImage(ground, 0, 0, side, side)
      veil.draw(pen, match.veil, side)
      drawBuildings(pen, match, tile)
      drawRoute(pen, match, tile)
      drawUnits(pen, match, tile)
      drawBeacons(pen, match, tile, now / 1000)
      drawView(pen, engine.outline, tile)
      drawAlarms(pen, match, tile)
    }
    request = requestAnimationFrame(paint)
    return () => cancelAnimationFrame(request)
  }, [engine, match, map])

  const spotOf = (event: PointerEvent<HTMLCanvasElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    const along = (at: number, from: number, long: number) => Math.max(0, Math.min(0.9999, (at - from) / long)) * map.size
    return { x: along(event.clientX, box.left, box.width), y: along(event.clientY, box.top, box.height) }
  }
  return (
    <canvas
      ref={canvas}
      className="minimapa"
      role="img"
      aria-label="Minimapa"
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        const { x, y } = spotOf(e)
        if (e.button === 2) return match.command(null, x, y, e.shiftKey)
        if (e.button !== 0) return
        if (engine.commander.aiming) return engine.commander.strikeAt(null, x, y, e.shiftKey)
        e.currentTarget.setPointerCapture(e.pointerId)
        engine.lookAt(x, y)
      }}
      onPointerMove={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
        const { x, y } = spotOf(e)
        engine.lookAt(x, y)
      }}
    />
  )
}

function drawBuildings(pen: CanvasRenderingContext2D, match: Match, tile: number): void {
  const edge = Math.max(1, devicePixelRatio)
  for (const { type, player, x, y, side, done } of match.buildings.all) {
    const at = [x * tile, y * tile, side * tile] as const
    pen.fillStyle = 'rgb(20 16 12 / 0.8)'
    if (!isWalkable(type)) pen.fillRect(at[0] - edge, at[1] - edge, at[2] + edge * 2, at[2] + edge * 2)
    // Las obras y los cultivos, más apagados: lo que importa son los edificios.
    pen.globalAlpha = done && !isWalkable(type) ? 1 : 0.55
    pen.fillStyle = match.sides[player]!.primary
    pen.fillRect(at[0], at[1], at[2], at[2])
    // Los edificios llevan en medio el color secundario.
    if (!isWalkable(type)) {
      const inset = at[2] * 0.34
      pen.fillStyle = match.sides[player]!.secondary
      pen.fillRect(at[0] + inset, at[1] + inset, at[2] - inset * 2, at[2] - inset * 2)
    }
    pen.globalAlpha = 1
  }
}

function drawUnits(pen: CanvasRenderingContext2D, match: Match, tile: number): void {
  const { Position, Unit } = match.units.data
  const size = Math.max(2 * devicePixelRatio, tile * 0.9)
  // Primero un borde oscuro para todas y luego el color: se ven sobre cualquier terreno.
  const dots = (list: readonly number[], color: string, side: number) => {
    pen.fillStyle = color
    for (const id of list) pen.fillRect(Position.x[id]! * tile - side / 2, Position.y[id]! * tile - side / 2, side, side)
  }
  const all = match.units.all.filter(match.shows)
  dots(all, 'rgb(20 16 12 / 0.75)', size + 1.5 * devicePixelRatio)
  match.sides.forEach(({ primary }, player) => dots(all.filter((id) => Unit.player[id] === player), primary, size))
  dots(match.selected, '#fff3d6', size)
}

/** El camino de las elegidas que tienen órdenes en fila o exploran: una raya fina, roja donde se va a pelear, y un punto en cada parada. */
function drawRoute(pen: CanvasRenderingContext2D, match: Match, tile: number): void {
  const { starts, legs, stops, ways } = match.route
  if (stops.length + ways.length === 0) return
  const { Position } = match.units.data
  const spotOf = (unit: number) => ({ x: Position.x[unit]!, y: Position.y[unit]! })
  // Una señal sobre un rival va con él.
  const placeOf = ({ unit, x, z }: Stop) => (unit < 0 ? { x, y: z } : spotOf(unit))
  const colorOf = ({ foe }: { foe: boolean }) => (foe ? '#ff6a4a' : '#fff3d6')
  const lines = legs.map(({ from, to }) => ({ points: [placeOf(from), placeOf(to)], foe: to.foe }))
  for (const { ids, to } of starts) {
    const from = match.centerOf(ids)
    if (from) lines.push({ points: [from, placeOf(to)], foe: to.foe })
  }
  for (const { unit, points } of ways) lines.push({ points: [spotOf(unit), ...points.map(({ x, z }) => ({ x, y: z }))], foe: false })
  // Primero el borde oscuro de todo y luego el color, como en las tropas.
  for (const edge of [true, false]) {
    pen.lineWidth = (edge ? 3 : 1.25) * devicePixelRatio
    pen.lineJoin = 'round'
    for (const line of lines) {
      pen.beginPath()
      for (const { x, y } of line.points) pen.lineTo(x * tile, y * tile)
      pen.strokeStyle = edge ? 'rgb(20 16 12 / 0.5)' : colorOf(line)
      pen.stroke()
    }
    for (const stop of stops) {
      const { x, y } = placeOf(stop)
      pen.beginPath()
      pen.arc(x * tile, y * tile, (edge ? 3.2 : 2.2) * devicePixelRatio, 0, Math.PI * 2)
      pen.fillStyle = edge ? 'rgb(20 16 12 / 0.85)' : colorOf(stop)
      pen.fill()
    }
  }
}

/** Un rombo en cada objetivo de la misión, con un aro que se abre para que se encuentre de un vistazo. */
function drawBeacons(pen: CanvasRenderingContext2D, match: Match, tile: number, seconds: number): void {
  for (const { x, z, main } of match.beacons) {
    const [left, top, size, turn] = [x * tile, z * tile, (main ? 5 : 4) * devicePixelRatio, (seconds * 0.6) % 1]
    const color = main ? '255 190 84' : '236 229 216'
    pen.beginPath()
    pen.arc(left, top, size * (1 + turn * 1.6), 0, Math.PI * 2)
    pen.strokeStyle = `rgb(${color} / ${1 - turn})`
    pen.lineWidth = 1.5 * devicePixelRatio
    pen.stroke()
    pen.beginPath()
    for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) pen.lineTo(left + dx * size, top + dy * size)
    pen.closePath()
    pen.fillStyle = `rgb(${color})`
    pen.strokeStyle = 'rgb(20 16 12 / 0.85)'
    pen.fill()
    pen.stroke()
  }
}

/** Aros que se cierran sobre cada sitio donde acaban de atacar. */
function drawAlarms(pen: CanvasRenderingContext2D, match: Match, tile: number): void {
  for (const { x, y, age } of match.alarms) {
    if (age > ALARM_TIME) continue
    const turn = age % 1
    pen.beginPath()
    pen.arc(x * tile, y * tile, (3 + 17 * (1 - turn)) * devicePixelRatio, 0, Math.PI * 2)
    pen.strokeStyle = `rgb(255 74 48 / ${0.35 + 0.65 * turn})`
    pen.lineWidth = 2.5 * devicePixelRatio
    pen.stroke()
  }
}

function drawView(pen: CanvasRenderingContext2D, corners: { x: number; y: number }[], tile: number): void {
  if (corners.length < 4) return
  pen.beginPath()
  for (const { x, y } of corners) pen.lineTo(x * tile, y * tile)
  pen.closePath()
  pen.lineJoin = 'round'
  pen.strokeStyle = 'rgb(20 16 12 / 0.55)'
  pen.lineWidth = 3.5 * devicePixelRatio
  pen.stroke()
  pen.strokeStyle = '#fff7e6'
  pen.lineWidth = 1.5 * devicePixelRatio
  pen.stroke()
}

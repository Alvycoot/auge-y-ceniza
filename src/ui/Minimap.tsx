import { useEffect, useRef, type PointerEvent } from 'react'
import type { Engine } from '../app/engine.ts'
import type { Match } from '../app/match.ts'
import { paintMap } from './map-image.ts'
import { PLAYER_COLORS } from './players.ts'

/** Milisegundos entre dos repintados: con 30 por segundo se ve fluido y no cuesta nada. */
const EVERY = 33

/** Mapa pequeño con las tropas y el trozo que se ve. Clic izquierdo: ir allí. Clic derecho: mandar allí. */
export function Minimap({ engine, match }: { engine: Engine; match: Match }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const { map } = match.simulation

  useEffect(() => {
    const target = canvas.current!
    const pen = target.getContext('2d')!
    const ground = document.createElement('canvas')
    const scale = Math.max(2, Math.ceil(400 / map.size))
    const { width, data } = paintMap(map, scale, PLAYER_COLORS.map((p) => p.rgb))
    ground.width = ground.height = width
    ground.getContext('2d')!.putImageData(new ImageData(data, width, width), 0, 0)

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
      pen.imageSmoothingQuality = 'high'
      pen.drawImage(ground, 0, 0, side, side)
      drawUnits(pen, match, tile)
      drawView(pen, engine.outline, tile)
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
        if (e.button === 2) return match.move(x, y)
        if (e.button !== 0) return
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

function drawUnits(pen: CanvasRenderingContext2D, match: Match, tile: number): void {
  const { Position, Unit } = match.units.data
  const size = Math.max(2 * devicePixelRatio, tile * 0.9)
  // Primero un borde oscuro para todas y luego el color: se ven sobre cualquier terreno.
  const dots = (list: readonly number[], color: string, side: number) => {
    pen.fillStyle = color
    for (const id of list) pen.fillRect(Position.x[id]! * tile - side / 2, Position.y[id]! * tile - side / 2, side, side)
  }
  const { all } = match.units
  dots(all, 'rgb(20 16 12 / 0.75)', size + 1.5 * devicePixelRatio)
  PLAYER_COLORS.forEach(({ hex }, player) => dots(all.filter((id) => Unit.player[id] === player), hex, size))
  dots(match.selected, '#fff3d6', size)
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

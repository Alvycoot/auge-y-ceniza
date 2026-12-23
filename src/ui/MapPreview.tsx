import { useEffect, useRef } from 'react'
import type { GameMap } from '../sim/map/types.ts'
import { paintMap } from './map-image.ts'
import { PLAYER_COLORS } from './players.ts'

/** Imagen del mapa visto desde arriba. Se ajusta sola al tamaño del hueco. */
export function MapPreview({ map }: { map: GameMap }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const target = canvas.current
    if (!target) return
    const scale = Math.max(2, Math.round(560 / map.size))
    const { width, data } = paintMap(map, scale, PLAYER_COLORS.map((p) => p.rgb))
    target.width = target.height = width
    target.getContext('2d')!.putImageData(new ImageData(data, width, width), 0, 0)
  }, [map])
  return (
    <div className="marco-mapa">
      <canvas ref={canvas} role="img" aria-label={`Mapa con ${map.bases.length} bases, visto desde arriba`} />
    </div>
  )
}

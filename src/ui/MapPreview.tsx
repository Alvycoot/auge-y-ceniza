import { useEffect, useRef } from 'react'
import type { Side } from '../app/sides.ts'
import type { GameMap } from '../sim/map/types.ts'
import { paintMap } from './map-image.ts'

const parse = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]

/** Imagen del mapa visto desde arriba, con la base de cada bando de los que se le den. Se ajusta sola al tamaño del hueco. */
export function MapPreview({ map, sides, label = `Mapa con ${map.bases.length} bases, visto desde arriba` }: { map: GameMap; sides: readonly Side[]; label?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const target = canvas.current
    if (!target) return
    const scale = Math.max(2, Math.round(560 / map.size))
    const { width, data } = paintMap(map, scale, sides.map(({ primary }) => parse(primary)))
    target.width = target.height = width
    target.getContext('2d')!.putImageData(new ImageData(data, width, width), 0, 0)
  }, [map, sides])
  return (
    <div className="marco-mapa">
      <canvas ref={canvas} role="img" aria-label={label} />
    </div>
  )
}

import type { GameMap } from './types.ts'

/**
 * Resume un mapa entero en 8 caracteres (FNV-1a de 32 bits).
 * Dos mapas con el mismo código son idénticos casilla a casilla.
 */
export function fingerprint(map: GameMap): string {
  let hash = 0x811c9dc5
  const feed = (data: ArrayBufferView) => {
    const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
    for (const byte of bytes) hash = Math.imul(hash ^ byte, 0x01000193)
  }
  feed(map.heights)
  feed(map.ground)
  feed(map.moisture)
  feed(map.blocked)
  feed(Uint16Array.from(map.bases.flatMap((b) => [b.x, b.y])))
  for (const list of [map.nodes, map.ruins]) {
    for (const value of Object.values(list)) if (ArrayBuffer.isView(value)) feed(value)
  }
  const hex = (hash >>> 0).toString(16).toUpperCase().padStart(8, '0')
  return `${hex.slice(0, 4)}-${hex.slice(4)}`
}

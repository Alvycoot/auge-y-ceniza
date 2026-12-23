/** Dibuja una lámina de mapas para revisarlos de un vistazo. Uso: node tools/draw-maps.ts <salida.png> [tamano] */
import sharp, { type OverlayOptions } from 'sharp'
import { generateMap } from '../src/sim/map/generate.ts'
import { MAP_TYPES, type MapSizeId } from '../src/sim/map/types.ts'
import { paintMap } from '../src/ui/map-image.ts'
const out = process.argv[2]!
const tamano = (process.argv[3] ?? 'mediano') as MapSizeId
const cell = 384
const tiles: OverlayOptions[] = []
for (const [row, tipo] of MAP_TYPES.entries()) {
  for (const [col, [semilla, jugadores, agua, bosques]] of ([['ceniza', 2, 35, 50], ['auge', 3, 60, 40], ['limes', 4, 35, 60], ['fiordo', 2, 100, 80], ['duna', 2, 0, 20]] as const).entries()) {
    const map = generateMap({ semilla, tipo, tamano, jugadores, agua, bosques, riqueza: 50 })
    const { width, data } = paintMap(map, 3, [[60, 110, 220], [214, 62, 52], [240, 190, 40], [70, 170, 90]])
    const input = await sharp(Buffer.from(data.buffer), { raw: { width, height: width, channels: 4 } }).resize(cell - 8, cell - 8).png().toBuffer()
    tiles.push({ input, left: col * cell + 4, top: row * cell + 4 })
  }
}
await sharp({ create: { width: cell * 5, height: cell * MAP_TYPES.length, channels: 3, background: '#20242a' } }).composite(tiles).png().toFile(out)

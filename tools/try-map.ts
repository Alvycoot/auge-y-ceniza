/**
 * Prueba muchas semillas y resume cuántos mapas se descartan y por qué.
 * Uso: node tools/try-map.ts <tipo> [semillas por combinación]
 */
import { generateMap } from '../src/sim/map/generate.ts'
import { MAP_SIZES, type MapType } from '../src/sim/map/types.ts'
const tipo = process.argv[2] as MapType
const seeds = Number(process.argv[3] ?? 8)
for (const tamano of MAP_SIZES) for (const jugadores of [2, 3, 4]) {
  const why: Record<string, number> = {}; let attempts = 0; let fails = 0; let worst = 0; let total = 0; let w = 0; let f = 0
  for (let s = 0; s < seeds; s++) {
    const t0 = performance.now()
    try {
      const { report } = generateMap({ semilla: `prueba${s}`, tipo, tamano, jugadores, agua: 35, bosques: 50, riqueza: 50 })
      attempts += report.attempts; w += report.waterPercent; f += report.forestPercent
      for (const d of report.discarded) why[d] = (why[d] ?? 0) + 1
    } catch { fails++ }
    const ms = performance.now() - t0; total += ms; worst = Math.max(worst, ms)
  }
  console.log(`${tipo.padEnd(9)}${tamano.padEnd(8)}${jugadores}j fallos ${fails} intentos/mapa ${(attempts / Math.max(1, seeds - fails)).toFixed(1).padStart(5)} ms ${(total / seeds).toFixed(0).padStart(4)}/${worst.toFixed(0).padStart(4)} agua ${(w / seeds).toFixed(0)}% bosque ${(f / seeds).toFixed(0)}% descartes ${JSON.stringify(why)}`)
}

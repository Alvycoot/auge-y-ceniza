/**
 * Fabrica los ruidos del juego: golpes, avisos y lo que se oye de fondo. No usa ninguna
 * grabación: todo sale de las recetas de `tools/sounds`.
 *
 *   npm run sonidos
 *
 * Escribe `public/assets/sonidos.mp3`, con todos seguidos, y `src/data/cortes.json`, que dice
 * dónde está cada uno.
 */
import { writeFile } from 'node:fs/promises'
import { createMp3Encoder } from 'wasm-media-encoders'
import { chance, filter, RATE, samples, type Signal } from './music/sound.ts'
import { level, punch } from './sounds/kit.ts'
import { POLISH, RECIPES } from './sounds/recipes.ts'

/** Kilobits por segundo. Con un solo canal, suena como la música. */
const BITRATE = 64
/** Silencio entre uno y otro, en segundos, para que al cortar no se cuele el vecino. */
const GAP = 0.08
/** Lo que se retrasa todo al guardarlo en MP3, en milisegundos: 1105 muestras. */
const LAG = 25

const takes: { name: string; signal: Signal }[] = []
for (const [name, { takes: count, make }] of Object.entries(RECIPES)) {
  for (let k = 0; k < count; k++) takes.push({ name, signal: level(filter(make(chance(`${name}-${k}`), k), ...POLISH)) })
}

const gap = samples(GAP)
const all = new Float32Array(takes.reduce((sum, { signal }) => sum + signal.length + gap, gap))
/** Dónde empieza y cuánto dura cada uno, en milisegundos. */
const cuts: Record<string, [start: number, length: number][]> = {}
let at = gap
for (const { name, signal } of takes) {
  all.set(signal, at)
  ;(cuts[name] ??= []).push([Math.floor((at / RATE) * 1000) + LAG - 1, Math.ceil((signal.length / RATE) * 1000) + 6])
  at += signal.length + gap
}

const encoder = await createMp3Encoder()
encoder.configure({ sampleRate: RATE, channels: 1, bitrate: BITRATE })
const bytes = Buffer.concat([Buffer.from(encoder.encode([all]).slice()), Buffer.from(encoder.finalize().slice())])
await writeFile('public/assets/sonidos.mp3', bytes)
await writeFile('src/data/cortes.json', `{\n${Object.entries(cuts).map(([name, list]) => `  "${name}": ${JSON.stringify(list).replaceAll(',', ', ')}`).join(',\n')}\n}\n`)

for (const { name, signal } of takes) console.log(name.padEnd(16), `${((signal.length / RATE) * 1000).toFixed(0)} ms`.padStart(8), `${punch(signal).toFixed(1)} dB`)
console.log(`${takes.length} sonidos,`, (all.length / RATE).toFixed(1), 'segundos,', (bytes.length / 1024).toFixed(0), 'KB')

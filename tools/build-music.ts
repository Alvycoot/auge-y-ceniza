/**
 * Compone y guarda la música de cada civilización. No usa ninguna grabación: todo sale de
 * las partituras y los instrumentos de `tools/music`.
 *
 *   npm run musica [-- romanos vikingos egipcios]
 *
 * Escribe `public/assets/musica-<civilización>.mp3`. Las piezas se hacen a la vez, cada una en su hilo.
 */
import { writeFile } from 'node:fs/promises'
import { Worker, isMainThread, workerData } from 'node:worker_threads'
import { createMp3Encoder } from 'wasm-media-encoders'
import { CIV_IDS, type CivId } from '../src/sim/civs.ts'
import { Band, type Piece } from './music/band.ts'
import { egipcios } from './music/egyptians.ts'
import { romanos } from './music/romans.ts'
import { RATE, type Stereo } from './music/sound.ts'
import { vikingos } from './music/vikings.ts'

const PIECES: Record<CivId, Piece> = { romanos, vikingos, egipcios }
/** Kilobits por segundo. Fijos, para que el navegador sepa cuánto dura la pieza sin bajarla entera. */
const BITRATE = 128
/** Muestras que se codifican de una vez. */
const CHUNK = 1 << 16

async function encode([left, right]: Stereo): Promise<Buffer> {
  const encoder = await createMp3Encoder()
  encoder.configure({ sampleRate: RATE, channels: 2, bitrate: BITRATE })
  const parts: Buffer[] = []
  // Lo que devuelve se reutiliza en la siguiente vuelta: hay que copiarlo.
  for (let from = 0; from < left.length; from += CHUNK) parts.push(Buffer.from(encoder.encode([left.subarray(from, from + CHUNK), right.subarray(from, from + CHUNK)]).slice()))
  parts.push(Buffer.from(encoder.finalize().slice()))
  return Buffer.concat(parts)
}

async function make(civ: CivId): Promise<void> {
  const band = new Band(PIECES[civ], `musica-${civ}`)
  PIECES[civ].compose(band)
  const sound = band.finish()
  const bytes = await encode(sound)
  await writeFile(`public/assets/musica-${civ}.mp3`, bytes)
  console.log(`musica-${civ}.mp3`, `${(sound[0].length / RATE).toFixed(0)} segundos,`, (bytes.length / 1024).toFixed(0), 'KB')
}

if (isMainThread) {
  const asked = process.argv.slice(2)
  const wrong = asked.filter((name) => !CIV_IDS.some((civ) => civ === name))
  if (wrong.length > 0) throw new Error(`No hay música para: ${wrong.join(', ')}`)
  for (const civ of CIV_IDS) if (asked.length === 0 || asked.includes(civ)) new Worker(new URL(import.meta.url), { workerData: civ })
} else {
  await make(workerData as CivId)
}

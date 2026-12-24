/**
 * Formato de `unidades.bin`, que escribe `tools/build-units.ts` y lee el juego.
 *
 * Primero va el largo de la cabecera, luego la cabecera en JSON y después las listas de
 * números, una detrás de otra. Cada animación se guarda como posturas del esqueleto; los
 * movimientos de cada vértice se calculan al cargar y así el archivo ocupa muy poco.
 */
export interface Clip {
  /** Primera postura y cuántas tiene. */
  from: number
  frames: number
  seconds: number
  /** Casillas que se avanzan en un ciclo; 0 si no se mueve del sitio. */
  stride: number
}

export interface Rig {
  bones: number
  clips: Record<string, Clip>
  /** Postura × hueso × 12: las tres primeras filas de cada matriz. */
  poses: Float32Array
}

export interface UnitModel {
  rig: string
  /** Vértices en la postura de reposo. */
  position: Float32Array
  /** Color a la mitad (rgb) y quién lo pone (a, dividido entre 8). */
  paint: Uint16Array
  /** Cuatro huesos por vértice y lo que pesa cada uno. */
  bones: Uint8Array
  weights: Uint8Array
  /** Triángulos de todos los niveles de detalle, seguidos. */
  index: Uint16Array
  levels: { start: number; count: number }[]
}

export interface UnitFile {
  rigs: Record<string, Rig>
  models: Record<string, UnitModel>
}

const TYPES = { Float32Array, Uint16Array, Uint8Array }
type List = Float32Array | Uint16Array | Uint8Array
type Stored = { $: keyof typeof TYPES; at: number; length: number }

export function encodeUnits(file: UnitFile): Uint8Array {
  const parts: { at: number; list: List }[] = []
  let size = 0
  const header = JSON.stringify(file, (_, value) => {
    if (!ArrayBuffer.isView(value)) return value
    const list = value as List
    const stored: Stored = { $: list.constructor.name as Stored['$'], at: size, length: list.length }
    parts.push({ at: size, list })
    size += Math.ceil(list.byteLength / 4) * 4
    return stored
  })
  const text = new TextEncoder().encode(header.padEnd(Math.ceil(header.length / 4) * 4))
  const out = new Uint8Array(4 + text.length + size)
  new DataView(out.buffer).setUint32(0, text.length, true)
  out.set(text, 4)
  for (const { at, list } of parts) out.set(new Uint8Array(list.buffer, list.byteOffset, list.byteLength), 4 + text.length + at)
  return out
}

export function decodeUnits(buffer: ArrayBuffer): UnitFile {
  const start = 4 + new DataView(buffer).getUint32(0, true)
  const header = new TextDecoder().decode(new Uint8Array(buffer, 4, start - 4))
  return JSON.parse(header, (_, value) => {
    if (typeof value?.$ !== 'string') return value
    const { $, at, length } = value as Stored
    return new TYPES[$](buffer, start + at, length)
  }) as UnitFile
}

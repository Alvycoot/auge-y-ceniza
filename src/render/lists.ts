/**
 * Formato de los archivos `.bin`, que escriben las herramientas y lee el juego.
 *
 * Primero va el largo de la cabecera, luego la cabecera en JSON y después las listas de
 * números, una detrás de otra: así se leen sin copiarlas.
 */
const TYPES = { Float32Array, Uint16Array, Uint8Array }
type List = Float32Array | Uint16Array | Uint8Array
type Stored = { $: keyof typeof TYPES; at: number; length: number }

export function packLists(value: unknown): Uint8Array {
  const parts: { at: number; list: List }[] = []
  let size = 0
  const header = JSON.stringify(value, (_, item) => {
    if (!ArrayBuffer.isView(item)) return item
    const list = item as List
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

export function unpackLists(buffer: ArrayBuffer): unknown {
  const start = 4 + new DataView(buffer).getUint32(0, true)
  const header = new TextDecoder().decode(new Uint8Array(buffer, 4, start - 4))
  return JSON.parse(header, (_, item) => {
    if (typeof item?.$ !== 'string') return item
    const { $, at, length } = item as Stored
    return new TYPES[$](buffer, start + at, length)
  })
}

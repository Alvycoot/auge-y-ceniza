import { DataUtils } from 'three/webgpu'
import type { Clip, Rig, UnitModel } from './unit-file.ts'

/** Dónde está cada animación dentro de la textura. */
export interface BakedClip extends Clip {
  /** Fila del primer fotograma. */
  row: number
}

export interface Baked {
  /** Una columna por vértice y una fila por fotograma. */
  width: number
  height: number
  /** Cada vértice en medias precisiones: x, y, z y la pieza de quita y pon a la que pertenece. */
  data: Uint16Array<ArrayBuffer>
  clips: Record<string, BakedClip>
}

/**
 * Calcula dónde está cada vértice en cada fotograma. La tarjeta gráfica solo tiene que
 * leerlo, sin huesos: así se mueven cientos de unidades sin esfuerzo.
 *
 * Al final de las que dan vueltas se repite el primer fotograma, para que al mezclar dos
 * filas seguidas el último enlace con el primero. Las que se hacen una sola vez ya traen
 * una postura de más, la última.
 */
export function bakeUnit(model: UnitModel, rig: Rig): Baked {
  const { position, bones, weights, part } = model
  const width = position.length / 3
  const clips: Record<string, BakedClip> = {}
  let height = 0
  for (const name of model.clips) {
    const clip = rig.clips[name]!
    clips[name] = { ...clip, row: height }
    height += clip.frames + 1
  }

  const data = new Uint16Array(width * height * 4)
  const mixed = new Float32Array(12)
  for (const { row, from, frames, once } of Object.values(clips)) {
    for (let f = 0; f < frames + (once ? 1 : 0); f++) {
      const pose = (from + f) * rig.bones * 12
      for (let v = 0; v < width; v++) {
        mixed.fill(0)
        for (let k = v * 4; k < v * 4 + 4; k++) {
          const weight = weights[k]! / 255
          if (weight === 0) continue
          const at = pose + bones[k]! * 12
          for (let e = 0; e < 12; e++) mixed[e]! += rig.poses[at + e]! * weight
        }
        const x = position[v * 3]!
        const y = position[v * 3 + 1]!
        const z = position[v * 3 + 2]!
        const o = ((row + f) * width + v) * 4
        for (let axis = 0; axis < 3; axis++) data[o + axis] = DataUtils.toHalfFloat(mixed[axis * 4]! * x + mixed[axis * 4 + 1]! * y + mixed[axis * 4 + 2]! * z + mixed[axis * 4 + 3]!)
        data[o + 3] = DataUtils.toHalfFloat(part[v]!)
      }
    }
    if (once) continue
    const first = row * width * 4
    data.copyWithin((row + frames) * width * 4, first, first + width * 4)
  }
  return { width, height, data, clips }
}

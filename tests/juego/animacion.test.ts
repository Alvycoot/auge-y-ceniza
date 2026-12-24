import { readFileSync } from 'node:fs'
import { DataUtils } from 'three/webgpu'
import { describe, expect, it } from 'vitest'
import { bakeUnit, type BakedClip } from '../../src/render/units/bake.ts'
import { UnitAnimator, type Pose } from '../../src/render/units/unit-animator.ts'
import { decodeUnits } from '../../src/render/units/unit-file.ts'
import { UNIT_STATS, UNIT_TYPES } from '../../src/sim/units.ts'

const bytes = readFileSync(new URL('../../public/assets/unidades.bin', import.meta.url))
const file = decodeUnits(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer)

const clip = (frames: number, seconds: number, stride: number, row: number): BakedClip => ({ from: 0, frames, seconds, stride, row })
/** Quieta, andando a 1 casilla por segundo y corriendo a 4. */
const CLIPS = [clip(10, 1, 0, 0), clip(20, 1, 1, 11), clip(20, 0.5, 2, 32)]

/** Deja pasar un rato a una velocidad fija, a 60 fotogramas por segundo. */
function walk(animator: UnitAnimator, id: number, speed: number, seconds: number, clips = CLIPS): Pose {
  const pose: Pose = { row: 0, before: 0, mix: 0 }
  for (let k = 0; k < seconds * 60; k++) animator.update(id, clips, speed, 1 / 60, pose)
  return pose
}
const inside = (row: number, { row: first, frames }: BakedClip) => row >= first && row < first + frames

describe('archivo de unidades', () => {
  it('trae el modelo de todos los tipos, con tres niveles de detalle cada vez más sencillos', () => {
    for (const type of UNIT_TYPES) {
      const { levels, position, index } = file.models[type]!
      const sizes = levels.map(({ count }) => count / 3)
      expect(sizes, type).toHaveLength(3)
      expect(sizes[0]!).toBeGreaterThan(sizes[1]!)
      expect(sizes[1]!).toBeGreaterThan(sizes[2]!)
      expect(sizes[2]!, `${type} de lejos`).toBeLessThan(800)
      expect(Math.max(...index)).toBeLessThan(position.length / 3)
    }
  })

  it('en todas las posturas los pies quedan en el suelo y nadie se sale de su tamaño', () => {
    for (const type of UNIT_TYPES) {
      const model = file.models[type]!
      const { width, data, clips } = bakeUnit(model, file.rigs[model.rig]!)
      for (const [name, { row, frames }] of Object.entries(clips)) {
        for (let f = 0; f < frames; f++) {
          let low = Infinity
          let high = -Infinity
          for (let v = 0; v < width; v++) {
            const y = DataUtils.fromHalfFloat(data[((row + f) * width + v) * 4 + 1]!)
            low = Math.min(low, y)
            high = Math.max(high, y)
          }
          expect(low, `${type} ${name} ${f}`).toBeGreaterThan(-0.12)
          expect(low, `${type} ${name} ${f}`).toBeLessThan(0.3)
          expect(high, `${type} ${name} ${f}`).toBeLessThan(2.2)
        }
      }
    }
  })

  it('cada animación termina donde empieza', () => {
    const model = file.models.jinete!
    const { width, data, clips } = bakeUnit(model, file.rigs[model.rig]!)
    for (const { row, frames } of Object.values(clips)) {
      const line = (r: number) => data.subarray(r * width * 4, (r + 1) * width * 4)
      expect(line(row + frames)).toEqual(line(row))
    }
  })

  it('hay una forma de andar que encaja con la velocidad de cada tipo', () => {
    UNIT_TYPES.forEach((type, k) => {
      const { clips } = file.rigs[file.models[type]!.rig]!
      const natural = Object.values(clips).map(({ stride, seconds }) => stride / seconds)
      expect(Math.max(...natural), type).toBeGreaterThan(UNIT_STATS[k]!.velocidad * 0.65)
    })
  })
})

describe('elección de la animación', () => {
  it('pasa de quieta a andar y a correr según la velocidad, y se vuelve a parar', () => {
    const animator = new UnitAnimator()
    animator.reset(1)
    expect(inside(walk(animator, 1, 0, 1).row, CLIPS[0]!)).toBe(true)
    expect(inside(walk(animator, 1, 0.9, 1).row, CLIPS[1]!)).toBe(true)
    expect(inside(walk(animator, 1, 3.8, 1).row, CLIPS[2]!)).toBe(true)
    expect(inside(walk(animator, 1, 0, 1).row, CLIPS[0]!)).toBe(true)
  })

  it('mezcla las dos posturas al cambiar y luego deja solo la nueva', () => {
    const animator = new UnitAnimator()
    animator.reset(1)
    walk(animator, 1, 0, 0.5)
    const pose: Pose = { row: 0, before: 0, mix: 0 }
    let seen = 0
    for (let k = 0; k < 30; k++) {
      animator.update(1, CLIPS, 1, 1 / 60, pose)
      if (pose.mix > 0.2 && pose.mix < 0.8) seen++
    }
    expect(seen).toBeGreaterThan(2)
    expect(pose.mix).toBe(0)
  })

  it('los pasos avanzan lo mismo que la unidad: los pies no patinan', () => {
    const animator = new UnitAnimator()
    animator.reset(1)
    const start = walk(animator, 1, 1, 4).row
    // En un segundo exacto a una casilla por segundo se da un ciclo entero.
    expect(walk(animator, 1, 1, 1).row).toBeCloseTo(start, 1)
  })

  it('no hereda la animación de otra unidad que tuvo el mismo número', () => {
    const animator = new UnitAnimator()
    const horse = [...CLIPS, clip(20, 0.4, 4, 53)]
    animator.reset(7)
    walk(animator, 7, 10, 1, horse)
    walk(animator, 7, 0, 0.1, horse)
    animator.reset(7)
    const pose = walk(animator, 7, 0, 0.05)
    expect(inside(pose.row, CLIPS[0]!)).toBe(true)
    expect(inside(pose.before, CLIPS[0]!)).toBe(true)
  })
})

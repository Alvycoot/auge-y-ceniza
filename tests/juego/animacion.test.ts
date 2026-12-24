import { readFileSync } from 'node:fs'
import { DataUtils } from 'three/webgpu'
import { describe, expect, it } from 'vitest'
import { unpackLists } from '../../src/render/lists.ts'
import { bakeUnit, type BakedClip } from '../../src/render/units/bake.ts'
import { UnitAnimator, type Pose } from '../../src/render/units/unit-animator.ts'
import { PARTS, type UnitFile } from '../../src/render/units/unit-file.ts'
import { UNIT_STATS, UNIT_TYPES } from '../../src/sim/units.ts'

const bytes = readFileSync(new URL('../../public/assets/unidades.bin', import.meta.url))
const file = unpackLists(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer) as UnitFile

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

  it('el aldeano trae todas las herramientas y las cargas, en todos los niveles de detalle', () => {
    const { part, index, levels } = file.models.aldeano!
    for (const { start, count } of levels) {
      const seen = new Set<number>()
      for (let k = start; k < start + count; k += 3) {
        const [a, b, c] = [part[index[k]!], part[index[k + 1]!], part[index[k + 2]!]]
        // Un triángulo a medias entre dos piezas se estiraría hasta el suelo al esconder una.
        expect(a === b && b === c).toBe(true)
        seen.add(a!)
      }
      expect([...seen].sort((a, b) => a - b)).toEqual(PARTS.map((_, k) => k))
    }
    for (const type of UNIT_TYPES) if (type !== 'aldeano') expect(Math.max(...file.models[type]!.part), type).toBe(0)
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
      const model = file.models[type]!
      const natural = model.clips.map((name) => file.rigs[model.rig]!.clips[name]!).map(({ stride, seconds }) => stride / seconds)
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

  it('trabaja mientras no se mueve, y deja de trabajar al echar a andar', () => {
    const animator = new UnitAnimator()
    const clips = [...CLIPS, clip(20, 1, 0, 53)]
    const pose: Pose = { row: 0, before: 0, mix: 0 }
    const live = (speed: number, work: number) => {
      for (let k = 0; k < 60; k++) animator.update(3, clips, speed, 1 / 60, pose, work)
      return clips.findIndex((candidate) => inside(pose.row, candidate))
    }
    animator.reset(3)
    expect(live(0, 3)).toBe(3)
    expect(live(1, 0)).toBe(1)
    expect(live(1, 3), 'aún va de camino').toBe(1)
    expect(live(0, 3)).toBe(3)
    expect(live(0, 0)).toBe(0)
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

import { readFileSync } from 'node:fs'
import { DataUtils } from 'three/webgpu'
import { describe, expect, it } from 'vitest'
import { missionSides } from '../../src/app/campaign.ts'
import { unpackLists } from '../../src/render/lists.ts'
import { bakeUnit, type BakedClip } from '../../src/render/units/bake.ts'
import { UnitAnimator, type Pose } from '../../src/render/units/unit-animator.ts'
import { styled } from '../../src/render/liveries.ts'
import { FIRST_LOAD, PARTS, type UnitFile } from '../../src/render/units/unit-file.ts'
import { CIV_IDS, traitsOf } from '../../src/sim/civs.ts'
import { MISSION_IDS } from '../../src/sim/missions/mission.ts'
import { UNIT_STATS, UNIT_TYPES, type UnitType } from '../../src/sim/units.ts'

const bytes = readFileSync(new URL('../../public/assets/unidades.bin', import.meta.url))
const file = unpackLists(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer) as UnitFile

const MODELS = Object.entries(file.models)
/** De qué tipo de tropa es un modelo: `arquero_romanos` es de arquero. */
const typeOf = (name: string) => name.split('_')[0] as UnitType
const statsOf = (name: string) => UNIT_STATS[UNIT_TYPES.indexOf(typeOf(name))]!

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
  it('trae el modelo de todo lo que entrena cada civilización y de lo que sale en la campaña, y ninguno de más', () => {
    const trained = CIV_IDS.flatMap((civ) => Object.values(traitsOf(civ).trains).flat().map((k) => styled(file.models, UNIT_TYPES[k]!, civ)))
    const guests = MISSION_IDS.flatMap((id) => missionSides(id).flatMap(({ civ, gifts = [] }) => gifts.map((type) => styled(file.models, type, civ))))
    expect(guests).toContain('carreta')
    expect(Object.keys(file.models).toSorted()).toEqual([...new Set([...trained, ...guests])].toSorted())
  })

  it('cada modelo tiene tres niveles de detalle, cada vez más sencillos', () => {
    for (const [name, model] of MODELS) {
      const { levels, position, index } = model
      const sizes = levels.map(({ count }) => count / 3)
      expect(sizes, name).toHaveLength(3)
      expect(sizes[0]!).toBeGreaterThan(sizes[1]!)
      expect(sizes[1]!).toBeGreaterThan(sizes[2]!)
      expect(sizes[2]!, `${name} de lejos`).toBeLessThan(model.rig === 'carro' ? 1000 : 800)
      expect(Math.max(...index)).toBeLessThan(position.length / 3)
    }
  })

  it('cada tipo trae las piezas de quita y pon que le tocan, en todos los niveles de detalle', () => {
    const loads = PARTS.slice(1, FIRST_LOAD + 4)
    const parts: Partial<Record<UnitType, string[]>> = { aldeano: loads, arquero: ['flecha'], carro: ['flecha'], catapulta: ['bala'] }
    for (const [name, { part, index, levels }] of MODELS) {
      for (const { start, count } of levels) {
        const seen = new Set<number>()
        for (let k = start; k < start + count; k += 3) {
          const [a, b, c] = [part[index[k]!], part[index[k + 1]!], part[index[k + 2]!]]
          // Un triángulo a medias entre dos piezas se estiraría hasta el suelo al esconder una.
          expect(a === b && b === c, name).toBe(true)
          seen.add(a!)
        }
        expect([...seen].sort((a, b) => a - b).map((k) => PARTS[k]), name).toEqual(['', ...(parts[typeOf(name)] ?? [])])
      }
    }
  })

  it('en todas las posturas los pies quedan en el suelo y nadie se sale de su tamaño', () => {
    for (const [who, model] of MODELS) {
      const { width, data, clips } = bakeUnit(model, file.rigs[model.rig]!)
      // El estandarte del explorador asoma por encima de todos: para eso lo lleva.
      const ceiling = typeOf(who) === 'explorador' ? 2.7 : 2.2
      for (const [name, { row, frames, once }] of Object.entries(clips)) {
        if (once) continue
        for (let f = 0; f < frames; f++) {
          let low = Infinity
          let high = -Infinity
          for (let v = 0; v < width; v++) {
            const y = DataUtils.fromHalfFloat(data[((row + f) * width + v) * 4 + 1]!)
            low = Math.min(low, y)
            high = Math.max(high, y)
          }
          expect(low, `${who} ${name} ${f}`).toBeGreaterThan(-0.12)
          expect(low, `${who} ${name} ${f}`).toBeLessThan(0.3)
          expect(high, `${who} ${name} ${f}`).toBeLessThan(ceiling)
        }
      }
    }
  })

  it('al caer acaban en el suelo, más bajos que de pie y sin hundirse', () => {
    for (const [name, model] of MODELS) {
      const { width, data, clips } = bakeUnit(model, file.rigs[model.rig]!)
      const body = Array.from({ length: width }, (_, v) => v).filter((v) => model.part[v] === 0)
      const heights = (row: number) => body.map((v) => DataUtils.fromHalfFloat(data[(row * width + v) * 4 + 1]!))
      const falls = Object.values(clips).filter(({ once }) => once)
      expect(falls.length, name).toBeGreaterThan(0)
      for (const { row, frames } of falls) {
        const [standing, fallen] = [heights(row), heights(row + frames)]
        const middle = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length
        // La catapulta se vuelca: no acaba más baja.
        if (name !== 'catapulta') expect(middle(fallen), name).toBeLessThan(middle(standing) * 0.75)
        expect(fallen.filter((y) => y < -0.05).length / body.length, name).toBeLessThan(0.1)
      }
    }
  })

  it('las animaciones que dan vueltas terminan donde empiezan, y las caídas no', () => {
    const model = file.models.jinete_romanos!
    const { width, data, clips } = bakeUnit(model, file.rigs[model.rig]!)
    // Comparar listas largas número a número es lentísimo: basta con saber si son iguales.
    const line = (r: number) => Buffer.from(data.buffer, r * width * 8, width * 8)
    for (const [name, { row, frames, once }] of Object.entries(clips)) expect(line(row + frames).equals(line(row)), name).toBe(!once)
    expect(clips.caer?.once).toBe(true)
  })

  it('todos los que pelean saben hacerlo, y el golpe llega antes de que acabe el movimiento', () => {
    for (const [name, model] of MODELS) {
      const blows = model.clips.map((move) => file.rigs[model.rig]!.clips[move]!).filter(({ hit }) => hit !== undefined)
      expect(blows.length > 0, name).toBe(statsOf(name).arma.dano > 0)
      for (const { hit } of blows) {
        expect(hit, name).toBeGreaterThan(0)
        expect(hit, name).toBeLessThan(1)
      }
    }
  })

  it('hay una forma de andar que encaja con la velocidad de cada tipo', () => {
    for (const [name, model] of MODELS) {
      const natural = model.clips.map((move) => file.rigs[model.rig]!.clips[move]!).map(({ stride, seconds }) => stride / seconds)
      expect(Math.max(...natural), name).toBeGreaterThan(statsOf(name).velocidad * 0.62)
    }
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
      for (let k = 0; k < 60; k++) animator.update(3, clips, speed, 1 / 60, pose, work ? { clip: work, phase: -1, urgent: false } : null)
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

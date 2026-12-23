import { describe, expect, it } from 'vitest'
import camara from '../src/data/camara.json'
import { CameraRig, type Terrain } from '../src/render/camera-rig.ts'

const flat = (size = 128, maxHeight = 6): Terrain => ({ size, maxHeight, heightAt: () => 0 })
const settle = (rig: CameraRig, seconds = 3, fps = 60) => {
  for (let i = 0; i < seconds * fps; i++) rig.update(1 / fps)
}
const half = Math.tan(((camara.campoVision / 2) * Math.PI) / 180)

/** Altura en pantalla (de -1 abajo a 1 arriba) de un punto del suelo. */
function screenY(rig: CameraRig, z: number): number {
  const { position, target } = rig.pose()
  const pitch = Math.atan2(position.y - target.y, position.z - target.z)
  const dz = z - position.z
  const depth = -dz * Math.cos(pitch) + position.y * Math.sin(pitch)
  const up = -dz * Math.sin(pitch) - position.y * Math.cos(pitch)
  return up / (depth * half)
}

describe('cámara', () => {
  it('empieza en el centro y a la distancia de juego', () => {
    const rig = new CameraRig(flat())
    expect([rig.x, rig.z]).toEqual([64, 64])
    expect(rig.distance).toBeCloseTo(camara.distancia.inicio, 6)
  })

  it('no se sale del mapa por mucho que se empuje', () => {
    const rig = new CameraRig(flat())
    for (const [right, down] of [[1, 0], [0, 1], [-1, 0], [0, -1]] as const) {
      for (let i = 0; i < 600; i++) {
        rig.pan(right, down, 0.05)
        rig.update(0.05)
      }
      for (const v of [rig.x, rig.z]) {
        expect(v).toBeGreaterThanOrEqual(camara.margenMapa - 1e-6)
        expect(v).toBeLessThanOrEqual(128 - camara.margenMapa + 1e-6)
      }
    }
  })

  it('va igual de rápido en diagonal que en recto', () => {
    const straight = new CameraRig(flat())
    const diagonal = new CameraRig(flat())
    straight.pan(1, 0, 0.1)
    diagonal.pan(1, 1, 0.1)
    settle(straight)
    settle(diagonal)
    expect(Math.hypot(diagonal.x - 64, diagonal.z - 64)).toBeCloseTo(straight.x - 64, 4)
  })

  it('llega al mismo sitio a 30 que a 240 imágenes por segundo', () => {
    const [slow, fast] = [30, 240].map((fps) => {
      const rig = new CameraRig(flat())
      for (let i = 0; i < fps / 2; i++) {
        rig.pan(1, 0, 1 / fps)
        rig.update(1 / fps)
      }
      settle(rig, 2, fps)
      return rig
    })
    expect(fast!.x).toBeCloseTo(slow!.x, 3)
  })

  it('la rueda respeta los límites y deja quieto el punto bajo el cursor', () => {
    const rig = new CameraRig(flat())
    const anchor = { x: 70, z: 58 }
    const before = { x: (anchor.x - rig.x) / rig.distance, z: (anchor.z - rig.z) / rig.distance }
    rig.zoomBy(-4, anchor)
    settle(rig)
    expect(rig.distance).toBeLessThan(camara.distancia.inicio)
    expect((anchor.x - rig.x) / rig.distance).toBeCloseTo(before.x, 3)
    expect((anchor.z - rig.z) / rig.distance).toBeCloseTo(before.z, 3)
    for (const [steps, limit] of [[-100, camara.distancia.cerca], [100, camara.distancia.lejos]] as const) {
      rig.zoomBy(steps)
      settle(rig)
      expect(rig.distance).toBeCloseTo(limit, 3)
    }
  })

  it('de lejos mira más desde arriba que de cerca', () => {
    const rig = new CameraRig(flat())
    const pitchAt = (distance: number) => {
      rig.lookAt(64, 64, distance, true)
      return rig.pitch
    }
    expect(pitchAt(camara.distancia.lejos)).toBeGreaterThan(pitchAt(camara.distancia.cerca))
  })

  it('nunca se mete dentro de una montaña', () => {
    const peak: Terrain = { size: 128, maxHeight: 40, heightAt: (_x, z) => (z > 70 ? 40 : 0) }
    const rig = new CameraRig(peak)
    rig.lookAt(64, 66, camara.distancia.cerca, true)
    const { position } = rig.pose()
    expect(position.y).toBeGreaterThanOrEqual(peak.heightAt(position.x, position.z) + 2.9)
  })

  it('el recorte cercano y el lejano abarcan todo el suelo visible', () => {
    const rig = new CameraRig(flat())
    for (const distance of [camara.distancia.cerca, 25, 40, 70, camara.distancia.lejos]) {
      rig.lookAt(64, 64, distance, true)
      const { position, near, far } = rig.pose()
      const pitch = rig.pitch
      const depthAt = (edge: number) => position.y / (Math.sin(pitch) - edge * half * Math.cos(pitch))
      expect(near).toBeGreaterThan(0)
      expect(far).toBeGreaterThan(depthAt(1))
      // La cima más alta posible, al pie de la pantalla, tampoco se recorta.
      expect(near).toBeLessThan((position.y - 6) / (Math.sin(pitch) + half * Math.cos(pitch)))
    }
  })

  it('la vista general encuadra el mapa entero y centrado', () => {
    for (const size of [96, 128, 160]) {
      const rig = new CameraRig(flat(size))
      rig.overview(16 / 9, 0.23, 0.21, true)
      const top = screenY(rig, 0)
      const bottom = screenY(rig, size)
      expect(top).toBeLessThan(1)
      expect(bottom).toBeGreaterThan(-1)
      expect(top + bottom).toBeCloseTo(0, 1)
    }
  })
})

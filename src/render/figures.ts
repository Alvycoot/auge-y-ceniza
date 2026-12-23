import { CapsuleGeometry, Color, ConeGeometry, CylinderGeometry, InstancedMesh, Matrix4, MeshStandardNodeMaterial, Quaternion, SphereGeometry, Vector3 } from 'three/webgpu'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import bandos from '../data/bandos.json'

const UP = new Vector3(0, 1, 0)

export interface Figures {
  mesh: InstancedMesh
  /** Mueve todas las figuras, como harán las unidades. */
  animate(time: number): void
  dispose(): void
}

/**
 * Soldados de relleno para medir el rendimiento con tanta carga como en una batalla.
 * En la fase 2 dejan su sitio a las unidades de verdad.
 */
export function createFigures(count: number, center: { x: number; z: number }, heightAt: (x: number, z: number) => number): Figures {
  const limb = (x: number, y: number) => new CapsuleGeometry(0.055, 0.24, 3, 8).translate(x, y, 0)
  const geometry = mergeGeometries([
    new CapsuleGeometry(0.16, 0.26, 4, 12).translate(0, 0.62, 0),
    new SphereGeometry(0.115, 12, 9).translate(0, 1, 0),
    new ConeGeometry(0.13, 0.16, 12).translate(0, 1.12, 0),
    limb(-0.08, 0.2),
    limb(0.08, 0.2),
    limb(-0.21, 0.64),
    limb(0.21, 0.64),
    new CylinderGeometry(0.2, 0.2, 0.04, 16).rotateX(Math.PI / 2).translate(-0.2, 0.62, 0.14),
    new CylinderGeometry(0.014, 0.014, 1.3, 6).translate(0.24, 0.7, 0.05),
  ])!
  const material = new MeshStandardNodeMaterial({ roughness: 0.75 })
  const mesh = new InstancedMesh(geometry, material, count)
  mesh.castShadow = mesh.receiveShadow = true
  mesh.frustumCulled = false

  const columns = Math.ceil(Math.sqrt(count * 1.35))
  const rows = Math.ceil(count / columns)
  const colors = bandos.colores.map((hex) => new Color(hex))
  for (let i = 0; i < count; i++) mesh.setColorAt(i, colors[Math.floor((i % columns) / columns * 2)]!)

  const matrix = new Matrix4()
  const position = new Vector3()
  const turn = new Quaternion()
  const size = new Vector3(1, 1, 1)
  return {
    mesh,
    animate(time) {
      for (let i = 0; i < count; i++) {
        const phase = time * 1.4 + i * 0.7
        const x = center.x + ((i % columns) - (columns - 1) / 2) * 1.05 + Math.cos(phase) * 0.3
        const z = center.z + (Math.floor(i / columns) - (rows - 1) / 2) * 1.05 + Math.sin(phase) * 0.3
        position.set(x, heightAt(x, z) + Math.abs(Math.sin(phase * 3)) * 0.05, z)
        mesh.setMatrixAt(i, matrix.compose(position, turn.setFromAxisAngle(UP, -phase), size))
      }
      mesh.instanceMatrix.needsUpdate = true
    },
    dispose() {
      mesh.dispose()
      geometry.dispose()
      material.dispose()
    },
  }
}

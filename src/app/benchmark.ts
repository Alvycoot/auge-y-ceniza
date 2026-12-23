import { GPUTimer, Vector2 } from 'three/webgpu'
import { loadAssets } from '../render/assets.ts'
import { createFigures, type Figures } from '../render/figures.ts'
import { View } from '../render/view.ts'
import { normalizeSettings } from '../sim/map/settings.ts'
import mapas from '../data/mapas.json'
import type { MapSettings } from '../sim/map/types.ts'
import { MapClient } from './map-client.ts'
import { QUALITY_LEVELS, qualityOf, type Quality } from '../render/quality.ts'

/** Unidades en pantalla que fija el encargo. */
export const FIGURES = 500
const WIDTH = 1920
const HEIGHT = 1080
/** Fotogramas seguidos por lote, y lotes de los que se toma el valor central. */
const BATCH = 48
const BATCHES = 5

export interface Sample {
  grupo: string
  prueba: string
  /** Imágenes por segundo sin el tope de la pantalla. */
  fps: number
  /** Milisegundos por fotograma: total, y lo que gastan el procesador y la gráfica. */
  ms: number
  procesador: number
  grafica: number | null
  llamadas: number
  triangulos: number
}

export interface Report {
  equipo: string
  resolucion: string
  figuras: number
  muestras: Sample[]
}

interface Step {
  grupo: string
  prueba: string
  quality: Quality
  /** Figuras en pantalla. */
  count: number
  /** Distancia de la cámara. */
  distance: number
  map: MapSettings
}

const median = (values: number[]) => values.toSorted((a, b) => a - b)[values.length >> 1]!
const round = (value: number, digits = 2) => Number(value.toFixed(digits))

/**
 * Mide el dibujo con 500 figuras en movimiento. Dibuja por lotes y espera a que la
 * gráfica termine, así que el resultado no depende de los hercios de la pantalla.
 */
export async function runBenchmark(canvas: HTMLCanvasElement, onProgress: (done: number, total: number) => void): Promise<Report> {
  const view = await View.create(canvas, await loadAssets(), qualityOf('media'))
  view.setFixedSize(new Vector2(WIDTH, HEIGHT))
  const device = (view.renderer.backend as unknown as { device?: GPUDevice }).device
  if (!device) throw new Error('Para medir hace falta WebGPU')
  const finish = () => device.queue.onSubmittedWorkDone()

  const client = new MapClient()
  let spot = { x: 0, z: 0 }
  let figures: Figures | null = null
  let clock = 0
  let shown: MapSettings | null = null
  const prepare = async ({ quality, count, map }: Step) => {
    figures?.dispose()
    if (map !== shown) {
      const generated = await client.generate(map)
      view.setMap(generated!.map)
      const base = generated!.map.bases[0]!
      spot = { x: base.x + 0.5, z: base.y + 0.5 }
      shown = map
    }
    view.setQuality(quality)
    figures = count > 0 ? createFigures(count, spot, view.landscape!.heightAt) : null
    if (figures) view.add(figures.mesh)
  }
  const frame = () => {
    clock += 1 / 60
    figures?.animate(clock)
    view.render(1 / 60)
  }

  const steps: Step[] = []
  const forest = normalizeSettings({ semilla: 'medida', tipo: 'bosque', tamano: 'mediano', jugadores: 2 })
  const names = { baja: 'Baja', media: 'Media', alta: 'Alta' }
  for (const level of QUALITY_LEVELS) {
    for (const [name, distance] of [['cámara de juego', 40], ['lejos', 96], ['cerca', 16]] as const) {
      steps.push({ grupo: `Calidad ${names[level].toLowerCase()}`, prueba: name, quality: qualityOf(level), count: FIGURES, distance, map: forest })
    }
  }
  const media = qualityOf('media')
  const variants: [string, Partial<Quality>, number][] = [
    ['todo puesto', {}, FIGURES],
    ['sin sombras', { sombras: 0 }, FIGURES],
    ['sin sombra en los rincones', { oclusion: false }, FIGURES],
    ['sin relieve ni brillo', { relieve: false }, FIGURES],
    ['sin suavizar bordes', { suavizado: false }, FIGURES],
    ['sin hierba ni flores', { detalle: 0 }, FIGURES],
    ['sin las 500 figuras', {}, 0],
  ]
  for (const [prueba, change, count] of variants) {
    steps.push({ grupo: 'Efectos, en calidad media', prueba, quality: { ...media, ...change }, count, distance: 40, map: forest })
  }
  for (const tipo of ['llanura', 'bosque', 'desierto', 'paso'] as const) {
    const map = normalizeSettings({ semilla: 'medida', tipo, tamano: 'grande', jugadores: 4 })
    steps.push({ grupo: 'Mapas grandes desde lejos, en calidad media', prueba: mapas.tipos[tipo].nombre, quality: media, count: FIGURES, distance: 96, map })
  }

  const samples: Sample[] = []
  const timer = new GPUTimer(view.renderer)
  let built = ''
  for (const [k, step] of steps.entries()) {
    onProgress(k, steps.length)
    // Un respiro para que la página pueda pintar el avance.
    await new Promise((resolve) => setTimeout(resolve, 30))
    const key = JSON.stringify([step.quality, step.count, step.map])
    if (key !== built) await prepare(step)
    built = key
    view.rig!.lookAt(spot.x, spot.z, step.distance, true)
    // Los primeros fotogramas preparan los programas de la gráfica y no cuentan.
    for (let i = 0; i < (k === 0 ? 240 : 40); i++) frame()
    const { drawCalls, triangles } = view.renderer.info.render
    await finish()

    const total: number[] = []
    const cpu: number[] = []
    for (let b = 0; b < BATCHES; b++) {
      const start = performance.now()
      for (let i = 0; i < BATCH; i++) frame()
      cpu.push((performance.now() - start) / BATCH)
      await finish()
      total.push((performance.now() - start) / BATCH)
    }
    const gpu: number[] = []
    for (let i = 0; i < 15; i++) {
      timer.begin()
      frame()
      const pending = timer.end()
      // El motor entrega los tiempos al empezar el fotograma siguiente.
      view.renderer.updateFrame(0)
      const result = await pending
      if (result) gpu.push(result.delta)
    }
    const ms = median(total)
    samples.push({
      grupo: step.grupo,
      prueba: step.prueba,
      fps: Math.round(1000 / ms),
      ms: round(ms),
      procesador: round(median(cpu)),
      grafica: gpu.length > 0 ? round(median(gpu)) : null,
      llamadas: drawCalls,
      triangulos: triangles,
    })
  }
  onProgress(steps.length, steps.length)
  client.dispose()
  view.dispose()
  const info = device.adapterInfo
  return { equipo: [info.vendor, info.architecture].filter(Boolean).join(' ') || 'desconocido', resolucion: `${WIDTH} × ${HEIGHT}`, figuras: FIGURES, muestras: samples }
}

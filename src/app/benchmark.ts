import { GPUTimer, Vector2 } from 'three/webgpu'
import { loadAssets } from '../render/assets.ts'
import { QUALITY_LEVELS, qualityOf, type Quality } from '../render/quality.ts'
import { View } from '../render/view.ts'
import mapas from '../data/mapas.json'
import { normalizeSettings } from '../sim/map/settings.ts'
import type { MapSettings } from '../sim/map/types.ts'
import { InstantPaths } from '../sim/paths/service.ts'
import { MapClient } from './map-client.ts'
import { Match } from './match.ts'

/** Unidades en pantalla que fija el encargo. */
export const UNITS = 500
const WIDTH = 1920
const HEIGHT = 1080
/** Fotogramas seguidos por lote, y lotes de los que se toma el valor central. */
const BATCH = 48
const BATCHES = 5
/** Fotogramas entre dos órdenes: el ejército va y viene sin llegar a pararse. */
const TURN = 150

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
  unidades: number
  /** Milisegundos de cada paso de simulación con todas las unidades en marcha. */
  paso: number
  muestras: Sample[]
}

interface Step {
  grupo: string
  prueba: string
  quality: Quality
  /** Unidades en marcha. */
  count: number
  /** Distancia de la cámara. */
  distance: number
  map: MapSettings
}

const median = (values: number[]) => values.toSorted((a, b) => a - b)[values.length >> 1]!
const round = (value: number, digits = 2) => Number(value.toFixed(digits))

/**
 * Mide el juego con 500 unidades elegidas y en marcha: simulación y dibujo. Dibuja por
 * lotes y espera a que la gráfica termine, así que el resultado no depende de los
 * hercios de la pantalla.
 */
export async function runBenchmark(canvas: HTMLCanvasElement, onProgress: (done: number, total: number) => void): Promise<Report> {
  const view = await View.create(canvas, await loadAssets(), qualityOf('media'))
  view.setFixedSize(new Vector2(WIDTH, HEIGHT))
  const device = (view.renderer.backend as unknown as { device?: GPUDevice }).device
  if (!device) throw new Error('Para medir hace falta WebGPU')
  const finish = () => device.queue.onSubmittedWorkDone()

  const client = new MapClient()
  let spot = { x: 0, z: 0 }
  let match: Match | null = null
  let clock = 0
  let shown: MapSettings | null = null
  const prepare = async ({ quality, count, map }: Step) => {
    if (map !== shown) {
      const generated = await client.generate(map)
      view.setMap(generated!.map)
      const base = generated!.map.bases[0]!
      spot = { x: base.x + 0.5, z: base.y + 0.5 }
      shown = map
    }
    view.setQuality(quality)
    match = view.stage = new Match(view.landscape!.map, (grid) => new InstantPaths(grid), count)
    match.selection.set(match.units.all.filter(match.isMine))
    view.units.forget()
    clock = 0
  }
  const frame = () => {
    if (clock % TURN === 0) match!.move(spot.x + (clock % (2 * TURN) === 0 ? 8 : -8), spot.z + 6)
    clock++
    match!.advance(1 / 60)
    view.render(1 / 60)
  }

  const steps: Step[] = []
  const forest = normalizeSettings({ semilla: 'medida', tipo: 'bosque', tamano: 'mediano', jugadores: 2 })
  const names = { baja: 'Baja', media: 'Media', alta: 'Alta' }
  for (const level of QUALITY_LEVELS) {
    for (const [name, distance] of [['cámara de juego', 40], ['lejos', 96], ['cerca', 16]] as const) {
      steps.push({ grupo: `Calidad ${names[level].toLowerCase()}`, prueba: name, quality: qualityOf(level), count: UNITS, distance, map: forest })
    }
  }
  const media = qualityOf('media')
  const variants: [string, Partial<Quality>, number][] = [
    ['todo puesto', {}, UNITS],
    ['sin sombras', { sombras: 0 }, UNITS],
    ['sin sombra en los rincones', { oclusion: false }, UNITS],
    ['sin relieve ni brillo', { relieve: false }, UNITS],
    ['sin suavizar bordes', { suavizado: false }, UNITS],
    ['sin hierba ni flores', { detalle: 0 }, UNITS],
    ['sin las 500 unidades', {}, 0],
  ]
  for (const [prueba, change, count] of variants) {
    steps.push({ grupo: 'Efectos, en calidad media', prueba, quality: { ...media, ...change }, count, distance: 40, map: forest })
  }
  for (const count of [100, 250, 1000]) {
    steps.push({ grupo: 'Más y menos unidades, en calidad media', prueba: `${count} unidades`, quality: media, count, distance: 40, map: forest })
  }
  for (const tipo of ['llanura', 'bosque', 'desierto', 'paso'] as const) {
    const map = normalizeSettings({ semilla: 'medida', tipo, tamano: 'grande', jugadores: 4 })
    steps.push({ grupo: 'Mapas grandes desde lejos, en calidad media', prueba: mapas.tipos[tipo].nombre, quality: media, count: UNITS, distance: 96, map })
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
  const paso = round(timeSteps(match!), 3)
  client.dispose()
  view.dispose()
  const info = device.adapterInfo
  return { equipo: [info.vendor, info.architecture].filter(Boolean).join(' ') || 'desconocido', resolucion: `${WIDTH} × ${HEIGHT}`, unidades: UNITS, paso, muestras: samples }
}

/** Media de milisegundos por paso en una marcha de diez segundos hasta el centro del mapa. */
function timeSteps(match: Match): number {
  const { simulation } = match
  match.move(simulation.map.size / 2, simulation.map.size / 2)
  const start = performance.now()
  for (let k = 0; k < 200; k++) simulation.step()
  return (performance.now() - start) / 200
}

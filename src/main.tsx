import '@fontsource/alegreya-sans/latin-400.css'
import '@fontsource/alegreya-sans/latin-500.css'
import '@fontsource/alegreya-sans/latin-700.css'
import '@fontsource/alegreya-sc/latin-700.css'
import './ui/styles.css'
import { createRoot } from 'react-dom/client'
import { Engine } from './app/engine.ts'
import { loadChoices, loadKeys, loadQuality, loadSound } from './app/storage.ts'
import juego from './data/juego.json'
import { App } from './ui/App.tsx'
import { Benchmark } from './ui/Benchmark.tsx'
import { Notice } from './ui/Notice.tsx'

const canvas = document.querySelector<HTMLCanvasElement>('#mapa')!
const root = createRoot(document.querySelector('#raiz')!)

async function start(): Promise<void> {
  const measure = new URLSearchParams(location.search).get('medir')
  if (measure !== null) {
    root.render(<Benchmark canvas={canvas} only={measure} />)
    return
  }
  root.render(<Notice title={juego.nombre}>Preparando el terreno…</Notice>)
  const quality = loadQuality()
  const keys = loadKeys()
  const choices = loadChoices()
  const sound = loadSound()
  const engine = await Engine.create(canvas, quality)
  engine.setKeys(keys)
  engine.setChoices(choices)
  engine.setSound(sound)
  // Solo en desarrollo: permite inspeccionar la vista desde la consola y abrir partidas ya preparadas.
  if (import.meta.env.DEV) {
    Object.assign(window, { engine, view: engine.view })
    const trial = new URLSearchParams(location.search).get('prueba')
    if (trial) await (await import('./app/trials.ts')).prepareTrial(engine.saves, trial)
  }
  root.render(<App engine={engine} initialQuality={quality} initialKeys={keys} initialChoices={choices} initialSound={sound} />)
}

start().catch((error: unknown) => {
  console.error(error)
  root.render(
    <Notice title="No se pudo abrir el juego">
      Hace falta un navegador reciente con aceleración gráfica. Prueba con Chrome o Edge actualizados y recarga la página.
    </Notice>,
  )
})

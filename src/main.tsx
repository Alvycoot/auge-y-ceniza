import '@fontsource/alegreya-sans/latin-400.css'
import '@fontsource/alegreya-sans/latin-500.css'
import '@fontsource/alegreya-sans/latin-700.css'
import '@fontsource/alegreya-sc/latin-700.css'
import './ui/styles.css'
import { createRoot } from 'react-dom/client'
import { Engine } from './app/engine.ts'
import { loadKeys, loadQuality } from './app/storage.ts'
import { App } from './ui/App.tsx'
import { Benchmark } from './ui/Benchmark.tsx'
import { Notice } from './ui/Notice.tsx'

const canvas = document.querySelector<HTMLCanvasElement>('#mapa')!
const root = createRoot(document.querySelector('#raiz')!)

async function start(): Promise<void> {
  if (new URLSearchParams(location.search).has('medir')) {
    root.render(<Benchmark canvas={canvas} />)
    return
  }
  root.render(<Notice title="Auge y Ceniza">Preparando el terreno…</Notice>)
  const quality = loadQuality()
  const keys = loadKeys()
  const engine = await Engine.create(canvas, quality)
  engine.setKeys(keys)
  root.render(<App engine={engine} initialQuality={quality} initialKeys={keys} />)
  // Solo en desarrollo: permite inspeccionar la vista desde la consola.
  if (import.meta.env.DEV) Object.assign(window, { engine, view: engine.view })
}

start().catch((error: unknown) => {
  console.error(error)
  root.render(
    <Notice title="No se pudo abrir el juego">
      Hace falta un navegador reciente con aceleración gráfica. Prueba con Chrome o Edge actualizados y recarga la página.
    </Notice>,
  )
})

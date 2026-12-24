import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import juego from '../src/data/juego.json'

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

describe('nombre del juego', () => {
  const full = `${juego.nombre}: ${juego.edicion}`

  it('es el mismo en la pestaña del navegador y en el repositorio', () => {
    expect(read('index.html')).toContain(`<title>${full}</title>`)
    expect(read('README.md').split('\n')[0]!.trim()).toBe(`# ${full}`)
    expect((JSON.parse(read('package.json')) as { description: string }).description).toContain(full)
  })

  it('la clave no cambia: con ella se guardan las partidas y los ajustes', () => {
    expect(juego.clave).toBe('auge-y-ceniza')
  })
})

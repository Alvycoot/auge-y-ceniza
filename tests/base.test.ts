import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { descend, distanceTo, UNREACHED, walkDistance, widenObstacles } from '../src/sim/grid.ts'
import { cosTurn, segmentDistance, sinTurn, smoothstep } from '../src/sim/maths.ts'
import { createRng } from '../src/sim/random.ts'

/** Convierte un dibujo en rejilla: `#` bloquea. */
const grid = (...rows: string[]) => Uint8Array.from(rows.join(''), (c) => (c === '#' ? 1 : 0))

describe('azar con semilla', () => {
  it('repite la secuencia y la cambia con la semilla', () => {
    const take = (seed: string) => Array.from({ length: 50 }, createRng(seed).next)
    expect(take('a')).toEqual(take('a'))
    expect(take('a')).not.toEqual(take('b'))
  })

  it('reparte por igual y respeta los límites', () => {
    const rng = createRng('dados')
    const counts = [0, 0, 0, 0, 0, 0]
    for (let i = 0; i < 60_000; i++) counts[rng.int(1, 6) - 1]!++
    for (const c of counts) expect(Math.abs(c - 10_000)).toBeLessThan(450)
    for (let i = 0; i < 1000; i++) {
      const v = rng.range(-2, 3)
      expect(v >= -2 && v < 3).toBe(true)
    }
  })
})

describe('matemáticas repetibles', () => {
  it('el seno propio coincide con el de verdad', () => {
    for (let t = -2; t < 2; t += 0.0137) {
      expect(sinTurn(t)).toBeCloseTo(Math.sin(t * Math.PI * 2), 6)
      expect(cosTurn(t)).toBeCloseTo(Math.cos(t * Math.PI * 2), 6)
    }
  })

  it('transición suave y distancia a un segmento', () => {
    expect([smoothstep(0, 2, -1), smoothstep(0, 2, 1), smoothstep(0, 2, 5)]).toEqual([0, 0.5, 1])
    expect(segmentDistance(5, 3, 0, 0, 10, 0)).toBe(3)
    expect(segmentDistance(-3, 4, 0, 0, 10, 0)).toBe(5)
  })
})

describe('rejilla', () => {
  it('mide en recto y en diagonal', () => {
    const d = walkDistance(grid('....', '....', '....', '....'), 4, [0])
    expect([d[3], d[5], d[15]]).toEqual([15, 7, 21])
  })

  it('no se cuela en diagonal entre dos obstáculos', () => {
    const d = walkDistance(grid('.#.', '#..', '...'), 3, [0])
    expect(d[4]).toBe(UNREACHED)
  })

  it('rodea lo que cuesta más', () => {
    const weight = Uint8Array.from([1, 4, 1, 1, 1, 1, 1, 1, 1])
    const d = walkDistance(new Uint8Array(9), 3, [0], weight)
    expect(descend(d, 3, 2)).not.toContain(1)
  })

  it('un paso de una casilla no vale para un grupo', () => {
    const narrow = grid('.....', '.....', '##.##', '.....', '.....')
    expect(walkDistance(narrow, 5, [6])[16]).not.toBe(UNREACHED)
    expect(widenObstacles(narrow, 5)[12]).toBe(1)
  })

  it('distancia a la marca más cercana, con tope', () => {
    const marked = new Uint8Array(25)
    marked[0] = 1
    const d = distanceTo(marked, 5, 3)
    expect([d[0], d[1], d[6], d[12], d[24]]).toEqual([0, 1, 1, 2, 3])
  })
})

/** Archivos de una carpeta, sin comentarios. */
const sources = (folder: string) =>
  readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .filter((f) => /\.tsx?$/.test(f))
    .map((f) => ({ f, text: readFileSync(join(folder, f), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '') }))

describe('arquitectura', () => {
  const code = sources('src/sim')

  it('la simulación no sabe nada del dibujo ni de la página', () => {
    expect(code.length).toBeGreaterThan(5)
    for (const { f, text } of code) expect({ f, hit: text.match(/from '(three|react)[^']*'|\b(document|window|navigator)\b/)?.[0] }).toEqual({ f, hit: undefined })
  })

  it('la simulación solo usa cuentas idénticas en todos los navegadores', () => {
    const risky = /Math\.(random|sin|cos|tan|asin|acos|atan2?|exp|log\w*|pow|hypot|cbrt)\b|\*\*|\bDate\b|\bperformance\b/
    for (const { f, text } of code) expect({ f, hit: text.match(risky)?.[0] }).toEqual({ f, hit: undefined })
  })

  it('cada parte solo usa las que tiene debajo', () => {
    const below: Record<string, string[]> = {
      sim: ['data'],
      worker: ['sim', 'data'],
      render: ['sim', 'data'],
      app: ['worker', 'render', 'sim', 'data'],
      ui: ['app', 'render', 'sim', 'data'],
    }
    for (const [part, allowed] of Object.entries(below)) {
      for (const { f, text } of sources(join('src', part))) {
        const used = [...text.matchAll(/from '(\.[^']+)(?<!package\.json)'/g)].map(([, path]) => relative('src', join('src', part, dirname(f), path!)).split(/[\\/]/)[0]!)
        expect({ f, extra: used.filter((other) => other !== part && !allowed.includes(other)) }).toEqual({ f, extra: [] })
      }
    }
  })

  it('en todo el juego no hay azar sin semilla ni sombreadores antiguos', () => {
    for (const { f, text } of sources('src')) expect({ f, hit: text.match(/Math\.random|\bShaderMaterial\b|RawShaderMaterial|\bglsl\w*|gl_\w+/i)?.[0] }).toEqual({ f, hit: undefined })
  })
})

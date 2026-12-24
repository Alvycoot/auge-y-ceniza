import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { buildLicences } from '../tools/build-licences.ts'

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n')

describe('licencias', () => {
  it('los créditos están al día (si falla: npm run licencias)', () => {
    const { txt, md } = buildLicences()
    expect(read('public/licencias.txt')).toBe(txt)
    expect(read('docs/LICENCIAS.md')).toBe(md)
  })

  it('no hay recursos publicados sin explicar de dónde salen', () => {
    const credits = read('docs/LICENCIAS.md')
    const files = readdirSync(new URL('../public/assets', import.meta.url))
    expect(files).toContain('modelos.glb')
    expect(files.filter((file) => !credits.includes(file))).toEqual([])
  })
})

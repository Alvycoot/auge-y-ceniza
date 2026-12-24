import { describe, expect, it } from 'vitest'
import { levelOf, normalizeQuality, QUALITY_LEVELS, qualityOf, SHADOW_PRESETS, SWITCHES } from '../src/render/quality.ts'

describe('calidad gráfica', () => {
  it('reconoce cada nivel y avisa cuando está a medida', () => {
    for (const level of QUALITY_LEVELS) expect(levelOf(qualityOf(level))).toBe(level)
    expect(levelOf({ ...qualityOf('media'), sombras: 0 })).toBeNull()
  })

  it('cada nivel pide lo mismo o más que el anterior', () => {
    const [low, mid, high] = QUALITY_LEVELS.map(qualityOf)
    for (const [a, b] of [[low!, mid!], [mid!, high!]] as const) {
      expect(b.lineas).toBeGreaterThan(a.lineas)
      expect(b.sombras).toBeGreaterThanOrEqual(a.sombras)
      expect(b.detalle).toBeGreaterThanOrEqual(a.detalle)
      for (const key of SWITCHES) expect(Number(b[key])).toBeGreaterThanOrEqual(Number(a[key]))
    }
  })

  it('un guardado roto o antiguo no rompe el juego', () => {
    const media = qualityOf('media')
    for (const broken of [null, undefined, 'alta', 7, [], {}]) expect(normalizeQuality(broken)).toEqual(media)
    const mixed = normalizeQuality({ sombras: 99, lineas: 'muchas', relieve: false, detalle: -3 })
    expect(mixed.sombras).toBeGreaterThanOrEqual(0)
    expect(mixed.sombras).toBeLessThan(SHADOW_PRESETS.length)
    expect(mixed.lineas).toBe(media.lineas)
    expect(mixed.relieve).toBe(false)
    expect(mixed.detalle).toBeGreaterThanOrEqual(0)
  })

  it('unos ajustes de una versión anterior siguen siendo del mismo nivel', () => {
    for (const level of QUALITY_LEVELS) {
      const { lineas, suavizado, sombras, oclusion, relieve, detalle } = qualityOf(level)
      expect(levelOf(normalizeQuality({ lineas, suavizado, sombras, oclusion, relieve, detalle }))).toBe(level)
    }
  })

  it('devuelve copias: tocar una no cambia las de fábrica', () => {
    const mine = qualityOf('alta')
    mine.sombras = 0
    expect(qualityOf('alta').sombras).toBeGreaterThan(0)
  })
})

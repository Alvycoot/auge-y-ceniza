/** Barra de vida con sus números. */
export function Life({ now, whole }: { now: number; whole: number }) {
  const part = whole > 0 ? now / whole : 0
  const left = Math.ceil(now)
  return (
    <div className="progreso vida" data-estado={part > 0.5 ? 'bien' : part > 0.25 ? 'regular' : 'mal'} role="progressbar" aria-label="Vida" aria-valuenow={left} aria-valuemin={0} aria-valuemax={whole}>
      <i style={{ width: `${part * 100}%` }} />
      <span>
        {left} de {whole} de vida
      </span>
    </div>
  )
}

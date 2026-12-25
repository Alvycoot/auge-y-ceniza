const number = new Intl.NumberFormat('es-ES')

/** Cómo va de vida: por debajo de la mitad se avisa y por debajo de la cuarta parte, más. */
export const healthOf = (part: number): 'bien' | 'regular' | 'mal' => (part > 0.5 ? 'bien' : part > 0.25 ? 'regular' : 'mal')

/** Barra de vida corta, con los puntos que quedan y los que hay en total. */
export function Life({ now, whole }: { now: number; whole: number }) {
  const part = whole > 0 ? now / whole : 0
  const left = Math.ceil(now)
  const text = `${number.format(left)} de ${number.format(whole)} puntos de vida`
  return (
    <div className="progreso vida" data-estado={healthOf(part)} role="progressbar" aria-label="Vida" aria-valuenow={left} aria-valuemin={0} aria-valuemax={whole} aria-valuetext={text} title={text}>
      <i style={{ width: `${part * 100}%` }} />
      <span>
        {number.format(left)} / {number.format(whole)}
      </span>
    </div>
  )
}

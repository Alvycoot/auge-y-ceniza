import type { CSSProperties } from 'react'

/** Unas pocas opciones de las que se elige una. */
export function Options<T extends string | number>(props: { legend: string; name: string; value: T; options: [T, string][]; onChange(value: T): void }) {
  return (
    <fieldset className="opciones">
      <legend>{props.legend}</legend>
      <div>
        {props.options.map(([value, label]) => (
          <label key={value}>
            <input type="radio" name={props.name} checked={props.value === value} onChange={() => props.onChange(value)} />
            <span>{label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

/** Un valor de 0 a 100. */
export function Scale(props: { label: string; low: string; high: string; value: number; onChange(value: number): void }) {
  const id = `control-${props.label.split(' ')[0]!.toLowerCase()}`
  return (
    <div className="escala">
      <label htmlFor={id}>{props.label}</label>
      <output htmlFor={id}>{props.value}</output>
      <input id={id} type="range" min={0} max={100} step={5} value={props.value} style={{ '--v': props.value } as CSSProperties} onChange={(e) => props.onChange(Number(e.target.value))} />
      <span>{props.low}</span>
      <span>{props.high}</span>
    </div>
  )
}

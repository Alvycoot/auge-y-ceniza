import type { CSSProperties, KeyboardEvent } from 'react'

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

/** Unas pestañas. Lo que enseña cada una lo pinta quien las usa, con `aria-labelledby="pestana-…"`. */
export function Tabs<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly (readonly [T, string])[]; onChange(tab: T): void }) {
  // Con las flechas se pasa de una a otra, como en cualquier lista de pestañas.
  const move = (event: KeyboardEvent<HTMLElement>) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
    if (!step) return
    const next = options[(options.findIndex(([id]) => id === value) + step + options.length) % options.length]![0]
    onChange(next)
    document.getElementById(`pestana-${next}`)?.focus()
  }
  return (
    <div className="pestanas" role="tablist" aria-label={label} onKeyDown={move}>
      {options.map(([id, name]) => (
        <button key={id} id={`pestana-${id}`} type="button" role="tab" aria-selected={id === value} tabIndex={id === value ? 0 : -1} onClick={() => onChange(id)}>
          {name}
        </button>
      ))}
    </div>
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

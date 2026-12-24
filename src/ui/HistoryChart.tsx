import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import { RECORD, type Match } from '../app/match.ts'
import { sideName } from '../app/sides.ts'
import { Options } from './fields.tsx'
import { clockText } from './texts.ts'

type Measure = 'army' | 'gathered'
const MEASURES: [Measure, string][] = [['army', 'Ejército'], ['gathered', 'Recursos']]
const WHAT: Record<Measure, string> = { army: 'Tropas en pie', gathered: 'Recursos recogidos' }

/** Alto de la gráfica y sitio que se deja alrededor de las rayas, en puntos. */
const HEIGHT = 156
const EDGE = { left: 48, right: 12, top: 10, bottom: 24 }

const number = new Intl.NumberFormat('es-ES')

/** Un paso redondo (1, 2 o 5, con los ceros que hagan falta) que parte `most` en `parts` trozos como mucho. */
function roundStep(most: number, parts: number): number {
  let step = 1
  for (let k = 1; most / step > parts; k++) step = [1, 2, 5][k % 3]! * 10 ** Math.floor(k / 3)
  return step
}
const upTo = (most: number, step: number) => Array.from({ length: Math.floor(most / step) + 1 }, (_, k) => k * step)

/** Cómo le fue a cada bando a lo largo de la partida: una raya por bando, de su color. */
export function HistoryChart({ match }: { match: Match }) {
  const [measure, setMeasure] = useState<Measure>('army')
  /** El apunte que se está leyendo, con el cursor o con las flechas. */
  const [at, setAt] = useState<number | null>(null)
  const [width, setWidth] = useState(0)
  const plot = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const watch = new ResizeObserver(([entry]) => setWidth(entry!.contentRect.width))
    watch.observe(plot.current!)
    return () => watch.disconnect()
  }, [])

  const { report, sides, seconds } = match
  const samples = match.history[measure]
  const last = samples.length - 1
  const players = report.map(({ player }) => player)
  const nameOf = (player: number) => sideName(player, sides.length)
  const colorOf = (player: number) => ({ '--principal': sides[player]!.primary }) as CSSProperties
  const timeOf = (k: number) => Math.min(k * RECORD, seconds)

  const most = samples.reduce((max, values) => Math.max(max, ...values), 1)
  const step = roundStep(most, 4)
  const top = Math.ceil(most / step) * step
  const inner = Math.max(0, width - EDGE.left - EDGE.right)
  const xOf = (time: number) => EDGE.left + (time / seconds) * inner
  const yOf = (value: number) => EDGE.top + (1 - value / top) * (HEIGHT - EDGE.top - EDGE.bottom)
  const floor = yOf(0)
  const minutes = seconds / 60

  const read = ({ clientX }: PointerEvent) => {
    const time = ((clientX - plot.current!.getBoundingClientRect().left - EDGE.left) / inner) * seconds
    const k = Math.max(0, Math.min(last, Math.floor(time / RECORD)))
    setAt(k < last && timeOf(k + 1) - time < time - timeOf(k) ? k + 1 : k)
  }
  const move = (event: KeyboardEvent) => {
    const next = { ArrowLeft: (at ?? last + 1) - 1, ArrowRight: (at ?? last - 1) + 1, Home: 0, End: last }[event.key]
    if (next === undefined) return
    setAt(Math.max(0, Math.min(last, next)))
    event.preventDefault()
  }

  /** Lo más alto a lo que llegó un bando, y cuándo. */
  const peakOf = (player: number) => samples.reduce((best, values, k) => (values[player]! > samples[best]![player]! ? k : best), 0)
  const summary = players.map((player) => `${nameOf(player)}: ${number.format(samples[peakOf(player)]![player]!)} como máximo, a los ${clockText(timeOf(peakOf(player)))}`).join('. ')

  return (
    <section className="historia" aria-label="Cómo fue la partida">
      <header>
        <h2>Cómo fue</h2>
        <ul>
          {players.map((player) => (
            <li key={player} style={colorOf(player)}>
              {nameOf(player)}
            </li>
          ))}
        </ul>
        <Options legend="Qué enseñar" name="historia" value={measure} options={MEASURES} onChange={(next) => setMeasure(next)} />
      </header>
      <div className="plano" ref={plot} tabIndex={0} role="group" aria-label={`${WHAT[measure]} a lo largo de la partida. ${summary}`} onPointerMove={read} onPointerLeave={() => setAt(null)} onBlur={() => setAt(null)} onKeyDown={move}>
        {width > 0 && (
          <svg width={width} height={HEIGHT} aria-hidden="true">
            {upTo(top, step).map((value) => (
              <g key={value}>
                <path className="guia" d={`M${EDGE.left} ${yOf(value)}H${width - EDGE.right}`} />
                <text x={EDGE.left - 8} y={yOf(value)} dy="0.32em" textAnchor="end">
                  {number.format(value)}
                </text>
              </g>
            ))}
            {upTo(minutes, roundStep(minutes, 8)).slice(1).map((minute) => (
              <text key={minute} x={xOf(minute * 60)} y={HEIGHT - 6} textAnchor="middle">
                {minute} min
              </text>
            ))}
            {at !== null && <path className="mira" d={`M${xOf(timeOf(at))} ${EDGE.top}V${floor}`} />}
            {players.map((player) => (
              <path key={player} className="trazo" style={colorOf(player)} d={samples.map((values, k) => `${k ? 'L' : 'M'}${xOf(timeOf(k)).toFixed(1)} ${yOf(values[player]!).toFixed(1)}`).join('')} />
            ))}
            {players.map((player) => (
              <circle key={player} className="punta" style={colorOf(player)} cx={xOf(timeOf(at ?? last))} cy={yOf(samples[at ?? last]![player]!)} r={4} />
            ))}
          </svg>
        )}
        {at !== null && (
          <div className="lectura" role="status" style={{ left: xOf(timeOf(at)) }} data-izquierda={xOf(timeOf(at)) > width / 2 || undefined}>
            <small>
              {WHAT[measure]}, {clockText(timeOf(at))}
            </small>
            {players.map((player) => (
              <span key={player} style={colorOf(player)}>
                <strong>{number.format(samples[at]![player]!)}</strong> {nameOf(player)}
              </span>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}

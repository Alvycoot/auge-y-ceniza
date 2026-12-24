import { useEffect, useRef, useState } from 'react'
import { runBenchmark, type Report } from '../app/benchmark.ts'
import { Notice } from './Notice.tsx'

const number = new Intl.NumberFormat('es-ES')

/** Pantalla de medición: se abre añadiendo «?medir» a la dirección del juego, o «?medir=batalla» para hacer solo esas pruebas. */
export function Benchmark({ canvas, only }: { canvas: HTMLCanvasElement; only: string }) {
  const [progress, setProgress] = useState<[number, number]>([0, 1])
  const [report, setReport] = useState<Report | null>(null)
  const [error, setError] = useState<string | null>(null)
  const started = useRef(false)

  useEffect(() => {
    if (started.current) return
    started.current = true
    runBenchmark(canvas, only, (done, total) => setProgress([done, total])).then(
      (result) => {
        setReport(result)
        Object.assign(window, { __medicion: result })
      },
      (reason: Error) => setError(reason.message),
    )
  }, [canvas, only])

  if (error) return <Notice title="No se pudo medir">{error}</Notice>
  if (!report) return <Notice title="Midiendo">{`Prueba ${Math.min(progress[0] + 1, progress[1])} de ${progress[1]}. Deja esta ventana a la vista hasta que termine.`}</Notice>

  const groups = [...new Set(report.muestras.map((sample) => sample.grupo))]
  return (
    <main className="panel medicion" data-panel>
      <h1>Rendimiento</h1>
      <p className="nota">
        {report.unidades} unidades en marcha a {report.resolucion}. Gráfica: {report.equipo}. Tiempos en milisegundos por imagen; cada paso de la partida tarda {number.format(report.paso)} en marcha y {number.format(report.pasoPelea)} peleando, y hay veinte por segundo.
      </p>
      <table>
        <thead>
          <tr>
            <td />
            <th scope="col">Imágenes/s</th>
            <th scope="col">Total</th>
            <th scope="col">Procesador</th>
            <th scope="col">Gráfica</th>
            <th scope="col">Triángulos</th>
          </tr>
        </thead>
        {groups.map((group) => (
          <tbody key={group}>
            <tr>
              <th scope="rowgroup" colSpan={6}>
                {group}
              </th>
            </tr>
            {report.muestras
              .filter((sample) => sample.grupo === group)
              .map((sample) => (
                <tr key={sample.prueba}>
                  <th scope="row">{sample.prueba}</th>
                  <td>{sample.fps}</td>
                  <td>{number.format(sample.ms)}</td>
                  <td>{number.format(sample.procesador)}</td>
                  <td>{sample.grafica === null ? '–' : number.format(sample.grafica)}</td>
                  <td>{number.format(sample.triangulos)}</td>
                </tr>
              ))}
          </tbody>
        ))}
      </table>
      <p>
        <a href={location.pathname}>Volver al juego</a>
      </p>
    </main>
  )
}

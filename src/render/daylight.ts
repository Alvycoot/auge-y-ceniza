import { Color, DirectionalLight, HemisphereLight, Vector3 } from 'three/webgpu'
import type { Ambience } from './terrain.ts'

/** El tiempo que hace: lo que queda de amanecer, de 1 a 0, y la niebla que hay aunque no toque: 1 es la de un amanecer. */
export interface Weather {
  dawn: number
  mist: number
}

/** El sol viene de la izquierda y un poco por detrás de la cámara: lo que mira al jugador queda iluminado. */
const HIGH = new Vector3(-0.74, 0.92, 0.34).normalize()
/** Al amanecer está mucho más bajo, y las sombras se alargan. */
const LOW = new Vector3(-0.92, 0.46, 0.3).normalize()
/** Hacia dónde está el sol ahora. Es un solo objeto para que lo vean también los materiales que duran más que un mapa. */
export const TO_SUN = new Vector3()
/** De lado, el sol alumbra menos el suelo: se le da más fuerza para que no quede oscuro. */
const LOW_POWER = 1.42

/**
 * La luz de cada momento. Una partida empieza al amanecer, con el sol bajo y dorado, y acaba
 * en la luz de día del mapa. Los colores son siempre los mismos objetos: quien los use en un
 * sombreador ve el cambio sin rehacer nada.
 */
export class Daylight {
  readonly sun = new DirectionalLight()
  readonly sky = new HemisphereLight()
  /** El cielo que se refleja en el agua, y la bruma que rodea el mapa. */
  readonly above = new Color()
  readonly haze = new Color()
  private readonly center: Vector3
  private readonly day: { sun: Color; sky: Color; haze: Color; power: number }
  private readonly early: { sun: Color; sky: Color; haze: Color }
  private dawn = -1

  constructor({ luz }: Ambience, size: number) {
    this.center = new Vector3(size / 2, 0, size / 2)
    this.day = { sun: new Color(luz.sol), sky: new Color(luz.cielo), haze: new Color(luz.bruma), power: luz.intensidad }
    this.early = { sun: new Color(luz.alba.sol), sky: new Color(luz.alba.cielo), haze: new Color(luz.alba.bruma) }
    this.sun.target.position.copy(this.center)
    this.sky.groundColor.set(luz.rebote)
    this.sky.intensity = luz.ambiente
    this.set(0)
  }

  /** `dawn` es lo que queda de amanecer, de 1 a 0. */
  set(dawn: number): void {
    if (dawn === this.dawn) return
    this.dawn = dawn
    const { sun, sky, above, haze, day, early } = this
    TO_SUN.lerpVectors(HIGH, LOW, dawn).normalize()
    sun.position.copy(this.center).addScaledVector(TO_SUN, 100)
    sun.color.lerpColors(day.sun, early.sun, dawn)
    sun.intensity = day.power * (1 + (LOW_POWER - 1) * dawn)
    sky.color.lerpColors(day.sky, early.sky, dawn)
    above.copy(sky.color)
    haze.lerpColors(day.haze, early.haze, dawn)
  }

  dispose(): void {
    this.sun.dispose()
    this.sky.dispose()
  }
}

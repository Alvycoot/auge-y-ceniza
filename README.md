# Auge y Ceniza: Low Poly Edition

Juego de estrategia en tiempo real para el navegador: recolectar, levantar una base, entrenar ejércitos y combatir con romanos, vikingos o egipcios.

Esta edición está hecha con pocos polígonos y colores planos. Es la primera de una serie: sobre la misma base se harán otras con estilos artísticos y gráficos distintos.

Se puede jugar una partida completa contra uno, dos o tres rivales automáticos, con tres dificultades: crear un mapa, elegir la civilización y los colores de cada bando, levantar una base, entrenar un ejército y derribar los centros urbanos de los demás. También hay una campaña de seis misiones, que empieza enseñando a jugar y acaba en un asedio. Las partidas se guardan solas y a mano, en el navegador en el que se juega.

La música y los sonidos son propios y salen de un programa, sin grabaciones ajenas. Los modelos y las texturas que no lo son tienen licencia CC0.

**[Jugar](https://alvycoot.github.io/auge-y-ceniza/)** · Chrome o Edge actualizados, en un PC con tarjeta gráfica.

## Fases

1. **Terreno y cámara**: hecha.
2. **Unidades y movimiento**: hecha.
3. **Economía**: hecha.
4. **Combate e IA**: hecha.
5. **Civilizaciones y colores**: hecha.
6. **Menús**: hecha.
7. **Misiones**: hecha.
8. **Pulido**: hecha.

El detalle de cada una está en [docs/DISENO.md](docs/DISENO.md).

## Cómo arrancarlo en tu equipo

Hace falta [Node.js](https://nodejs.org) 24 o posterior.

| Orden | Para qué |
| --- | --- |
| `npm install` | Prepara el proyecto. Solo la primera vez. |
| `npm run dev` | Abre el juego en `http://localhost:5173`. |
| `npm test` | Pasa las pruebas. |
| `npm run build` | Crea la versión que se publica. |

Añade `?medir` a la dirección del juego para medir el rendimiento, o `?medir=efectos` para medir solo una parte, y `?webgl` para probar el modo de compatibilidad.

## Más información

- [Diseño y fases](docs/DISENO.md)
- [Rendimiento](docs/RENDIMIENTO.md)
- [Créditos y licencias](docs/LICENCIAS.md)

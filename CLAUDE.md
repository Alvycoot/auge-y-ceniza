# Auge y Ceniza: guía de trabajo

Juego de estrategia en tiempo real para navegador. El diseño y las ocho fases están en `docs/DISENO.md`. **Hechas: fases 1 y 2.** Al acabar una fase se publica, se explica en español sencillo qué probar y se espera respuesta antes de seguir.

## Órdenes

| Orden | Para qué |
| --- | --- |
| `npm run dev` | Juego en `localhost:5173`; deja `engine` y `view` en la consola |
| `npm test` | Todas las pruebas (unos segundos) |
| `npm run lint` · `npm run build` | Revisión del código · tipos y versión final |
| `npm run preview` | Sirve la versión final en `/auge-y-ceniza/` |
| `npm run licencias` | Rehace los créditos; una prueba falla si no están al día |
| `npm run assets -- <carpeta vacía>` | Descarga y empaqueta texturas y modelos |
| `npm run unidades -- <carpeta vacía>` | Rehace `unidades.bin`: piezas de KayKit, caballo y equipo propios, animaciones |

`tools/draw-maps.ts` y `tools/try-map.ts` dibujan mapas y buscan semillas problemáticas en cantidad. `node tools/try-marches.ts marcha` y `… revuelo` juegan 24 mapas con 500 unidades y cuentan las que se atascan: pásalos al tocar `movement.ts`, `formation.ts` o `paths/`. Todos los fallos tienen que salir a 0; las pruebas normales no cubren tantos casos.

Para probar a mano en la consola de `npm run dev`: `engine.stop()` congela el bucle, y `engine.match.advance(1 / 60)` seguido de `view.render(1 / 60)` avanza un fotograma.

## Partes

Cada parte solo usa las que tiene debajo; `tests/base.test.ts` lo vigila.

- `src/ui`: pantallas en React. Hablan con el juego a través de `Engine`.
- `src/app`: bucle, partida en curso (`match.ts`), selección, órdenes, teclas, ajustes guardados y medición.
- `src/render`: Three.js. No decide nada del juego. Las unidades, en `units/`.
- `src/worker`: hilos aparte, para mapas y rutas.
- `src/sim`: reglas y generación de mapas. Sin Three.js, React ni página. `simulation.ts` es la partida; `paths/`, los caminos.
- `src/data`: JSON con unidades, tropas, mapas, recursos, colores, cámara, teclas y calidad.

## Reglas

- **Misma semilla, mismo resultado.** En `src/sim` el azar sale de `createRng`, y nada de `Math.sin`, `Math.exp`, `**`, fechas ni relojes: cambian entre navegadores. Usa `src/sim/maths.ts`.
- **La partida solo cambia con `simulation.order`.** El dibujo y los menús la miran sin tocarla. Las rutas se recogen siempre dos pasos después de pedirlas, tarde lo que tarde el hilo.
- Recorre las unidades con `units.all`: el orden de bitECS depende de las altas y bajas anteriores. Los números se reutilizan, así que al retirar unidades hay que llamar a `selection.prune`.
- Si cambian a propósito los mapas que da cada semilla, actualiza las huellas con `npx vitest run -u` y dilo: los enlaces compartidos darán otro mapa.
- **Sombreadores solo en TSL**, con materiales `*NodeMaterial`. Ni `ShaderMaterial` ni GLSL.
- El color del terreno sale siempre de `ambientes.json`; de las texturas ajenas solo se usan relieve y brillo. El de cada bando sale de `bandos.json` y se aplica con la máscara guardada en los vértices.
- Recursos ajenos: solo CC0, anotados en `creditos.json` o `materiales.json`.
- Consulta la documentación actual de cada librería antes de usarla.
- Textos y comentarios en español sencillo; identificadores en inglés, salvo las claves de los JSON.
- El repositorio es público: ni nombres, ni correos, ni rutas personales.

## Movimiento de grupos

- Cuanto mayor es un grupo, más rodea para evitar los pasos estrechos (`JAM`, en `finder.ts`) y no deja a nadie parado en ellos.
- En un paso estrecho, las compañeras que se cruzan se atraviesan. A un rival no se le atraviesa nunca.
- Si varias llevan un rato atascadas, la que va delante no cede nada. Sin ese orden se encajan en la boca de los pasos y no sale ninguna.
- Dos compañeras se cambian el sitio solo si cada una ve el suyo nuevo. Sin eso, con un muro en medio, no paran nunca.
- Quien no cabe en su sitio, tras unos intentos, queda suelta (`Post.loose`): su sitio pasa a ser donde la dejen.

## Trampas de Three.js r188

- Los pases y la oclusión solo se calculan una vez por fotograma del motor. `View.render` llama a `renderer.updateFrame`; no dibujes por otro lado.
- `CSMShadowNode.dispose()` no libera los mapas de sombra. Usa `disposeShadows` de `view.ts` o se pierden unos 100 MB por mapa.
- `GPUTimer` entrega el resultado en el fotograma siguiente: llama a `updateFrame(0)` antes de esperarlo.
- Tras cambiar `near` o `far` hay que llamar a `csm.updateFrustums()`.
- Los tipos de TSL son estrictos: `src/render/tsl.ts` tiene ayudas para listas y colores. Usa `texture(t, uv, 0)` y `.mul(1 / n)` en vez de `.level(0)` y `.div(n)`.
- Las unidades dan sombra con una malla aparte, la más sencilla, en la capa `SHADOW_LAYER`. La cámara de la sombra necesita esa capa antes de crear `CSMShadowNode`.
- Las unidades no llevan normales: sin ese atributo las caras salen planas, que es lo que se busca.

## Rendimiento

Mide con `?medir` en la versión final antes y después de cada efecto, una medida detrás de otra, y apunta el resultado en `docs/RENDIMIENTO.md`. Listón en el equipo de medida: 180 imágenes por segundo, 500 unidades, 1080p, calidad media.

El contador de la pantalla solo vale con la ventana a la vista: minimizada, Windows la frena a entre 1 y 4 imágenes por segundo aunque el juego vaya bien. `?medir` no depende de eso.

## Publicar

Subir a `main` pasa las pruebas y publica en GitHub Pages (`.github/workflows/publicar.yml`). Comprueba después la dirección publicada, no solo que el proceso acabe bien.

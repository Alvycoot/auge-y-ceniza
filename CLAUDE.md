# Auge y Ceniza: guía de trabajo

Juego de estrategia en tiempo real para navegador. El diseño y las ocho fases están en `docs/DISENO.md`. **Hecha: fase 1.** Al acabar una fase se publica, se explica en español sencillo qué probar y se espera respuesta antes de seguir.

## Órdenes

| Orden | Para qué |
| --- | --- |
| `npm run dev` | Juego en `localhost:5173`; deja `engine` y `view` en la consola |
| `npm test` | Todas las pruebas (unos segundos) |
| `npm run lint` · `npm run build` | Revisión del código · tipos y versión final |
| `npm run preview` | Sirve la versión final en `/auge-y-ceniza/` |
| `npm run licencias` | Rehace los créditos; una prueba falla si no están al día |
| `npm run assets -- <carpeta vacía>` | Descarga y empaqueta texturas y modelos |

`tools/draw-maps.ts` y `tools/try-map.ts` dibujan mapas y buscan semillas problemáticas en cantidad.

## Partes

Cada parte solo usa las que tiene debajo; `tests/base.test.ts` lo vigila.

- `src/ui`: pantallas en React. Hablan con el juego a través de `Engine`.
- `src/app`: bucle, controles, ajustes guardados y medición.
- `src/render`: Three.js. No decide nada del juego.
- `src/worker`: hilos aparte.
- `src/sim`: reglas y generación de mapas. Sin Three.js, React ni página.
- `src/data`: JSON con mapas, recursos, colores, cámara, teclas y calidad.

## Reglas

- **Misma semilla, mismo resultado.** En `src/sim` el azar sale de `createRng`, y nada de `Math.sin`, `Math.exp`, `**`, fechas ni relojes: cambian entre navegadores. Usa `src/sim/maths.ts`.
- Si cambian a propósito los mapas que da cada semilla, actualiza las huellas con `npx vitest run -u` y dilo: los enlaces compartidos darán otro mapa.
- **Sombreadores solo en TSL**, con materiales `*NodeMaterial`. Ni `ShaderMaterial` ni GLSL.
- El color sale siempre de `ambientes.json`; de las texturas ajenas solo se usan relieve y brillo.
- Recursos ajenos: solo CC0, anotados en `creditos.json` o `materiales.json`.
- Consulta la documentación actual de cada librería antes de usarla.
- Textos y comentarios en español sencillo; identificadores en inglés, salvo las claves de los JSON.
- El repositorio es público: ni nombres, ni correos, ni rutas personales.

## Trampas de Three.js r188

- Los pases y la oclusión solo se calculan una vez por fotograma del motor. `View.render` llama a `renderer.updateFrame`; no dibujes por otro lado.
- `CSMShadowNode.dispose()` no libera los mapas de sombra. Usa `disposeShadows` de `view.ts` o se pierden unos 100 MB por mapa.
- `GPUTimer` entrega el resultado en el fotograma siguiente: llama a `updateFrame(0)` antes de esperarlo.
- Tras cambiar `near` o `far` hay que llamar a `csm.updateFrustums()`.
- Los tipos de TSL son estrictos: `src/render/tsl.ts` tiene ayudas para listas y colores.

## Rendimiento

Mide con `?medir` en la versión final antes y después de cada efecto, y apunta el resultado en `docs/RENDIMIENTO.md`. Listón en el equipo de medida: 180 imágenes por segundo, 500 unidades, 1080p, calidad media.

El contador de la pantalla solo vale con la ventana a la vista: minimizada, Windows la frena a entre 1 y 4 imágenes por segundo aunque el juego vaya bien. `?medir` no depende de eso.

## Publicar

Subir a `main` pasa las pruebas y publica en GitHub Pages (`.github/workflows/publicar.yml`). Comprueba después la dirección publicada, no solo que el proceso acabe bien.

# Auge y Ceniza: Low Poly Edition. Guía de trabajo

Juego de estrategia en tiempo real para navegador. El diseño está en `docs/DISENO.md`. **Las ocho fases están hechas.** Cada cambio grande se publica, se explica en español sencillo qué probar y se espera respuesta antes de seguir.

Es la primera de varias ediciones sobre la misma base, cada una con su estilo gráfico. Qué es de todas y qué es solo de esta lo dice «Ediciones», en `docs/DISENO.md`: al añadir algo, ponlo en su lado.

## Órdenes

| Orden | Para qué |
| --- | --- |
| `npm run dev` | Juego en `localhost:5173`; deja `engine` y `view` en la consola |
| `npm test` | Todas las pruebas (unos segundos) |
| `npm run lint` · `npm run build` | Revisión del código · tipos y versión final |
| `npm run preview` | Sirve la versión final en `/auge-y-ceniza/` |
| `npm run licencias` | Rehace los créditos; una prueba falla si no están al día |
| `npm run assets -- <carpeta vacía>` | Descarga y empaqueta texturas y modelos |
| `npm run unidades -- <carpeta vacía>` | Rehace `unidades.bin`: piezas de KayKit, caballo, catapulta y equipo propios, animaciones |
| `npm run retratos -- <carpeta de unidades>` | Dibuja a los personajes de la campaña con las piezas de las tropas |
| `npm run edificios -- <carpeta vacía>` | Rehace `edificios.bin`: piezas de KayKit y propias |
| `npm run musica [-- romanos …]` | Compone y graba las piezas de cada civilización: unos 45 segundos las tres |
| `npm run sonidos` | Fabrica los efectos de sonido, `sonidos.mp3` y `cortes.json`: unos diez segundos |

`tools/draw-maps.ts` y `tools/try-map.ts` dibujan mapas y buscan semillas problemáticas en cantidad. `node tools/try-marches.ts marcha`, `… revuelo` y `… fila` (cuatro puntos seguidos) juegan 24 mapas con 500 unidades y cuentan las que se atascan: pásalos al tocar `movement.ts`, `formation.ts`, `chains.ts` o `paths/`. `node tools/try-economy.ts` juega 24 partidas de 15 minutos con un jugador automático y dice en qué minuto llega a cada meta: pásalo al tocar `economy/` o los costes. Todos los fallos tienen que salir a 0; las pruebas normales no cubren tantos casos.

`node tools/try-battles.ts 1200 base` enfrenta ejércitos del mismo precio, y con `romanos`, `vikingos` o `egipcios`, a la unidad propia de cada uno: pásalo al tocar `unidades.json` o `combat/`. Con un solo presupuesto engaña: prueba también 2400 y 3600. Con pocas catapultas todo parecía bien, y muchas juntas ganaban a cualquiera. `node tools/try-matches.ts dificil-normal,normal-facil 4` juega partidas enteras entre rivales automáticos, unas veinte en veinte segundos: pásalo al tocar `ai/`, los costes o las armas. Cada dificultad tiene que ganar a la de debajo; entre iguales es normal que no acaben. Al tocar una civilización, `… civs 4 civ 24` enfrenta a todas: la parte de riqueza de cada una tiene que quedar entre el 47 % y el 53 %, y el resultado baila unos dos puntos según las semillas.

`node tools/try-missions.ts paso,vado facil,normal,dificil 6 detalle` juega misiones enteras, y `todas` las seis; cada dificultad la juega alguien de su nivel. Pásalo al tocar una misión, un arma o un coste. Fácil y normal se tienen que ganar casi siempre, y difícil, más de la mitad de las veces. Una persona tarda entre una vez y media y el doble.

`node tools/try-scouts.ts normal-nadie 3 5` dice cuánto mapa descubre a cada minuto quien explora solo, y `dificil-dificil 2 10`, si vuelve vivo: pásalos al tocar `explorers.ts`, `survey`, en `finder.ts`, o lo que corren, ven o alcanzan las tropas. Caídos y parado tienen que salir a cero, o casi.

`localhost:5173/?prueba=cuarteles`, `ficha`, `cadena`, `centro`, `explorador` o `torres` deja guardada, en «Continuar», una partida ya preparada para probar un cambio. Están en `src/app/trials.ts`, solo existen en desarrollo y conviene añadir una con cada cambio que quien juega tenga que probar.

Para probar a mano en la consola de `npm run dev`: `engine.stop()` congela el bucle, y `engine.match.advance(1 / 60)` seguido de `view.render(1 / 60)` avanza un fotograma. Para que se muevan también los paneles y lo que señala el cursor, añade `engine.commander.update()` y `engine.pulse(performance.now())`.

## Partes

Cada parte solo usa las que tiene debajo; `tests/base.test.ts` lo vigila.

- `src/ui`: pantallas en React. Hablan con el juego a través de `Engine`. `App.tsx` decide cuál toca y `texts.ts` escribe horas, fechas y resúmenes.
- `src/app`: bucle, partida en curso (`match.ts`), selección, órdenes, teclas, ajustes guardados y medición. `sides.ts` reparte civilizaciones y colores, `showcase.ts` es el pueblo de muestra, `scene.ts` el fondo del menú, `sheet.ts` las cifras de la ficha de una tropa o de un edificio que dispara, `work.ts` lo que hace y lleva cada aldeano, `route.ts` el camino de unas órdenes en fila, `campaign.ts` lo conseguido en la campaña, `talk.ts` los diálogos, `saves.ts` las partidas guardadas, `weather.ts` la hora y la niebla de cada momento, `music.ts` la música, `sounds.ts` lo que hace sonar un ruido y `soundscape.ts`, qué suena y cuándo.
- `src/render`: Three.js. No decide nada del juego. Las unidades, en `units/`; los edificios, en `buildings/`. Los efectos, cada uno en su archivo: `glow.ts` (resplandor), `units/contour.ts`, `water.ts` y `mirror.ts` (agua y reflejo), `mist.ts` (niebla de los valles), `daylight.ts` (sol y cielo) y `translucent.ts` (hojas).
- `src/worker`: hilos aparte, para mapas, rutas y fotos de las partidas.
- `src/sim`: reglas y generación de mapas. Sin Three.js, React ni página. `simulation.ts` es la partida; `chains.ts`, las órdenes en fila; `explorers.ts`, quien explora por su cuenta; `paths/`, los caminos; `economy/`, recursos, edificios, aldeanos y colas; `combat/`, armas y pelea; `civs.ts`, las ventajas de cada civilización; `sight.ts`, la niebla de guerra; `missions/`, los guiones de la campaña; `ai/`, el rival automático.
- `src/data`: JSON con el nombre del juego y su edición (`juego.json`), civilizaciones, unidades, tropas, edificios, edades, dificultades, mapas, recursos, colores, cámara, teclas y calidad, y en `misiones/`, la campaña.
- `tools`: lo que fabrica los recursos del juego y lo que juega solo para equilibrarlo. `units/` y `buildings/` modelan; `music/` compone, y `sounds/` fabrica los ruidos.

## Reglas

- **Misma semilla, mismo resultado.** En `src/sim` el azar sale de `createRng`, y nada de `Math.sin`, `Math.exp`, `**`, fechas ni relojes: cambian entre navegadores. Usa `src/sim/maths.ts`.
- **La partida solo cambia con `simulation.order`.** El dibujo y los menús la miran sin tocarla. Las rutas se recogen siempre dos pasos después de pedirlas, tarde lo que tarde el hilo.
- **El suelo solo se cambia con `Ground.change`**, que avisa también al hilo de rutas. Si se toca la rejilla por otro lado, las dos copias dejan de coincidir.
- Lo que se puede hacer o no lo dice la economía (`refusesBuilding`, `refusesTraining`, `refusesAdvance`, `site`). Los paneles preguntan ahí en vez de repetir las cuentas.
- Puede haber varios edificios elegidos a la vez, siempre iguales y terminados: `match.chosen` es una lista. Lo que se les pide pasa por `match`, que lo reparte de uno en uno y vuelve a mirar a quién le toca tras cada encargo.
- Recorre las unidades con `units.all`: el orden de bitECS depende de las altas y bajas anteriores. Los números se reutilizan enseguida: quien guarde alguno tiene que olvidarlo con el suceso `died`.
- Si cambian a propósito los mapas que da cada semilla, actualiza las huellas con `npx vitest run -u` y dilo: los enlaces compartidos darán otro mapa.
- **Sombreadores solo en TSL**, con materiales `*NodeMaterial`. Ni `ShaderMaterial` ni GLSL.
- El color del terreno sale siempre de `ambientes.json`; de las texturas ajenas solo se usan relieve y brillo. Los dos de cada bando los decide `resolveSides` y se aplican con la máscara guardada en los vértices.
- Recursos ajenos: solo CC0, anotados en `creditos.json` o `materiales.json`.
- Consulta la documentación actual de cada librería antes de usarla.
- Textos y comentarios en español sencillo; identificadores en inglés, salvo las claves de los JSON.
- El repositorio es público: ni nombres, ni correos, ni rutas personales.

## Pantallas

- Para pasar de una pantalla a otra se usa `travel`, en `App.tsx`: baja el telón, hace el cambio y lo sube. Cambiar de mapa sin él se ve a tirones.
- `engine.show` pone un mapa con su modo (`menu`, `mapa`, `bandos` o `jugar`) y `engine.resume` abre una partida guardada.
- En pausa, las órdenes se juntan. `match.me`, `match.queueOf` y `match.site` ya cuentan con ellas: los paneles preguntan ahí y no a la economía. `me` puede ser una copia, así que hay que pedirla en cada `usePulse` y no guardarla.
- Hay dos formas de parar el tiempo: `paused`, la de quien juega, que deja mirar y dar órdenes, y `held`, la del menú de pausa, que no deja nada. No las mezcles: al cerrar el menú tiene que quedar como estaba.
- El menú de pausa es un `<dialog>` y va fuera de `.partida`, para que lo de detrás no reciba teclas ni clics.

## Partidas guardadas

- Se guarda el estado entero, no las órdenes. Cada parte guarda y recupera lo suyo con `save` y `load`: si le añades algo que influya en lo que viene después, ponlo también ahí. `guardado.test.ts` compara paso a paso una partida recuperada con otra que no se paró, y falla si falta algo.
- Lo que se guarda tiene que poder copiarlo `structuredClone`: nada de funciones ni objetos con ellas detrás.
- `tests/juego/partida-0.6.bin` y `partida-0.9.bin` son partidas de versiones publicadas. Si `compatibilidad.test.ts` deja de abrir alguna, a quien juega le pasará lo mismo: rellena lo que falte al cargar o, si no hay manera, sube `FORMAT` en `saves.ts`, deja solo la última, borra su archivo y pasa la prueba, que crea otro. Al publicar una versión que guarde algo nuevo, añade la suya.
- Cambiar los mapas que da cada semilla también invalida las partidas de esos mapas: se comprueba con la huella.
- La foto solo sale si se pide justo después de dibujar. Encogerla en el hilo de la página da un tirón.

## Movimiento de grupos

- Cuanto mayor es un grupo, más rodea para evitar los pasos estrechos (`JAM`, en `finder.ts`) y no deja a nadie parado en ellos.
- En un paso estrecho, las compañeras que se cruzan se atraviesan. A un rival no se le atraviesa nunca.
- Si varias llevan un rato atascadas, la que va delante no cede nada. Sin ese orden se encajan en la boca de los pasos y no sale ninguna.
- Dos compañeras se cambian el sitio solo si cada una ve el suyo nuevo. Sin eso, con un muro en medio, no paran nunca.
- Quien no cabe en su sitio, tras unos intentos, queda suelta (`Post.loose`): su sitio pasa a ser donde la dejen.
- Una unidad que va sola y no avanza deja su carril (`beside`): junto a una roca de una casilla daba vueltas sin fin entre dos caminos iguales.

## Órdenes en fila

- Todo lo que se manda a una unidad pasa por `chains.ts`, también una orden suelta. Un grupo (`Squad`) hace una cosa (`doing`) y tiene otras detrás (`pending`). El rival y los guiones también mandan con `order`: si algo llama a `movement` o a `economy` por su cuenta, la lista cree que siguen a lo suyo.
- Una orden nueva necesita tres cosas: cómo se empieza (`start`), cuándo está cumplida (`finished`) y cuándo ya no tiene sentido (`stands`).
- Al llegar a un punto, el grupo se parte entre quien sigue y quien viene detrás, pero todos cuentan como el grupo entero (`crowd`). Sin eso, los rezagados elegían otro camino y acababan lejos.
- Los paneles y el dibujo preguntan a `squadsOf` y a `match.route`, que ya cuentan con las órdenes que esperan en pausa.

## Exploración automática

- La orden `explore` la llevan los exploradores de todos, también los del rival, y `explorers.ts` decide por ellos. Solo cuenta con lo que ha visto su bando: `sight.known`, `sight.seesAt` y lo que recuerda.
- Adónde ir lo busca el hilo de rutas (`survey`) en dos veces: primero, cómo salir del peligro; desde ahí, el mejor sitio. Buscándolo todo junto, cruzaba por delante de los arqueros para llegar antes.
- De un sitio solo se cuenta lo que se verá seguro al llegar: `SHORT` va con `NEAR`. Si no, se queda para siempre esperando a ver algo que desde ahí no alcanza.
- Lo que falta por ver en rincones sueltos no cuenta (`CRUMBS`). Con ello cruzaba el mapa por cuatro casillas y nunca daba el terreno por visto.
- No es ir a un sitio: en `match.route` va en `ways`, sin parada ni número, y corta la línea de la lista. Para saber cuántas órdenes hay, `count`.

## Economía

- Cada aldeano reserva su casilla de trabajo. Los que tienen trabajo se atraviesan siempre entre compañeros: si no, se taponan yendo y viniendo de la misma mina.
- Una obra no cierra el suelo hasta que llega el primer aldeano (`solid`). Entonces sale quien esté encima.
- Un hueco pequeño que se quedaría sin salida se cierra con el edificio (`pockets`). Si lo que se cierra es un paso de verdad, no se puede construir.
- Con qué empieza cada bando lo dicen `partida.json` y `settle`, en `simulation.ts`; en la campaña, el guion.
- Una tropa con `tope`, como el explorador, solo se entrena mientras haya menos de esas. `count` cuenta las vivas y las que están en cola; si una partida guardada no lo trae, se rehace al abrirla.
- Al terminar una obra, cada aldeano va a la siguiente que tenga cerca o encargada; si no hay, usa lo que ha levantado o vuelve a lo que hacía.

- Las medidas del centro urbano, el cultivo y el molino están pensadas para casar: seis casillas, tres y tres. `plotsAround` dice dónde van los cultivos, y una prueba comprueba que caben en cualquier base.
- Con el lado par no hay casilla en medio: dónde cae un edificio lo dicen `cornerOf` y, para el centro con el que se empieza, `seatOf`.
- Lo que mide un edificio que ya está puesto es `building.side`, no lo que diga `edificios.json`. En las partidas guardadas con la versión 0.8 los centros urbanos son de 5×5: siguen así, y `kitOf` los dibuja con el mismo modelo más pequeño.
- Un árbol puede formar parte de un muro: `Sides` sabe desde qué lado se llega a cada recurso. Sin eso, los aldeanos lo rodean y acaban al otro lado del mapa.

## Campaña

- Una misión es un JSON. Lo que se puede escribir en ella está explicado en `missions/mission.ts`, y `missions/script.ts` lo pone en marcha. El guion forma parte de la partida: se guarda con ella y con las mismas órdenes hace siempre lo mismo.
- Los sitios son casillas de un mapa concreto. Si cambian los mapas que da cada semilla, la `huella` deja de coincidir, falla una prueba y hay que volver a colocarlo todo.
- Una cantidad con tres valores es para fácil, normal y difícil. Una prueba vigila que al subir la dificultad no baje lo del enemigo ni suba lo de quien juega.
- Un texto tiene que ser verdad en las tres dificultades: nada de «dos torres» si en fácil hay una.
- El rival automático ni usa ni defiende lo que tiene nombre de grupo: eso lo lleva el guion. Sin esa regla, el ejército entero corre a cada puesto.
- Sin catapultas, una torre es un muro: acabó con diecisiete soldados. En una misión sin ellas, que no haya ninguna en medio del camino.
- Los diálogos no paran nunca la partida.
- Si cambian los nombres de los grupos o de los objetivos de una misión publicada, sube su `version`: las guardadas a medias ya no se podrán seguir, y la lista lo dirá.
- En una misión puede no haber centro urbano (`me.seated`) ni jugar todas las bases del mapa.

## Civilizaciones y colores

- Lo que puede y cómo es cada bando está en `player.traits`, ya calculado. No mires `UNIT_STATS` ni `BUILDINGS.entrena` para algo que dependa del bando: ahí están los valores de todos.
- Un texto de `ventajas` tiene que decir los mismos números que sus `efectos`: una prueba los compara.
- Un modelo propio se llama como el común y el nombre de la civilización detrás (`soldado_romanos`). Si no existe, se usa el común.
- Los materiales leen los colores de `TeamColors` en cada imagen: cambiar un color no rehace nada. Cambiar de civilización sí rehace el pueblo de muestra.
- Las cifras de la ficha (`sheet.ts`) también salen de `player.traits`. Una tropa con una cifra nueva la enseña sola si se añade ahí, con su frase y su dibujo en `SIGNS`. Las de un edificio las da `figuresOfBuilding`, y solo si tiene `arma`.
- «Fuerte contra» y «Débil ante» salen de las armas y las corazas (`matchups.ts`), y `ventajas.test.ts` lo comprueba con batallas. Si cambias un arma y falla, la ficha estaría mintiendo.

## Música y sonidos

- Las piezas están escritas nota a nota en `tools/music`, y los instrumentos salen de cuentas: nada de grabaciones ajenas. Un compás al que le falten o le sobren tiempos no se deja grabar.
- El navegador no deja sonar nada hasta el primer clic; `Music` y `Sounds` ya lo tienen en cuenta.
- Un sonido nuevo va en tres sitios con el mismo nombre: la receta en `tools/sounds/recipes.ts`, su volumen en `sonidos.json` y su corte en `cortes.json`, que lo escribe `npm run sonidos`. Una prueba los compara.
- Lo que pasa en el mapa se pide con `sounds.noise`, que cuenta la distancia y el lado y, de los iguales de un fotograma, solo deja el más fuerte. Los avisos y los clics van con `cue`, y desde `match.ts`, con `onCue`.
- El dibujo no sabe nada de sonidos: cuenta los golpes, tajos y disparos que enseña por `Listener`, en `view.ts`. Así cada ruido cae con su gesto.
- El MP3 empieza 25 ms tarde; los cortes ya lo llevan descontado. En Howler, primero `stereo`, luego `rate` y al final `volume`.

## Combate y niebla

- `simulation.events` cuenta lo que ha pasado en el paso: bajas, golpes, derrumbes, final. De ahí salen los avisos, el dibujo y lo que aprende el rival.
- Un objetivo (`Fight.foe`) es el número de una unidad, o el de un edificio en negativo.
- Un edificio mira a quién disparar cada cinco pasos (`WATCH`): su `cadencia` tiene que ser un número justo de cuartos de segundo. Con 1,6 disparaba en realidad cada 1,75. Una prueba lo vigila.
- Los golpes de un paso se aplican todos juntos al final. Si no, ganaría siempre el del número más bajo.
- Quien pelea de cerca ataca un edificio desde el centro de una casilla de alrededor, menos en las esquinas, donde se arrima (`lean`, en `findPlace`): desde ese centro, su golpe no llegaba a la pared y se quedaba parado.
- El dibujo y los paneles preguntan a `Lookout` qué se ve, nunca a la economía: los edificios rivales se enseñan como se vieron la última vez, aunque ya no existan.
- El rival decide con `sight.known` y `sight.seesAt`. Si mira la vida o el sitio de algo que no ve, hace trampas.
- Cuando un recurso se llena o se agota, los aldeanos pasan solos al de al lado, y puede ser de otro bando. El rival lo mira con `isForeign` antes de recoger o construir.
- `CIVIL` y `ARMED` no son lo mismo. El aldeano es civil, porque no sale a pelear por su cuenta, pero puede hacer daño si se lo mandan; la carreta y el explorador, ni eso.
- A quien ya ha llegado a donde iba no le repitas la orden. Con ochenta soldados, mandar otra vez a los que se iban parando hacía que se quitaran el puesto unos a otros, y el ataque no seguía nunca.
- La casa (`household.ts`) y el ejército (`warband.ts`) del rival piensan por turnos; sus órdenes pasan por `refusesBuilding` y `site` como las de cualquiera. A su explorador solo le manda explorar.

## Efectos gráficos

- Uno que se pueda quitar se apunta en cuatro sitios: `SWITCHES`, en `quality.ts`; los tres niveles de `calidad.json`; `EFFECTS`, en `GraphicsSettings.tsx`, y una medida «sin …» en `benchmark.ts`.
- Cada pase que vuelve a dibujar la escena cuesta de entrada entre 0,1 y 0,2 ms. Por eso el resplandor solo dibuja lo que arde (`GLOW_LAYER`) y no hace nada si no hay fuego a la vista, y el reflejo, si no hay agua. Un edificio que queda justo fuera de la imagen también se dibuja, por su sombra: sus llamas no cuentan.
- Las señales para quien juega, como los aros, los números de una ruta y las barras de vida, van en `SIGN_LAYER`: no se reflejan.
- Las casillas donde se coloca algo y el camino de las órdenes se dibujan dos veces: en `marks` y en `hidden`, que solo enseña lo que queda detrás de un edificio.
- El sol, el cielo y la bruma de `Daylight` son siempre los mismos objetos, y los sombreadores los leen con `uniform(objeto)`. Cámbialos por dentro, sin sustituirlos.
- La hora y la niebla salen de `weatherAt` con los segundos de partida: toda partida empieza al amanecer. La `niebla` de una misión solo se ve; quien tapa a los rivales es la niebla de guerra.
- El contorno compara la profundidad de cada punto con la de al lado, así que solo existe en los pases que se la dan al material (`Scenery`).

## Trampas de Three.js r188

- Los pases y la oclusión solo se calculan una vez por fotograma del motor. `View.render` llama a `renderer.updateFrame`; no dibujes por otro lado.
- `CSMShadowNode.dispose()` no libera los mapas de sombra. Usa `disposeShadows` de `view.ts` o se pierden unos 100 MB por mapa.
- `GPUTimer` entrega el resultado en el fotograma siguiente: llama a `updateFrame(0)` antes de esperarlo.
- Tras cambiar `near` o `far` hay que llamar a `csm.updateFrustums()`.
- Los tipos de TSL son estrictos: `src/render/tsl.ts` tiene ayudas para listas y colores. Usa `texture(t, uv, 0)` y `.mul(1 / n)` en vez de `.level(0)` y `.div(n)`.
- Las unidades dan sombra con una malla aparte, la más sencilla, en la capa `SHADOW_LAYER`. La cámara de la sombra necesita esa capa antes de crear `CSMShadowNode`.
- Lo que se recorta con `maskNode`, como las obras, va en la capa `CUT_LAYER`: el cálculo de los rincones no sabe de recortes y pintaría sombras en el aire. `allowOverride = false` no sirve para eso, porque rompe las sombras.
- Un número entero que llega interpolado al sombreador de píxeles puede quedarse corto por muy poco: súmale medio antes de compararlo.
- `Scatter` es para lo que se queda quieto y `Copies` para lo que cambia en cada imagen. Las herramientas y cargas de los aldeanos son piezas de quita y pon (`PARTS`) del mismo modelo.
- Un estandarte o un escudo va en su propio grupo (`emblem`, en `recipes.ts`): el simplificador se come las piezas sueltas y planas, y dejaba el palo sin tela.
- Las unidades no llevan normales: sin ese atributo las caras salen planas, que es lo que se busca.
- Sin WebGPU, `vertexIndex` se cuenta desde el vértice más bajo que use la malla: si ninguno de sus triángulos usa el 0, las figuras salen deformadas. Pruébalo con `?webgl` al tocar los modelos.
- `MeshSSSNodeMaterial` supone que se mira hacia la luz, y aquí el sol queda siempre detrás de la cámara. `letSunThrough` pone lo que falta.

## Rendimiento

Mide con `?medir` en la versión final antes y después de cada efecto, una medida detrás de otra; `?medir=lago` hace solo las que lleven esa palabra. Cierra las demás pestañas del juego, que se quedan con la mitad de la velocidad, y apunta el resultado en `docs/RENDIMIENTO.md`. Listón en el equipo de medida: 180 imágenes por segundo, 500 unidades, 1080p, calidad media.

El contador de la pantalla solo vale con la ventana a la vista: minimizada, Windows la frena a entre 1 y 4 imágenes por segundo aunque el juego vaya bien. `?medir` no depende de eso.

## Publicar

Subir a `main` pasa las pruebas y publica en GitHub Pages (`.github/workflows/publicar.yml`). Comprueba después la dirección publicada, no solo que el proceso acabe bien.

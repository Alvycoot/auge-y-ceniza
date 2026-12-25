# Diseño

**Auge y Ceniza: Low Poly Edition.** Juego de estrategia en tiempo real para navegador de PC. Se inspira en el género, pero el nombre, el arte, los textos y los sonidos son propios.

## Ediciones

Esta es la primera. Las siguientes usarán la misma base con otro estilo artístico y gráfico, así que las reglas no saben nada de cómo se dibujan.

| | Dónde está |
| --- | --- |
| **Base, igual en todas** | Reglas, mapas, rival automático y campaña: `src/sim` y casi todo `src/data`. Partida en curso, guardado y pantallas: `src/app` y `src/ui`. |
| **Propio de cada edición** | El dibujo: `src/render`. Los modelos, texturas y retratos, y lo que los fabrica: `public/assets`, `src/ui/retratos`, `tools/units` y `tools/buildings`. Los colores del paisaje, los pelajes y la calidad: `ambientes.json`, `pelajes.json`, `materiales.json` y `calidad.json`. |
| **El nombre** | `juego.json`: nombre, edición y clave. Con la clave guarda el navegador los ajustes y las partidas, y cada edición necesita la suya: en GitHub Pages, los juegos de una misma cuenta comparten sitio. |

## El juego

- **Recursos:** comida, madera, oro y piedra. Los aldeanos recolectan y construyen.
- **Edades:** tres, que desbloquean edificios y unidades.
- **Tropas:** infantería, arqueros, caballería y asedio, cada una con fortalezas y debilidades.
- **Mapa:** niebla de guerra y minimapa.
- **Explorador:** uno por bando. No pelea, pero nadie corre más ni ve más lejos.
- **Rival:** IA con tres dificultades.
- **Civilizaciones:** romanos, vikingos y egipcios. Cada una tiene una unidad única, dos ventajas, edificios y música propios.
- **Colores:** principal y secundario, de una paleta o a elección libre, con vista previa en 3D. Tiñen ropa, escudos, banderas, edificios y minimapa. Dos bandos no pueden llevar colores casi iguales.
- **Campaña:** seis misiones, del tutorial al asedio final, con defensa, escolta y conquista. Objetivos principales y secundarios, diálogos y eventos definidos en JSON. El progreso se guarda.

## Civilizaciones

Todas comparten recursos, edades y tropas básicas. Lo que las distingue está en `src/data/civilizaciones.json`; la unidad propia, en `unidades.json`.

| | Romanos | Vikingos | Egipcios |
| --- | --- | --- | --- |
| **Ventajas** | Construyen y reparan un 25 % más deprisa. A su infantería cada flecha le quita 1 punto menos. | Recogen la madera un 15 % más deprisa. Al derribar un edificio rival se llevan la mitad de lo que costó. | Sus cultivos dan un 10 % más. Sus arqueros disparan 1 casilla más lejos. |
| **Unidad propia** | Legionario: lento y duro, con un escudo que para casi todas las flechas. | Berserker: rápido y frágil; cada golpe alcanza a varios. | Carro de guerra: un arquero sobre ruedas. |
| **Edificios** | Columnas blancas, tejas y patios. | Madera, tejados muy inclinados y cabezas talladas. | Muros de adobe, pilonos, toldos y palmeras. |
| **Música** | «Paso de legión», una marcha. | «Remos en la niebla», grave y con coro. | «La crecida», una danza. |

- Las unidades propias salen en la Edad de la Fragua, del cuartel o del establo.
- El rival automático también las usa. Con `civs` se comprueba que ninguna civilización gane siempre a las demás: entre rivales iguales, cada una acaba con entre el 47 % y el 53 % de la riqueza.
- La música de la civilización de quien juega suena de fondo.

## Colores

- Cada bando lleva un color principal, el que lo identifica, y uno secundario para los detalles. Se eligen entre doce o con un selector libre, y se ven al momento sobre un pueblo de verdad.
- Dos principales no pueden parecerse. La distancia se mide como la nota el ojo (OKLab) y el mínimo está en `bandos.json`. En la lista salen tachados los que no se pueden usar.
- Cada civilización tiene sus colores de fábrica. Los que pone el juego se apartan de los que se eligen a mano.

## Economía

Se empieza con un centro urbano, cinco aldeanos, un explorador y unas pocas reservas. Los costes, tiempos y ritmos están en `src/data`: `edificios.json`, `unidades.json`, `edades.json`, `recursos.json` y `partida.json`.

| Edad | Edificios nuevos | Unidades nuevas |
| --- | --- | --- |
| Lumbre | Casa, almacén, molino, cultivo y cuartel | Aldeano, explorador y soldado |
| Fragua | Galería de tiro, establo y torre | Arquero, jinete y la unidad propia |
| Auge | Taller de asedio y más centros urbanos | Catapulta |

- **Recolectar.** Cada aldeano carga hasta diez y lo lleva al edificio más cercano que lo guarde: el centro urbano acepta de todo; el almacén, madera, oro y piedra; el molino, comida. Por eso conviene levantarlos junto a los recursos. Al agotarse uno, busca otro igual cerca.
- **Agotamiento.** Árboles, matas y minas se acaban y dejan el paso libre. Los cultivos no se agotan, pero en cada uno trabaja un solo aldeano.
- **Construir.** Se paga al colocar la obra. Varios aldeanos la acaban antes, aunque cada uno que se suma rinde algo menos. Al terminar vuelven a lo que hacían, o empiezan a usar lo que han levantado.
- **Dónde.** No se puede construir encima de nada, pegado a otro edificio, en cuesta ni cerrando un paso.
- **Medidas.** El centro urbano ocupa seis casillas por lado y un cultivo, tres. Por eso caben justos a su alrededor, sin huecos: dos por lado y uno en cada esquina, doce en total. Alrededor de un molino caben ocho. En toda base hay sitio llano para los doce desde el principio, y el rival también los pone así.
- **Población.** Casas y centros urbanos dan sitio, hasta 200 habitantes. La catapulta ocupa tres plazas.
- **Entrenar.** Hasta diez en cola por edificio, y se paga al pedir. Cancelar lo devuelve todo; derribar una obra devuelve lo que no se había gastado. Cada edificio tiene un punto de reunión, y si está sobre un recurso, los aldeanos nuevos van directos a él.
- **Explorador.** Solo se puede tener uno. Si cae, un aviso lo dice y el centro urbano entrena otro por 60 de comida en 20 segundos. No ocupa plaza de población.
- **Edades.** Se pasa desde el centro urbano, pagando comida y oro.

## Combate

| Tropa | Fuerte contra | Débil ante |
| --- | --- | --- |
| Soldado | Jinetes | Arqueros y legionarios |
| Jinete | Arqueros, catapultas y aldeanos | Soldados |
| Arquero | Soldados y berserkers | Jinetes |
| Catapulta | Edificios y grupos apretados | Jinetes y cualquiera que se le acerque |
| Legionario | Soldados y berserkers | Nadie en especial, pero es caro y lento |
| Berserker | Grupos apretados | Arqueros, legionarios y carros |
| Carro de guerra | Berserkers | Nadie en especial, pero aguanta poco |

- **Daño.** Cada arma tiene un daño, un alcance y una ventaja contra ciertas clases; las corazas restan un poco. A igual gasto gana quien lleva la ventaja, y un ejército variado gana a cualquiera de un solo tipo, también a uno grande de catapultas: no pueden disparar a quien ya tienen encima. Lo que promete la ficha de cada tropa se comprueba con batallas en las pruebas.
- **Órdenes.** Clic derecho sobre un rival lo ataca. Con «Avanzar atacando», el grupo va hacia un sitio y se para a pelear con lo que encuentre. Andando sin más, no se detiene por nadie. A un edificio lo rodean y le pegan por todos los lados, también desde las esquinas; quien no cabe espera detrás.
- **Por su cuenta.** Quien está quieto ataca a los que se acercan, acude si golpean a un compañero cercano y luego vuelve a su sitio. Los aldeanos solo pelean si se lo mandan.
- **Edificios.** Flechas y espadas les hacen poco; para derribarlos están las catapultas. Los dañados arden y los aldeanos los reparan. Las torres y el centro urbano disparan solos.
- **Explorador.** Corre a 5 casillas por segundo, cuando el jinete, el siguiente, va a 3,9, y ve a 18, cuando los demás ven entre 7 y 10. Así descubre una torre mucho antes de que lo alcance. No lleva armas: si se le señala a un rival, va a verlo de cerca. Cada pueblo tiene el suyo, con un estandarte de los colores de su bando para reconocerlo desde lejos.
- **Exploración automática.** El explorador puede recorrer el mapa él solo. Va a donde más terreno nuevo se vea por lo que cuesta llegar, mejor si queda cerca de casa y no le obliga a dar media vuelta. Rodea las torres, los centros urbanos y las tropas de otros en cuanto los ve; si le pegan y no se sabe quién, evita también ese sitio un rato. Cuando algo lo pone en peligro, sale por lo más corto, sin pasar por delante de quien le ataca, y sigue por otro lado. Al no quedar nada nuevo que se pueda ver sin arriesgarse, un aviso lo dice y él patrulla: va a lo que hace más que no se mira. Cuenta solo con lo que ha visto su bando, así que lo que esconde la niebla lo descubre al llegar.
- **Niebla de guerra.** Se ve lo que ven las propias unidades y edificios. Lo ya visitado queda en penumbra, con los edificios rivales tal como se vieron la última vez. El minimapa enseña lo mismo.
- **Final.** Quien se queda sin centros urbanos deja la partida con todo lo que tenga. Gana el último en pie.

## Rival automático

Juega con las mismas reglas que una persona: ve solo lo que ven los suyos, gasta lo que recoge y manda con las mismas órdenes. Lo único que sabe de antemano es dónde empieza cada bando. Las tres dificultades cambian lo bien que juega, sin regalarle recursos; se ajustan en `src/data/dificultades.json`.

Su explorador recorre el mapa con la misma exploración automática que tiene quien juega. Si lo pierde, minuto y medio después entrena otro.

| Dificultad | Cómo juega |
| --- | --- |
| Fácil | Crece despacio. Ataca pasado el minuto 13, con pocas tropas y sin mirar contra qué. |
| Normal | Ataca desde el minuto 10 más o menos. Elige tropas según las del contrario, se retira si va perdiendo y contraataca. |
| Difícil | Decide más a menudo, crece más, manda refuerzos y levanta un segundo centro urbano. |

## Campaña

«La Hueste Gris» es un ejército que recorre el río quemando lo que no puede gobernar. Lo manda el Tizón. Contra él se juntan los tres pueblos, cada uno con quien da consejo: Marcia, veterana de la legión; Haldor, capitán vikingo, y Nebet, maestra de obras.

| Misión | Pueblo | De qué va |
| --- | --- | --- |
| 1. La primera lumbre | Romanos | Aprender a mover la vista, recoger, construir, entrenar y defenderse. |
| 2. El vado | Romanos | Aguantar doce minutos los ataques a un pueblo, hasta que lleguen los vikingos. |
| 3. El paso del lobo | Vikingos | Reunir tres carretas y escoltarlas al otro lado de la sierra, sin pueblo y con la tropa contada. |
| 4. Los tres pozos | Egipcios | Liberar tres pueblos del desierto, que se unen con su gente y sus edificios, y conservarlos. |
| 5. Martillos en la niebla | Vikingos | Encontrar y derribar tres talleres antes de que terminen sus catapultas. |
| 6. La ciudad de ceniza | El que se quiera | Abrirse paso por la montaña y derribar la ciudad del Tizón. |

- **Objetivos.** Con los principales se gana. Los secundarios dan ayuda o quedan apuntados. Algunos aparecen a mitad de la misión. Un aro y el minimapa señalan dónde es cada uno, y al pulsarlo explica cómo se hace.
- **Diálogos.** No paran la partida: se pasan solos, con un clic o con Intro, y se puede repetir el último.
- **Dificultad.** Las tres de siempre. Cambian cuántos enemigos vienen, lo que se tiene al empezar, los plazos y lo bien que juega la Hueste donde tiene ciudad propia.
- **Progreso.** Cada misión se abre al ganar la anterior y las ganadas se pueden repetir. De cada una se recuerda la dificultad más alta, los secundarios y el mejor tiempo. Vive en el navegador, como las partidas, y una misión a medias se guarda igual que cualquier otra.
- **Explorador.** Lo hay en todas menos en la tercera, que no tiene pueblo y vive de las emboscadas. En la primera, Marcia explica para qué sirve y cómo ponerlo a explorar solo.
- **Cómo están hechas.** Cada una es un JSON de `src/data/misiones`: el mapa con su semilla, lo que hay al empezar, los objetivos, lo que va pasando y lo que dice cada cual. Qué se puede escribir en ellos está explicado en `src/sim/missions/mission.ts`.
- **Cómo se ajustan.** `tools/try-missions.ts` las juega solas de principio a fin con tres clases de jugador: quien empieza, en fácil; quien ya conoce el juego, en normal, y quien juega bien, en difícil. La fácil y la normal se tienen que ganar casi siempre; la difícil, más de la mitad de las veces.

## Controles

- Selección con clic y recuadro; doble clic, o Ctrl y clic, elige todas las unidades o todos los edificios de ese tipo que se vean, y mayúsculas añade o quita. Órdenes con clic derecho, también en el minimapa.
- El clic derecho hace lo que toque según lo que haya debajo: recoger, seguir una obra, cultivar, dejar la carga o andar. Con edificios elegidos, marca el punto de reunión de todos.
- Con mayúsculas, el clic derecho suma esa orden a las que ya tuvieran, y las cumplen una detrás de otra: ir a tres sitios, ir a dos y ponerse a recoger, derribar un edificio y luego otro. Vale para cualquier unidad, en el minimapa, con «Avanzar atacando», con las obras y en pausa. Una orden sin mayúsculas, o parar, borra la lista.
  - El camino de las elegidas se ve en el suelo y en el minimapa: un número en cada parada y unas cuentas que van de una a otra, en rojo donde se va a pelear. Cada parada conserva su número aunque se cumplan las de antes.
  - Un grupo va junto. En cada punto, el que llega espera unos segundos a los que vienen cerca; quien está lejos sigue la misma lista a su paso. Si no hay que esperar a nadie, doblan la esquina sin pararse.
  - Recoger no se acaba nunca, así que con otra orden detrás dura un viaje: el aldeano llena la carga, la deja y sigue con lo que toque. Si es lo último, se queda recogiendo.
  - Lo que ya no se puede cumplir se salta: un rival que ha caído, una obra que ha acabado otro.
  - Firefox abre siempre su propio menú con mayúsculas y clic derecho, y una página no lo puede evitar. En Chrome y Edge no pasa.
- Con el explorador elegido, un botón, o V, pone y quita la exploración automática. Por dónde piensa ir se ve en el suelo y en el minimapa, y la ficha dice qué hace: recorre el mapa, se aleja de un peligro, patrulla o espera. Cualquier otra orden la interrumpe. Con mayúsculas se suma a la lista; si detrás hay algo más, dura hasta que lo ha visto todo.
- Con varios edificios iguales elegidos, lo que se pide se reparte: cada encargo va al que antes acabaría lo que tiene en marcha. Cinco soldados en cinco cuarteles salen a la vez, uno de cada uno. Solo se eligen juntos edificios iguales y terminados, y derribar es siempre de uno en uno.
- Cada edificio tiene su tecla. Al colocarlo, mayúsculas permite poner varios seguidos. Lo que se coloca y el camino de las órdenes se adivinan a través de lo que los tape, como un templo. En una ventana estrecha, la lista de edificios se recoge mientras se busca dónde poner uno.
- En un edificio que entrena dos tropas, una tecla pide la de siempre y otra la segunda: la propia de la civilización o, en el centro urbano, el explorador.
- Cámara con WASD, los bordes de la pantalla y la rueda.
- Grupos con Ctrl+1 a Ctrl+9. Las demás teclas se pueden cambiar. Una misma tecla puede servir para una cosa con tropas y para otra con aldeanos o en un edificio.
- La ficha de lo elegido cabe en una franja: quién es, una barra corta con los puntos de vida que le quedan y los que tiene, y siete cifras (ataque, cadencia, alcance, armadura, armadura ante flechas, velocidad y visión). Ya cuentan las ventajas de su civilización, y las que mejora van en dorado. Al pasar el cursor por cada una se lee qué quiere decir. También sirve con un rival al que se vea.
- Los edificios que disparan, la torre y el centro urbano, enseñan las mismas cifras, propios o rivales. En vez de la velocidad llevan cuántas flechas lanzan de una vez, y el alcance se cuenta desde sus paredes. Si hay varios elegidos, son las de cada uno.
- De un aldeano se lee qué recoge, cuánto lleva y cuánto le cabe, elegido o con solo pasar el cursor por encima. De varios, la suma por recursos.
- Un aviso dice cuándo y dónde atacan, y con una tecla se va allí. La pausa deja mirar el mapa y dar órdenes, y cuenta cuántas esperan. Lo que se manda construir se queda dibujado en su sitio, y lo que cuesta se descuenta al momento: no se puede encargar más de lo que se puede pagar. Elegir una velocidad la quita.
- Un grupo anda al paso del más lento y forma al llegar: infantería delante, caballería, arqueros, asedio y, detrás, aldeanos.
- Ctrl+W cierra la pestaña en cualquier navegador. En pantalla completa, Chrome y Edge permiten evitarlo; por eso el juego la propone. Si la partida ya va avanzada, el navegador pregunta antes de cerrar y, en cualquier caso, queda guardada.
- Escape deja lo que se esté haciendo, paso a paso: lo que se está colocando, lo elegido y, si no queda nada, abre el menú de pausa. Dentro del menú, vuelve atrás.

## Pantallas

| Pantalla | Qué hay |
| --- | --- |
| Menú principal | De fondo, la cámara vuela por tres pueblos, uno de cada civilización. Continuar la última partida, partida rápida, campaña, cargar partida y ajustes. |
| Partida rápida | Dos pestañas: el mapa, con su vista previa, y los bandos, con civilización y colores sobre un pueblo de verdad. Abajo, la dificultad. Un enlace compartido abre aquí su mapa. |
| Campaña | La lista de misiones con lo conseguido en cada una, la dificultad y, sobre el sitio donde empieza, qué ha pasado y qué hay que hacer. |
| Partida | Reservas, reloj y velocidad, minimapa y lo que haya elegido. En una misión, también los objetivos y quien habla. Los ajustes se pueden abrir a un lado sin parar la partida. |
| Pausa | Seguir, guardar, cargar, ajustes, volver a empezar y salir. |
| Final | Victoria o derrota, las cuentas de cada bando y una gráfica con el ejército y los recursos de todos, minuto a minuto. En una misión, además, los objetivos y el paso a la siguiente. |
| Ajustes | Gráficos, sonido y controles. Son los mismos en el menú, en la pausa y durante la partida. |

## Sonido

Todo es original y sale de un programa, sin grabaciones ni instrumentos ajenos. La música son partituras escritas nota a nota (`tools/music`), y los ruidos, recetas (`tools/sounds`).

- **Qué se oye.** El trabajo de los aldeanos, los golpes, las flechas y las piedras, los árboles y los edificios que caen, el fuego, los pasos de la tropa, y un sonido para cada orden, aviso y final.
- **De fondo.** Cada paisaje tiene lo suyo: pájaros en el bosque, viento en el desierto y en la montaña, la orilla cerca del agua y grillos al amanecer.
- **Dónde.** Lo del mapa se oye más cuanto más cerca está la cámara, y por el lado en el que pasa. Lo que tapa la niebla de guerra no se oye.
- **En una batalla** no suena todo a la vez: de cada ruido hay un máximo, y entre dos iguales, un descanso. Cada uno tiene varias versiones, para que no canse.
- **Ajustes.** Música y efectos tienen cada uno su volumen. La música baja sola un momento cuando llega una edad nueva o se acaba la partida.

## Partidas guardadas

- **Solas.** La partida se guarda a los 30 segundos y luego cada minuto, al parar el juego, al salir al menú, al empezar otra, al pasar a otra ventana y al esconder o cerrar la pestaña. Hay sitio para cinco automáticas; la sexta borra la más antigua. Al acabar una partida se borra la suya.
- **A mano.** Desde el menú de pausa, todas las que se quiera.
- **Qué se guarda.** Todo: al abrirla sigue exactamente igual que si no se hubiera parado, también lo que estaba pensando el rival. Una prueba lo comprueba paso a paso. Se abre en pausa.
- **Dónde.** En el propio navegador (IndexedDB), no en internet. No pasan a otro navegador ni a otro equipo, y se pierden si se borran los datos de la página.
- **Con versiones nuevas del juego.** Se intenta que sigan valiendo. Si una fase cambia tanto que no se puede, la lista lo dice en vez de fallar al abrirla.

## Mapas

Un módulo independiente del dibujo los genera a partir de una semilla: con la misma semilla y los mismos ajustes sale siempre el mismo mapa.

- **Tipos:** llanura, bosque, desierto y paso de montaña.
- **Ajustes:** tamaño, jugadores, agua, bosques y riqueza de recursos.
- Altura y humedad salen de ruido simplex, siempre con azar de semilla.
- Los recursos se reparten de forma equilibrada entre las bases.
- Si alguna base queda incomunicada, el mapa se descarta y se genera otro.

## Aspecto

Pocos polígonos y colores propios. Modelos y texturas con licencia CC0, siempre anotada; lo que no existe en CC0 se modela por código.

**Desde la primera fase:** color de cine (ACES Filmic), sombras suaves en cascada, relieve y brillo en suelo, roca y muros, sombra en los rincones y ruido para que el terreno no se repita.

**Con el juego ya jugable, de uno en uno y en este orden:**

| Efecto | Qué se ve | Calidad |
| --- | --- | --- |
| 1. Resplandor | Un halo alrededor de las llamas y las antorchas, y de nada más. Hay fuego encendido en los centros urbanos, los cuarteles y las torres. | Media y alta |
| 2. Contorno | Una línea de luz fina en la cabeza y los hombros de cada unidad, con el tono de su bando. | Media y alta |
| 3. Agua | Más transparente de frente y más espejo de lado. | Todas |
| | La luz dibuja redes en el fondo. | Media y alta |
| | Árboles, edificios y tropas se reflejan en ella. | Alta |
| 4. Niebla de los valles | Tiene volumen: se posa en lo hondo, y los tejados y las copas asoman. No tapa a nadie, eso lo hace la niebla de guerra. | Alta |
| 5. Hojas | El sol atraviesa las copas, las matas y los cultivos, y tiñe su lado en sombra. De cerca se nota más. | Media y alta |

**La hora.** Cada partida empieza al amanecer, con el sol bajo, la luz dorada y niebla en los valles, y a los tres minutos y medio ya es de día. En la misión de los martillos la niebla no se levanta.

## Rendimiento

- Objetivo: 500 unidades a 60 imágenes por segundo en un PC de gama media.
- Calidad baja, media y alta; cada efecto se puede quitar por separado.
- El reflejo del agua y la niebla de los valles van a media resolución y solo en calidad alta.
- Se mide antes y después de cada efecto, con 500 unidades. Si la calidad media no llega, se simplifica. Los resultados están en [RENDIMIENTO.md](RENDIMIENTO.md).

## Técnica

TypeScript y Vite; Three.js con WebGPU y sombreadores TSL; bitECS para las unidades; rutas sobre rejilla (A* y campos de flujo para grupos) en un hilo aparte; React para menús e indicadores; Howler.js para el sonido; Vitest para las pruebas.

La simulación va separada del dibujo y a paso fijo: con la misma semilla y las mismas órdenes sale la misma partida, lo que deja la puerta abierta al multijugador. Civilizaciones, unidades, edificios y misiones se definen en JSON. Las unidades se dibujan en bloque, con las animaciones guardadas en texturas.

## Fases

Cada una terminó con las pruebas pasadas, el juego publicado y una lista de qué probar. Las ocho están hechas.

| Fase | Qué se puede hacer al acabarla |
| --- | --- |
| 1. Terreno y cámara | Crear mapas por semilla, compartirlos y recorrerlos. |
| 2. Unidades y movimiento | Seleccionar, mover y agrupar 500 unidades. |
| 3. Economía | Recolectar, construir y crecer. |
| 4. Combate e IA | Jugar una partida completa contra la máquina. |
| 5. Civilizaciones y colores | Elegir bando, colores y música. |
| 6. Menús | Usar todas las pantallas, guardar y cargar. |
| 7. Misiones | Jugar la campaña. |
| 8. Pulido | Ver los cinco efectos avanzados, oír lo que pasa y jugar con la dificultad ajustada. |

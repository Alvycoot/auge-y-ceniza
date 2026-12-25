# Rendimiento

El objetivo es mover 500 unidades a 60 imágenes por segundo en un PC de gama media, con calidad media.

La gráfica del equipo de medida rinde más o menos el doble que una de gama media, como la RTX 4060. Por eso aquí el listón es más alto: **180 imágenes por segundo con calidad media**. Así queda margen para otros equipos y para lo que falta por añadir.

## Cómo repetir la medida

Abre el juego con `?medir` al final de la dirección, cierra lo demás que use la gráfica y deja la ventana a la vista hasta que termine. Juega con 500 unidades elegidas que van y vienen sin parar, a 1920 × 1080 y sin el tope de la pantalla, y espera a que la gráfica termine cada tanda. Incluye la simulación, las animaciones, las sombras, los aros de selección y las barras de vida. Al final repite la medida con una base entera de 45 edificios, en plena batalla, con 250 unidades contra otras 250, y a la orilla de un lago.

Son 39 pruebas y tardan alrededor de minuto y medio. Con `?medir=efectos`, `?medir=lago` o cualquier otra palabra se hacen solo las que la lleven en el nombre.

Para comparar dos versiones hay que medirlas una detrás de otra: con el equipo ocupado, los resultados pueden bajar a la mitad.

## Ajustes de jugabilidad (25 de diciembre de 2026)

Se añaden los edificios elegidos en grupo, la ficha con las cifras, las órdenes en fila, el centro urbano de seis casillas por lado y el explorador, con su exploración automática.

Otra vez la ventana no estaba en primer plano y todo fue más o menos a la mitad de velocidad. Las dos versiones se midieron una detrás de otra, dos veces cada una.

**Antes y después, en un bosque mediano con calidad media y 500 unidades elegidas:**

| Versión | Cámara de juego | Lejos | Cerca |
| --- | ---: | ---: | ---: |
| Fase 8 | 244 y 228 | 240 y 221 | 240 y 233 |
| **Con los ajustes** | **239 y 231** | **236 y 226** | **231 y 237** |
| Fase 8, batalla de 250 contra 250 | 201 y 194 | 193 y 187 | 193 y 186 |
| **Con los ajustes, batalla de 250 contra 250** | **193 y 190** | **184 y 187** | **188 y 190** |
| Fase 8, con una base entera | 193 y 192 | 185 y 188 | 198 y 202 |
| **Con los ajustes, con una base entera** | **205 y 185** | **191 y 180** | **206 y 191** |

No hay una diferencia que se pueda medir, y hasta en estas condiciones la calidad media llega al listón en lo más cargado. En calidad baja, entre 473 y 521; en alta, entre 163 y 202.

**El resplandor de más.** A la orilla del lago se perdía un 14 %. El centro urbano, que ahora es más grande, quedaba fuera de la imagen, pero se dibujaba por si su sombra llegaba dentro, y sus antorchas encendían el resplandor para nada. Ahora solo se calcula si alguna llama sale en la imagen, y la diferencia se queda en un 3 %.

**Buscar caminos.** Casi la mitad del tiempo se iba en preparar lo que cuesta pisar cada casilla. Ahora eso no llega a una décima, y el camino de un grupo en un mapa grande baja de 5 ms a 2,5, en el hilo de rutas.

**Exploración automática.** Decidir adónde va un explorador cuesta unos 2 ms en un mapa pequeño, 2,5 en uno mediano y 6,5 en uno grande, también en el hilo de rutas, y se pregunta unas nueve veces por minuto. A la partida le suma entre 0,01 y 0,025 ms por paso.

## Fase 8: pulido (24 de diciembre de 2026)

Se añaden los cinco efectos gráficos avanzados, uno a uno, el amanecer y los sonidos.

Como en las fases 6 y 7, la ventana no estaba en primer plano y todo fue más o menos a la mitad de velocidad. Las dos versiones se midieron una detrás de otra, dos veces cada una.

**Antes y después, en un bosque mediano con calidad media y 500 unidades elegidas:**

| Versión | Cámara de juego | Lejos | Cerca |
| --- | ---: | ---: | ---: |
| Fase 7 | 287 y 282 | 287 y 271 | 293 y 281 |
| **Fase 8** | **237 y 234** | **231 y 233** | **231 y 229** |
| Fase 7, batalla de 250 contra 250 | 236 y 232 | 222 y 230 | 217 y 223 |
| **Fase 8, batalla de 250 contra 250** | **183 y 188** | **181 y 178** | **179 y 176** |
| Fase 7, con una base entera | 225 y 228 | 214 y 220 | 229 y 229 |
| **Fase 8, con una base entera** | **197 y 186** | **184 y 172** | **189 y 194** |

Todo junto cuesta unos 0,7 ms por imagen, y uno en plena batalla. Incluso a media velocidad, la calidad media ronda el listón en lo más cargado y lo pasa en lo demás. No ha hecho falta simplificar nada.

**Imágenes por segundo en cada calidad:**

| Calidad | Cámara de juego | Lejos | Cerca |
| --- | ---: | ---: | ---: |
| Baja | 495 y 496 | 525 y 494 | 527 y 505 |
| **Media** | **237 y 234** | **231 y 233** | **231 y 229** |
| Alta | 167 y 164 | 161 y 163 | 202 y 205 |

**Cada efecto.** Milisegundos por imagen que se ganan al quitarlo:

| Efecto | Calidad | Coste |
| --- | --- | ---: |
| Resplandor, con fuego a la vista | Media y alta | 0,4 |
| Contorno de las unidades | Media y alta | 0,2 |
| Luces en el fondo del agua, a la orilla de un lago | Media y alta | 0,2 |
| Reflejo, a la orilla de un lago | Alta | 0,5 a 1,1 |
| Niebla de los valles | Alta | Hasta 0,5 |
| Luz a través de las hojas | Media y alta | No se nota |

**Lo que se descartó o se cambió al medir:**

- El resplandor empezó con el nodo oficial de Three.js, que hace doce pases, y la calidad media bajaba a 194. El de ahora hace tres, pequeños, y ninguno si no hay fuego a la vista.
- El contorno aprovecha un pase que ya se hacía para la sombra de los rincones.
- El agua iba en trozos de 16 casillas y desde lejos eran unos 30 envíos más a la gráfica. En una sola pieza, los mapas grandes subieron de unas 187 imágenes a unas 206. El reflejo solo se calcula si el encuadre coge la parte mojada del mapa.

**Los sonidos** no entran en estas medidas. En una batalla de 125 contra 125, con 34 sonidos por segundo, ocupan 0,14 ms por imagen de media y 1 ms en la peor. Del mapa nunca suenan más de 18 a la vez.

## Fase 7: la campaña (24 de diciembre de 2026)

Se añaden las seis misiones: sus guiones, los objetivos con su aro en el suelo, los diálogos y un modelo nuevo, la carreta.

Como en la fase 6, la ventana no estaba en primer plano y todo fue más o menos a la mitad de velocidad. Las dos versiones se midieron por turnos, dos veces cada una.

**Antes y después, en un bosque mediano con calidad media y 500 unidades elegidas:**

| Versión | Cámara de juego | Lejos | Cerca |
| --- | ---: | ---: | ---: |
| Fase 6 | 273 y 266 | 259 y 260 | 261 y 261 |
| **Fase 7** | **262 y 267** | **257 y 260** | **259 y 261** |
| Fase 6, batalla de 250 contra 250 | 212 y 207 | 206 y 201 | 203 y 190 |
| **Fase 7, batalla de 250 contra 250** | **211 y 214** | **205 y 202** | **193 y 198** |
| Fase 6, con una base entera | 216 y 217 | 199 y 205 | 209 y 212 |
| **Fase 7, con una base entera** | **210 y 209** | **196 y 196** | **207 y 212** |

No hay una diferencia que se pueda medir. En calidad baja, entre 491 y 542; en alta, entre 219 y 239.

**Los guiones.** El de una misión gasta entre 0,002 y 0,006 ms de media en cada paso de la partida, con algún pico de 1,5 ms cuando hace aparecer tropas. En las partidas normales no hay guion, y cada paso cuesta lo mismo que en la fase 6.

## Fase 6: menús y partidas guardadas (24 de diciembre de 2026)

Se añaden el menú principal con su escena 3D, la pausa, las pantallas de final y las partidas guardadas.

Otra vez la ventana no estaba en primer plano y todo fue más o menos a la mitad de velocidad, también la fase 5. Las dos versiones se midieron por turnos, dos veces cada una.

**Antes y después, en un bosque mediano con calidad media y 500 unidades elegidas:**

| Versión | Cámara de juego | Lejos | Cerca |
| --- | ---: | ---: | ---: |
| Fase 5 | 275 y 267 | 269 y 259 | 266 y 273 |
| **Fase 6** | **259 y 270** | **247 y 265** | **262 y 269** |
| Fase 5, batalla de 250 contra 250 | 210 y 220 | 204 y 199 | 193 y 204 |
| **Fase 6, batalla de 250 contra 250** | **213 y 214** | **204 y 201** | **194 y 196** |
| Fase 5, con una base entera | 217 y 204 | 199 y 198 | 215 y 206 |
| **Fase 6, con una base entera** | **205 y 216** | **196 y 193** | **201 y 209** |

Entre las dos no hay una diferencia que se pueda medir, y hasta en estas condiciones se queda por encima del listón.

**Imágenes por segundo en cada calidad:**

| Calidad | Cámara de juego | Lejos | Cerca |
| --- | ---: | ---: | ---: |
| Baja | 521 y 482 | 472 y 470 | 526 y 505 |
| **Media** | **259 y 270** | **247 y 265** | **262 y 269** |
| Alta | 235 y 234 | 219 y 232 | 234 y 227 |

**El menú.** La escena de fondo, con tres pueblos, va al tope de la pantalla del equipo de medida: 240 imágenes por segundo.

**La simulación.** Tres partidas de veinte minutos entre rivales automáticos acaban exactamente igual que con la fase 5 y cada paso cuesta lo mismo, unos 0,24 ms de media.

**Guardar.** En un mapa grande con cuatro bandos y 189 habitantes, guardar la partida ocupa el hilo del juego unos 3 ms. Al principio eran 28: casi todo se iba en encoger y comprimir la foto, que ahora se hace en un hilo aparte. En veinte guardados seguidos, la imagen más lenta tardó 21 ms. Una partida ocupa entre 0,1 y 2,2 MB y se abre en menos de 50 ms, sin contar el mapa.

## Fase 5: civilizaciones y colores (24 de diciembre de 2026)

Se añaden la ropa y los edificios de tres civilizaciones, dos colores por bando, tres unidades nuevas y la música.

**Antes y después, en un bosque mediano con calidad media y 500 unidades elegidas. Las dos versiones se midieron por turnos, con la ventana a la vista: tres veces la fase 4 y dos la 5.**

| Versión | Cámara de juego | Lejos | Cerca |
| --- | ---: | ---: | ---: |
| Fase 4 | 518, 552 y 510 | 482, 482 y 476 | 502, 514 y 489 |
| **Fase 5** | **620 y 637** | **495 y 499** | **610 y 657** |
| Fase 4, batalla de 250 contra 250 | 498, 463 y 458 | 472, 446 y 468 | 461, 442 y 459 |
| **Fase 5, batalla de 250 contra 250** | **478 y 518** | **459 y 461** | **416 y 492** |
| Fase 4, con una base entera | 440, 429 y 470 | 447, 397 y 370 | 436, 430 y 434 |
| **Fase 5, con una base entera** | **493 y 522** | **449 y 467** | **496 y 521** |

No se ha perdido velocidad. Las dos dibujan casi los mismos triángulos: 3,8 millones con la cámara de juego. Cada civilización tiene sus propios modelos, así que una batalla necesita 16 tandas de dibujo más, y apenas se nota.

**Imágenes por segundo en cada calidad:**

| Calidad | Cámara de juego | Lejos | Cerca |
| --- | ---: | ---: | ---: |
| Baja | 1.021 y 1.127 | 964 y 1.053 | 1.084 y 1.151 |
| **Media** | **620 y 637** | **495 y 499** | **610 y 657** |
| Alta | 515 y 526 | 425 y 424 | 548 y 557 |

**Mapas grandes vistos desde lejos, en calidad media:**

| Llanura | Bosque | Desierto | Paso de montaña |
| ---: | ---: | ---: | ---: |
| 519 y 553 | 460 y 454 | 546 y 517 | 543 y 533 |

**La simulación** cuesta lo mismo: entre 0,82 y 0,90 ms por paso con las 500 en marcha o peleando.

**La descarga.** Cada pieza de música pesa unos 2,5 MB. Solo se baja la de la civilización elegida, y va sonando mientras llega.

## Fase 4: combate y rival (24 de diciembre de 2026)

Se añaden la niebla de guerra, los ataques, las flechas y piedras, el polvo y las chispas, los edificios que arden y se derrumban, y las barras de vida.

**Antes y después, en un bosque mediano con calidad media y 500 unidades elegidas. Las dos versiones se midieron por turnos, dos veces cada una, con la ventana a la vista:**

| Versión | Cámara de juego | Lejos | Cerca | Sin unidades |
| --- | ---: | ---: | ---: | ---: |
| Fase 3 | 595 y 637 | 517 y 505 | 604 y 602 | 828 y 832 |
| **Fase 4** | **536 y 539** | **492 y 494** | **533 y 561** | **822 y 812** |
| Fase 4, batalla de 250 contra 250 | 508 y 444 | 470 y 467 | 451 y 470 | |
| Fase 3, con una base entera | 534 y 532 | 440 y 473 | 443 y 477 | |
| Fase 4, con una base entera | 456 y 431 | 419 y 423 | 414 y 414 | |

Lo nuevo cuesta unos 0,25 ms por imagen, casi todo de procesador: actualizar la niebla y colocar 500 barras de vida. Sigue muy por encima del listón.

**Imágenes por segundo en cada calidad:**

| Calidad | Cámara de juego | Lejos | Cerca |
| --- | ---: | ---: | ---: |
| Baja | 1.060 y 1.050 | 1.006 y 982 | 1.101 y 1.060 |
| **Media** | **536 y 539** | **492 y 494** | **533 y 561** |
| Alta | 475 y 486 | 410 y 416 | 442 y 394 |

**Mapas grandes vistos desde lejos, en calidad media:**

| Llanura | Bosque | Desierto | Paso de montaña |
| ---: | ---: | ---: | ---: |
| 512 y 480 | 457 y 455 | 493 y 501 | 462 y 469 |

**La simulación.** Cada paso cuesta 0,86 ms con las 500 en marcha y 0,80 ms con todas peleando. Hay veinte por segundo, así que es menos del 2 % del tiempo. En una partida de media hora entre tres rivales automáticos, ningún paso pasó de 4 ms.

## Fase 3: economía (24 de diciembre de 2026)

Se añaden edificios, obras, cultivos, aldeanos que trabajan y árboles que caen al talarlos.

Esta vez la ventana no estaba a la vista y todo fue más lento, también la versión anterior: sus cifras son más o menos la mitad que las que dio en su día. Para comparar sirve igual, porque las dos se midieron por turnos y dos veces, en las mismas condiciones.

**Antes y después, en un bosque mediano con calidad media y 500 unidades. En cada casilla, las dos medidas:**

| Versión | Cámara de juego | Lejos | Cerca | Sin unidades |
| --- | ---: | ---: | ---: | ---: |
| Fase 2 | 264 y 276 | 250 y 267 | 254 y 261 | 425 y 460 |
| **Fase 3** | **279 y 254** | **271 y 252** | **267 y 238** | **467 y 513** |
| Fase 3 con una base entera | 225 y 217 | 215 y 201 | 217 y 197 | |

Entre las dos versiones no hay una diferencia que se pueda medir. La base entera tiene 45 edificios, cuatro de ellos en obras, y a sus aldeanos trabajando mientras el ejército va y viene: cuesta entre 0,7 y 1 ms por imagen y sigue por encima del listón, incluso en estas condiciones.

**Imágenes por segundo en cada calidad:**

| Calidad | Cámara de juego | Lejos | Cerca |
| --- | ---: | ---: | ---: |
| Baja | 681 y 725 | 675 y 681 | 773 y 652 |
| **Media** | **279 y 254** | **271 y 252** | **267 y 238** |
| Alta | 239 y 217 | 227 y 208 | 223 y 199 |

**Mapas grandes vistos desde lejos, en calidad media:**

| Llanura | Bosque | Desierto | Paso de montaña |
| ---: | ---: | ---: | ---: |
| 272 y 253 | 253 y 239 | 267 y 255 | 258 y 244 |

Lo que más cuesta siguen siendo las sombras y la sombra en los rincones: al quitar una de las dos se pasa de unas 270 imágenes por segundo a unas 420.

**La simulación.** En una partida normal de 15 minutos, con hasta 75 habitantes, cada paso gasta unos 0,12 ms. Con 500 unidades en marcha son entre 1,4 y 1,8 ms, igual que la fase 2 en estas condiciones: menos del 4 % del tiempo.

## Fase 2: unidades y movimiento (24 de diciembre de 2026)

Las 500 figuras de la fase 1 andaban en el sitio. Ahora son unidades de verdad: buscan camino, se esquivan, forman y cambian de paso según la velocidad.

**Antes y después, medidas seguidas en un bosque mediano con calidad media:**

| Versión | Cámara de juego | Lejos | Cerca | Sin unidades |
| --- | ---: | ---: | ---: | ---: |
| Fase 1, 500 figuras | 690 | 525 | 805 | 829 |
| **Fase 2, 500 unidades** | **607** | **501** | **549** | **829** |

Las 500 unidades cuestan 0,47 ms por imagen; las figuras costaban 0,24.

**Imágenes por segundo en cada calidad:**

| Calidad | Cámara de juego | Lejos | Cerca |
| --- | ---: | ---: | ---: |
| Baja | 1.356 | 1.124 | 1.468 |
| **Media** | **607** | **501** | **549** |
| Alta | 512 | 425 | 487 |

**Según el número de unidades, en calidad media con la cámara de juego:**

| Ninguna | 100 | 250 | 500 | 1.000 |
| ---: | ---: | ---: | ---: | ---: |
| 829 | 725 | 699 | 595 | 580 |

**Mapas grandes vistos desde lejos, en calidad media:**

| Llanura | Bosque | Desierto | Paso de montaña |
| ---: | ---: | ---: | ---: |
| 607 | 473 | 613 | 634 |

La simulación gasta entre 0,6 y 0,8 ms en cada paso con las 500 en marcha y da 20 pasos por segundo: menos del 2 % del tiempo.

El peor caso va a 473, muy por encima del listón. En otra medida, con el equipo ocupado, la calidad media bajó a entre 237 y 314 imágenes por segundo y también lo superó.

**Arreglo de los atascos.** Después se cambió la forma de moverse en grupo por los pasos estrechos. Tres medidas seguidas, en calidad media, no muestran diferencia:

| Versión | Cámara de juego | Lejos | Cerca |
| --- | ---: | ---: | ---: |
| Con el arreglo | 541 | 503 | 553 |
| Sin el arreglo | 576 | 513 | 559 |
| Con el arreglo, otra vez | 635 | 508 | 606 |

**Lo que más ha ayudado:**

- Tres niveles de detalle por unidad, elegidos por su tamaño en pantalla, y sombras hechas siempre con el más sencillo.
- Los datos de todas las copias viajan juntos a la gráfica, en una sola lista por tipo.
- La lista de unidades elegidas se ordena al cambiar la selección y no en cada imagen.

## Fase 1: terreno y cámara (24 de diciembre de 2026)

Todavía no hay unidades de verdad: las 500 son figuras sencillas que andan en el sitio y proyectan sombra.

**Imágenes por segundo en un bosque mediano:**

| Calidad | Cámara de juego | Lejos | Cerca |
| --- | ---: | ---: | ---: |
| Baja | 1.486 | 1.103 | 1.897 |
| **Media** | **698** | **515** | **770** |
| Alta | 556 | 439 | 645 |

**Lo que cuesta cada efecto en calidad media, con la cámara de juego.** Con todo puesto, cada imagen tarda 1,48 ms (675 por segundo).

| Al quitar… | Imágenes por segundo | Ahorro por imagen |
| --- | ---: | ---: |
| Sombras | 952 | 0,43 ms |
| Sombra en los rincones | 914 | 0,39 ms |
| Las 500 figuras | 795 | 0,22 ms |
| Bordes suavizados | 786 | 0,21 ms |
| Relieve y brillo | 708 | 0,07 ms |
| Hierba y flores | 703 | 0,06 ms |

**Mapas grandes vistos desde lejos, en calidad media:**

| Llanura | Bosque | Desierto | Paso de montaña |
| ---: | ---: | ---: | ---: |
| 634 | 476 | 763 | 770 |

El peor caso, el bosque grande visto desde lejos, va a 476: muy por encima del listón. Al repetir la medida en la versión publicada, con el equipo ocupado en otras cosas, la calidad media dio entre 383 y 804.

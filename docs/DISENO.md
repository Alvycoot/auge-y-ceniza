# Diseño

Juego de estrategia en tiempo real para navegador de PC. Se inspira en el género, pero el nombre, el arte, los textos y los sonidos son propios.

## El juego

- **Recursos:** comida, madera, oro y piedra. Los aldeanos recolectan y construyen.
- **Edades:** tres, que desbloquean edificios y unidades.
- **Tropas:** infantería, arqueros, caballería y asedio, cada una con fortalezas y debilidades.
- **Mapa:** niebla de guerra y minimapa.
- **Rival:** IA con tres dificultades.
- **Civilizaciones:** romanos, vikingos y egipcios. Cada una tiene una unidad única, dos bonificaciones, edificios y música propios.
- **Colores:** principal y secundario, de una paleta o a elección libre, con vista previa en 3D. Tiñen ropa, escudos, banderas, edificios y minimapa. Dos bandos no pueden llevar colores casi iguales.
- **Campaña:** seis misiones, del tutorial al asedio final, con defensa, escolta y conquista. Objetivos principales y secundarios, diálogos y eventos definidos en JSON. El progreso se guarda.

## Economía

Se empieza con un centro urbano, cinco aldeanos y unas pocas reservas. Los costes, tiempos y ritmos están en `src/data`: `edificios.json`, `unidades.json`, `edades.json`, `recursos.json` y `partida.json`.

| Edad | Edificios nuevos | Unidades nuevas |
| --- | --- | --- |
| Lumbre | Casa, almacén, molino, cultivo y cuartel | Aldeano y soldado |
| Fragua | Galería de tiro y establo | Arquero y jinete |
| Auge | Taller de asedio y más centros urbanos | Catapulta |

- **Recolectar.** Cada aldeano carga hasta diez y lo lleva al edificio más cercano que lo guarde: el centro urbano acepta de todo; el almacén, madera, oro y piedra; el molino, comida. Por eso conviene levantarlos junto a los recursos. Al agotarse uno, busca otro igual cerca.
- **Agotamiento.** Árboles, matas y minas se acaban y dejan el paso libre. Los cultivos no se agotan, pero en cada uno trabaja un solo aldeano.
- **Construir.** Se paga al colocar la obra. Varios aldeanos la acaban antes, aunque cada uno que se suma rinde algo menos. Al terminar vuelven a lo que hacían, o empiezan a usar lo que han levantado.
- **Dónde.** No se puede construir encima de nada, pegado a otro edificio, en cuesta ni cerrando un paso.
- **Población.** Casas y centros urbanos dan sitio, hasta 200 habitantes. La catapulta ocupa tres plazas.
- **Entrenar.** Hasta diez en cola por edificio, y se paga al pedir. Cancelar lo devuelve todo; derribar una obra devuelve lo que no se había gastado. Cada edificio tiene un punto de reunión, y si está sobre un recurso, los aldeanos nuevos van directos a él.
- **Edades.** Se pasa desde el centro urbano, pagando comida y oro.

## Controles

- Selección con clic y recuadro; doble clic elige a todas las de ese tipo que se vean y mayúsculas añade o quita. Órdenes con clic derecho, también en el minimapa.
- El clic derecho hace lo que toque según lo que haya debajo: recoger, seguir una obra, cultivar, dejar la carga o andar. Con un edificio elegido, marca su punto de reunión.
- Cada edificio tiene su tecla. Al colocarlo, mayúsculas permite poner varios seguidos.
- Cámara con WASD, los bordes de la pantalla y la rueda.
- Grupos con Ctrl+1 a Ctrl+9. Las demás teclas se pueden cambiar.
- Un grupo anda al paso del más lento y forma al llegar: infantería delante, caballería, arqueros, asedio y, detrás, aldeanos.
- Ctrl+W cierra la pestaña en cualquier navegador. En pantalla completa, Chrome y Edge permiten evitarlo; por eso el juego la propone. Además habrá guardado automático y aviso antes de salir.

## Pantallas

Menú principal con escena 3D de fondo, partida rápida (mapa, civilización, color y dificultad), campaña, ajustes (gráficos, audio y controles), pausa, victoria y derrota, y guardar y cargar.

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

1. Resplandor solo en fuego y antorchas.
2. Contorno de luz para distinguir las unidades.
3. Agua con reflejos y destellos en el fondo.
4. Niebla volumétrica en valles y amaneceres, distinta de la niebla de guerra.
5. Luz que atraviesa hojas y primeros planos.

## Rendimiento

- Objetivo: 500 unidades a 60 imágenes por segundo en un PC de gama media.
- Calidad baja, media y alta; cada efecto se puede quitar por separado.
- El reflejo del agua y la niebla volumétrica van a media resolución y solo en calidad alta.
- Se mide antes y después de cada efecto, con 500 unidades. Si la calidad media no llega, se simplifica.

## Técnica

TypeScript y Vite; Three.js con WebGPU y sombreadores TSL; bitECS para las unidades; rutas sobre rejilla (A* y campos de flujo para grupos) en un hilo aparte; React para menús e indicadores; Howler.js para el sonido; Vitest para las pruebas.

La simulación va separada del dibujo y a paso fijo: con la misma semilla y las mismas órdenes sale la misma partida, lo que deja la puerta abierta al multijugador. Civilizaciones, unidades, edificios y misiones se definen en JSON. Las unidades se dibujan en bloque, con las animaciones guardadas en texturas.

## Fases

Cada fase termina con las pruebas pasadas, el juego publicado y una lista de qué probar.

| Fase | Qué se puede hacer al acabarla |
| --- | --- |
| 1. Terreno y cámara | Crear mapas por semilla, compartirlos y recorrerlos. |
| 2. Unidades y movimiento | Seleccionar, mover y agrupar 500 unidades. |
| 3. Economía | Recolectar, construir y crecer. |
| 4. Combate e IA | Jugar una partida completa contra la máquina. |
| 5. Civilizaciones y colores | Elegir bando, colores y música. |
| 6. Menús | Usar todas las pantallas, guardar y cargar. |
| 7. Misiones | Jugar la campaña. |
| 8. Pulido | Ver los cinco efectos avanzados. |

# Créditos y licencias

Este archivo se genera solo con `npm run licencias`. El juego publicado incluye además [`licencias.txt`](../public/licencias.txt), con los textos completos.

## Modelos

| Paquete | Autoría | Licencia | Para qué se usa |
| --- | --- | --- | --- |
| [KayKit : Medieval Hexagon Pack (1.0)](https://github.com/KayKit-Game-Assets/KayKit-Medieval-Hexagon-Pack-1.0) | Kay Lousberg | CC0 1.0 | Coníferas, rocas y plantas de agua, juntas en modelos.glb. También barriles, sacos, cajas, troncos, piedras y cubos de flechas en los patios de los edificios, que van en edificios.bin. En los dos casos los colores van guardados en cada vértice. |
| [KayKit : Adventurers Character Pack (1.0)](https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0) | Kay Lousberg | CC0 1.0 | Cuerpos y movimientos de todas las personas, con otros colores, y además la espada, las hachas, las capas, la capucha y el gorro de piel. Los caballos, la catapulta, el carro de guerra, la carreta y el resto de la ropa, las armas, los escudos y las herramientas son propios. Va todo junto en unidades.bin. Con las mismas piezas están hechos los retratos de la campaña. |

Los robles, palmeras, cactus, minas, ruinas y demás modelos están hechos por código en `src/render/models.ts`. Los cultivos, los andamios y la bandera de reunión, en `src/render/buildings`. Los caballos, la catapulta y el equipo propio de las unidades, en `tools/units`. Todos los edificios de las tres civilizaciones, en `tools/buildings`.

## Música

Compuesta y tocada por código en `tools/music`, sin grabaciones ni sonidos de nadie. Es propia de este juego:

- Romanos: «Paso de legión», marcha para trompas de bronce, flauta doble, lira y tambores. Está en `musica-romanos.mp3`.
- Vikingos: «Remos en la niebla», para arpa de crin, cuernos largos, coro y tambores graves. Está en `musica-vikingos.mp3`.
- Egipcios: «La crecida», danza para flauta de caña, laúd, arpa y darbuka. Está en `musica-egipcios.mp3`.

## Sonidos

Golpes, avisos, pájaros y viento salen de las recetas de `tools/sounds`, sin grabaciones de nadie. Van todos en `sonidos.mp3`.

## Texturas

Proceden de [Poly Haven](https://polyhaven.com), con licencia CC0 1.0. Solo se aprovechan el relieve y el brillo, juntos en superficies.webp y alturas.webp; los colores del juego son propios.

| Superficie | Textura | Autoría |
| --- | --- | --- |
| hierba | [Aerial Grass Rock](https://polyhaven.com/a/aerial_grass_rock) | Rob Tuytel |
| tierra | [Dirt Floor](https://polyhaven.com/a/dirt_floor) | eye-candy.xyz |
| arena | [Aerial Beach 01](https://polyhaven.com/a/aerial_beach_01) | Rob Tuytel |
| roca | [Rock Face 03](https://polyhaven.com/a/rock_face_03) | Dario Barresi, Rico Cilliers |
| nieve | [Snow Field Aerial](https://polyhaven.com/a/snow_field_aerial) | Rob Tuytel |
| muro | [Rustic Stone Wall](https://polyhaven.com/a/rustic_stone_wall) | Dimitrios Savva |

## Tipografías

| Paquete | Versión | Licencia |
| --- | --- | --- |
| [@fontsource/alegreya-sans](https://github.com/fontsource/font-files) | 5.3.1 | OFL-1.1 |
| [@fontsource/alegreya-sc](https://github.com/fontsource/font-files) | 5.3.1 | OFL-1.1 |

## Programas que van dentro del juego

| Paquete | Versión | Licencia |
| --- | --- | --- |
| [bitecs](https://github.com/NateTheGreatt/bitECS) | 0.4.0 | MPL-2.0 |
| [howler](https://github.com/goldfire/howler.js) | 2.2.4 | MIT |
| [react](https://github.com/react/react) | 19.3.1 | MIT |
| [react-dom](https://github.com/react/react) | 19.3.1 | MIT |
| [scheduler](https://github.com/react/react) | 0.28.0 | MIT |
| [simplex-noise](https://github.com/jwagner/simplex-noise.js) | 4.0.3 | MIT |
| [three](https://github.com/mrdoob/three.js) | 0.188.0 | MIT |

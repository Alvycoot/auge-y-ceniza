# Rendimiento

El objetivo es mover 500 unidades a 60 imágenes por segundo en un PC de gama media, con calidad media.

La gráfica del equipo de medida rinde más o menos el doble que una de gama media, como la RTX 4060. Por eso aquí el listón es más alto: **180 imágenes por segundo con calidad media**. Así queda margen para otros equipos y para lo que falta por añadir.

## Cómo repetir la medida

Abre el juego con `?medir` al final de la dirección y deja la ventana a la vista unos 25 segundos. Dibuja 500 figuras en movimiento a 1920 × 1080, sin el tope de la pantalla, y espera a que la gráfica termine cada tanda.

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

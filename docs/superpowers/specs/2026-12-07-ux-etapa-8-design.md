# UX etapa 8: vistas secundarias

Historial, Actividad, Roadmap, Programadas, Coordinadoras (y de paso Ideas) sobre el mismo sistema que el tablero.

## Qué cambia

- **Mismo ancho y misma barra.** Cada vista va en `.page`: un ancho máximo (`--page-max`, 1200 px; 1600 px en monitor, `--page-max-wide`), centrado. Ninguna vista trae su propio `max-width`. Arriba, una sola fila de controles, `.vbar` (`viewBar()`): el período (`daysSeg`, un `.seg`), la tabla, «+ Idea», con una nota en `--ink3`. El encabezado (título de la vista) es el de la etapa 3, igual en todas. La barra lateral ya se veía en todas desde la etapa 3.
- **Actividad.** Ocho colores categóricos en orden fijo (`--cat-1` … `--cat-8`, más `--cat-other` gris), en claro y en oscuro, validados con el validador de dataviz contra `--surface` entre slots vecinos (CVD ΔE ≥ 10). Límites: con slots salteados en la pila quedan juntos pares no validados (el 2 y el 4, naranja y amarillo, fallan todos-contra-todos), en claro cuatro quedan bajo 3:1 y el gris de «Otros» no tiene croma a propósito; por eso la identidad va también en la leyenda con nombre y valor, el tooltip y la tabla. Funciones puras en `web/activity-view.js`:
  - `shownProjects(days)`: los 8 con más horas; si hay menos, completa el costo.
  - `assignSlots(shown, prev)`: quien ya tenía slot lo conserva; los nuevos toman el primero libre, en secuencia. El color sigue al proyecto, no a su puesto: cambiar el período o filtrar no repinta a los que quedan.
  - `foldOthers(days, slots, key, totalKey)`: segmentos en el orden de los colores, «Otros» arriba con la suma del resto, y la leyenda por total con «Otros (n)» al final.
  - `rememberSlots(prev, slots)`: la memoria olvida al dueño viejo de un slot reasignado, así no le gana después al que lo tenía a la vista.
  - La asignación se recuerda en `localStorage` (`vkb:actSlots:<workspace>`) y es una sola para los dos gráficos (horas y costo). «Ver tabla» suma la tabla «Por proyecto» con todos por nombre.
- **Coordinadoras.** Sin carrusel. Arriba la barra (menú «Coordinadora i de n» —hoja en el celular—, ‹ ›, «+ Idea») y la tarjeta de la elegida; debajo, sus hijas (contando nietas) en el tablero de la etapa 4 (`renderBoard`): columnas plegables, arrastrar, J/K y, en el celular, el paginador con pestañas. `render()` reconoce un tablero dentro de la vista (`boardOf`). `pickCoordinator(ids, sel)` en `web/board.js` decide cuál y a cuáles llevan ← →.
- **Historial y Programadas.** Las filas de sesión llevan `data-sid`: J/K las recorre como a las tarjetas, con el mismo contorno.
- **Roadmap.** Sin `<select>` nativo: los campos de elegir del formulario, «Espera a» y «Mover a…» son un botón (`.rm-pick`) que abre el menú del tablero (`rmCtx.menu`, hoja en el celular). Las pestañas, chips y el segmentado pasan a los controles del sistema; angosto (`@container < 720px`), la línea de tiempo usa 156 px de etiquetas y oculta la ayuda del zoom, y las columnas van una abajo de la otra. Nada se parte en dos líneas: los segmentados se desplazan dentro de su bloque.

## Cómo se prueba

- `test/web-activity.test.ts`: `shownProjects`, `assignSlots` (secuencia, estabilidad con otro ranking y con un filtro, sin repetidos) y `foldOthers` (8 + «Otros» con su suma, sin «Otros» si no hace falta, costo con la misma asignación).
- `test/web-board.test.ts`: `pickCoordinator`.
- `test/board-html.test.ts`: `.page` y `viewBar` en cada vista, sin `max-width` propio ni estilos en línea; Actividad con `foldOthers`/`assignSlots`, clases `.ct-0…8` sobre los tokens y sin el color del proyecto; Coordinadoras con `renderBoard` y sin carrusel; `data-sid` en las filas; roadmap sin `el("select")` y sus módulos cargan (`node --check`).
- A mano: 1440×900 claro y oscuro, 2560×1440, 1280 con el panel empujando (contenido de 440 px) y 375, midiendo `scrollWidth` contra `clientWidth` en cada vista.

## Decisiones

- El color de Actividad ya no es el del cuadradito del proyecto en la barra: la paleta de proyectos tiene 10 tonos con choques (dos proyectos en rosa) y no pasa el validador. Si se quiere que coincidan, hay que pasar la elección del color del proyecto a estos ocho.
- La asignación vive en el navegador, por workspace: otro navegador puede asignar otros colores.
- En Coordinadoras el tablero comparte con Sesiones lo plegado de cada columna (`vkb:cols`): plegar ahí pliega también allá.
- Ideas se sumó a `.page`/`viewBar` para que no quede distinta; Inicio no se tocó.

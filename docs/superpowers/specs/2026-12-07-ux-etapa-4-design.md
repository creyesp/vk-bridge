# UX etapa 4: tablero, tarjeta y filtros

Etapa 4 del plan de rediseño (Plan.txt). Sale de las maquetas `Laptop-Tablero-Claro`, `Bug-Kanban` y `Bug-Filtros`, y de la tarjeta y los estados de `Sistema`.

## Qué cambia

**La tarjeta: tres líneas como máximo.**
- Línea 1: el ícono del estado y el título.
- Línea 2: lo que pasa ahora, solo si dice algo que la columna no dice. Por ejemplo el permiso o la pregunta, el error, la nota de «Esperando», «Respondió», «Máquina desconectada» o el resumen de hijas de una coordinadora.
- Línea 3: proyecto · máquina · tiempo corto, más la prioridad en tres barras.
- El agente, el origen, la rama y la madre pasan al panel.
- El color del proyecto va en un cuadradito de 8 px sin radio, no en un borde.
- No hay anillos de coordinadora ni de «Decidir»: el estado lo dicen el ícono y el color de la línea 2.
- Los íconos son los siete de Sistema: trabajando, decidir, revisar, esperando, terminada, falló e idea. Su marca interior va en `--bg` para que se lea en oscuro.

**Columnas.**
- Miden 268 px (300 en monitor) y tienen fondo `--col`, cabecera fija y scroll propio.
- A 1440 px entran las cuatro abiertas y Terminadas plegada; con 280 px Terminadas quedaba afuera.
- Las vacías y Terminadas se pliegan a 44 px y se abren con un click. El botón de la cabecera las vuelve a plegar.
- Lo que elige la persona gana y se guarda en `vkb:cols`.
- Una columna plegada sigue aceptando tarjetas que se sueltan en ella.
- Las ideas (Borradores) salen del tablero y quedan en la vista Ideas.

**Cabecera de una fila (48 px).**
- Título, el segmentado Tablero | Lista, las píldoras de los filtros activos (cada una con su ✕, más «Limpiar» si hay dos o más), «Filtrar» y «Mostrar».
- Las píldoras se recortan y nunca desbordan.
- Si la cabecera mide menos de 560 px, las píldoras se esconden y «Filtrar» muestra el conteo.
- Bajo 380 px, los botones quedan solo con su ícono. Las dos reglas son container queries sobre `.top`.

**«Filtrar».**
- Un buscador sobre los valores de Estado, Proyecto, Máquina, Agente y Tipo, sin tildes ni mayúsculas.
- La primera fila ofrece «Buscar … en las sesiones», que reemplaza al buscador de texto que había arriba.
- Se navega con ↑/↓/↵ y se cierra con Esc.

**«Mostrar».**
- Vista, orden, Terminadas (últimas 24 h o todas) y densidad (cómoda o compacta, guardada en `vkb:density`).
- Un interruptor «Ver solo las archivadas». El centro manda solo las archivadas: no es «incluir».

**Lista.**
- Agrupada por estado: Decidir, Revisar, Trabajando, Esperando y Terminadas.
- Cada fila es una grilla de botones, ya no una tabla.
- Si la vista (`.content`) mide menos de 720 px, la fila pasa a dos líneas. Eso cubre el celular y la laptop de 1280 con el panel empujando, que deja la vista en 440 px, así que la Lista no se desplaza de costado.
- En Actividad, las tablas anchas se desplazan dentro de su tarjeta.

## Lógica pura (web/board.js, con test en test/web-board-cards.test.ts)

- `BOARD_COLUMNS` e `inBoardColumn`: las cinco columnas.
- `foldedColumns(cols, prefs)`: cuáles van plegadas.
- `cardState(c)`, `cardLines(c, { now, kids })` y `shortAgo(iso, now)`: lo que dice la tarjeta.
- `filterPills(f, q, { archived })`: las píldoras, desde `state.f`.
- `filterOptions(groups, query)`: el buscador de «Filtrar».
- `listGroups(cards, sort)`: los grupos de la Lista.

Los popovers van en `<body>` con el mecanismo del menú ⋯ (`ctxEl` y `placeMenu`), así el redibujo de cada 2 s no les quita el foco. Dos arreglos acompañan esto:
- El buscador va dentro de un `<form>`, y los atajos del ⋯ ahora piden una tarjeta (`ctxEl.card`). Antes, una tecla como «a» con un popover sin tarjeta abierto disparaba `menuActions(undefined)`.
- Un click en Filtrar o Mostrar con el popover abierto lo cierra, en vez de cerrarlo y volver a abrirlo.

## Fuera de esta etapa

- El paginador del tablero en el celular y deslizar filas (etapa 6).
- ⌘K y J/K (etapa 7).
- Las vistas secundarias (etapa 8).
- La línea «lo que pasa ahora» de una sesión que trabaja (por ejemplo «Ejecutando pnpm test»): el centro no manda el paso en curso en la tarjeta, así que por ahora esa línea no aparece.

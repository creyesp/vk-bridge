# UX etapa 6: el celular

Etapa 6 del plan de rediseño (Plan.txt): «una app, no el escritorio en angosto». Sale de las maquetas `Movil-Tablero-Claro`, `Movil-Bandeja-Claro` y `Movil-Sesion-Claro`, de `Bug-Movil` y de «Tamaños y comportamiento» de `Sistema`.

Todo vale solo con `body[data-shell="phone"]` (menos de 768 px, `shellMode`). En tablet, laptop y monitor no cambia nada.

## Qué cambia

**Sin riel, con barra inferior.**
- En el celular la barra lateral no ocupa lugar: `sidebarLayout("phone")` da ancho 0 y sin plegar. Antes quedaba el riel de 56 px a la izquierda, que le comía al tablero.
- Abajo va `nav.tabbar` con cinco botones: Bandeja, Tablero, Nueva, Actividad y Más. Mide 49 px más `env(safe-area-inset-bottom)`, y la vista deja ese lugar abajo.
- Bandeja lleva el número de lo que hay para decidir (`navCounts`). Tablero vuelve a la forma elegida (Tablero o Lista). Nueva abre el diálogo de nueva sesión. Más queda marcada en las vistas que no tienen botón propio. Lo decide `tabbarState(view, counts)`.
- La sesión abierta tapa la barra: es una pantalla aparte.

**«Más» es la barra lateral entera, en una hoja.** El mismo `#sidebar` se muda a un `<dialog class="sheet">` y vuelve a su lugar al cerrarse. Así trae todo lo que ya tenía: workspace, vistas, proyectos y carpetas, máquinas y tema, sin duplicar nada. Elegir una vista o una sesión cierra la hoja. Si la ventana deja de ser de celular, la hoja se cierra.

**Navegación por pila.** La decide `navOpen`, `navClose`, `navPop` y `navBoot` de `web/phone.js`, sin DOM:
- En el celular, abrir una sesión empuja una entrada (`history.pushState({ vk: "session", sid }, "", "#sid")`). Pasar de una sesión a otra la reemplaza: la pila no crece.
- Cerrar (la flecha de arriba, Esc, archivar…) hace `history.back()` si la entrada de arriba es de una sesión. Si no, reemplaza como antes. Lo decide la marca de `history.state`, no el modo, así que también sirve si la ventana cambió de tamaño con la sesión abierta.
- El atrás del navegador o el gesto del sistema llegan como `popstate`, que pone la sesión de la entrada (o ninguna) sin escribir historia.
- Al cargar en el celular con `#sesión` en la dirección, se arma la base debajo (reemplazar por la dirección sin hash y empujar la sesión). Así atrás vuelve al tablero en vez de salir de la app.
- En tablet, laptop y monitor se reemplaza como antes: con el panel siempre abierto del monitor, cada click llenaría la historia.
- En el celular, la cruz de la cabecera pasa a «‹ Tablero» (o la vista de la que se vino), y pantalla completa no se muestra.

**El tablero como paginador.**
- Cada columna es una página del ancho de la vista, con `scroll-snap-type: x mandatory`. En el celular no hay columnas plegadas.
- Arriba van las pestañas (`.ptabs`): ícono, nombre corto y conteo.
- La pestaña activa sigue al desplazamiento sin redibujar (`pagerIndex(scrollLeft, ancho, n)`). Tocar una pestaña lleva a su columna.
- En el celular las tarjetas no se arrastran: el arrastre es del escritorio.

**Deslizar una fila para Esperar o Terminada.**
- Vale en las filas de la Lista y de la Bandeja (`.lrow`). Se desliza hacia la izquierda y aparecen dos botones de 72 px.
- Las decisiones son puras y tienen test:
  - `swipeStart`: espera 10 px y traba el eje. Vertical es scroll y deja pasar; hacia la derecha con la fila cerrada, también.
  - `swipeOffset`: hasta dónde corre.
  - `swipeEnd`: abre pasando 56 px; si no, vuelve.
  - `swipeActions`: qué botones según el estado. Esperando da Retomar y Terminada; una terminada a mano da Reabrir; una terminada sola no se desliza.
- El click que sigue a un arrastre no abre la sesión. Tocar otra cosa cierra la fila abierta.
- Marcar muestra un aviso con «Deshacer» durante 6 s. Deshacer repone el estado manual y la nota de antes (`undoOf`) por la misma ruta `/manual`, sin nada nuevo en el centro.
- «Esperar» desde el gesto no pide nota. La nota se pone desde ⋯ como siempre.
- **No se desliza una tarjeta del paginador.** El gesto de costado ahí es pasar de columna, y una tarjeta ocupa casi toda la página: `touch-action: pan-y` en la tarjeta mataría el paginador. Las tarjetas mantienen su ⋯, que en el celular abre una hoja.

**Hojas con `<dialog>`.**
- En el celular, todo menú que pasa por `placeMenu` se abre en una hoja inferior (`dialog.sheet`, `showModal`) en lugar de flotar junto al botón: el ⋯ de la tarjeta y del panel, Filtrar, Mostrar, prioridad, los formularios chicos del menú y los selectores de la Bandeja.
- Esc, tocar el velo y el atrás de Android (CloseWatcher) la cierran.
- Los submenús se abren en el lugar con un toque, no al costado.
- El evento `resize` ya no cierra el menú si no cambió el ancho: el teclado y la barra de dirección del celular cambian el alto.
- El diálogo de nueva sesión también es una hoja inferior en el celular.

**La Bandeja en el celular.** Arriba del cuadro para arrancar van las filas de lo que pide algo (`homeSections`: Decidir, Revisar, Coordinadoras, Recientes), agrupadas y deslizables. En el escritorio la Bandeja queda como estaba.

**Un refresco no pisa un gesto.** Mientras hay un dedo apoyado en una fila o el paginador se está moviendo, `refresh` guarda el redibujo para después (`heldRender`), como hace mientras se escribe.

## Cómo se prueba

- `test/web-phone.test.ts`: la máquina de navegación (abrir, cambiar, cerrar, popstate, arranque con hash), el paginador, el umbral y el eje del deslizamiento, las acciones y el deshacer, y la barra inferior.
- `test/web-board.test.ts`: `sidebarLayout` del celular.
- `test/board-html.test.ts`: la barra inferior con safe-area y 44 px, el riel oculto en el celular, el paginador con scroll-snap y pestañas, las hojas como `<dialog>`, `touch-action: pan-y` solo en las filas, `select` pasando por la máquina de navegación y `popstate`.
- A mano en el navegador: 375 × 812 en claro y oscuro, y 768, 1440 y 2560 sin cambios.
- Pendiente: la safe-area real y el gesto de volver de iOS en la app instalada, que el emulador no reproduce.

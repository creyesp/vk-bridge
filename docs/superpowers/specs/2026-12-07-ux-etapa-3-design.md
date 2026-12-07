# UX etapa 3 · El shell

Una barra lateral y tres zonas que se acomodan al ancho. Sale de `Plan.txt` (etapa 3) y de la tabla «Tamaños y
comportamiento» de `Sistema.txt`; las medidas, de las maquetas `Laptop-Tablero-Claro`, `Laptop-Sesion-Claro` y
`Monitor-Oscuro`.

## Qué cambia

- **Una sola barra** (`aside.sidebar`) reemplaza al riel de 56 px y a la barra de 272 px:
  - arriba, el selector de workspace (cuadradito con la inicial, nombre y ⌄) y el botón de plegar;
  - después, «Nueva sesión»;
  - las vistas: Bandeja (lleva a Inicio), Sesiones (Tablero o Lista), Coordinadoras e Ideas;
  - bajo «Registro»: Historial, Actividad, Programadas y Roadmap;
  - los proyectos, con su cuadradito de color, su conteo y sus sesiones (carpetas, arrastrar, paleta, compacto y
    nueva carpeta siguen igual; ⋯ y + aparecen al pasar el mouse, o siempre en pantallas sin hover);
  - al pie, las máquinas (punto y resumen; abre el panel de modos) y el tema.
- **Plegada** es la misma barra a 56 px de íconos, con el nombre de tooltip y puntos donde algo pide atención. Es lo
  que se ve en celular y tablet, y lo que elige quien la pliega en laptop o monitor (`vkb:fold`, botón o ⌘\).
  En tablet y celular el botón la despliega encima, con velo.
- **Lista** sale del riel y queda como un segmentado Tablero | Lista en la cabecera de Sesiones (lo pule la etapa 4).
- **Ideas** no existía como vista: es mínima, los borradores del workspace con los filtros del tablero y «+ Anotar
  una idea». La columna Borradores del tablero queda hasta la etapa 4.
- **El aviso de cuenta nueva** se dibuja solo en la Bandeja; la barra marca la Bandeja con un punto mientras haya una
  cuenta sin workspace.

## Layout

`body` es la grilla `"side view panel"`. El script escribe:

- `body[data-shell]` con `shellMode(innerWidth)`: `phone` < 768 ≤ `tablet` < 1280 ≤ `laptop` < 1920 ≤ `monitor`;
- `body[data-panel]` con la ubicación del panel (`overlay`, `push`, `fixed`, `full` o `none` si está cerrado);
- `body.sbfold` / `body.sbpeek` y `--pw`, el ancho del panel.

Se recalcula con `resize` y con un `ResizeObserver` (el evento puede llegar con un ancho intermedio). Nunca redibuja la
vista: solo atributos.

| Modo | Barra | Panel de la sesión |
|---|---|---|
| phone | 56 px | encima, a pantalla completa (como antes) |
| tablet | 56 px (se asoma encima) | encima con velo, 640 px |
| laptop | 240 px | empuja al tablero: 560–640 px, 600 de fábrica, achicable |
| monitor | 264 px | tercera columna fija: 560–900 px, 700 de fábrica, siempre a la vista |

## Decisiones (funciones puras en `web/board.js`, con test)

- `shellMode(ancho)`, `sidebarLayout(modo, plegada, asomada)`, `sessionPanel({modo, viewport, sidebar, stored, wide, full})`,
  `navKey(vista)` y `navCounts(cards, drafts, ask)`.
- El ancho elegido se guarda por modo (`vkb:panelw:laptop`, `vkb:panelw:monitor`) y se acomoda al rango; nunca deja a
  la vista con menos de 400 px (laptop) o 600 px (monitor).
- Una coordinadora con su columna de hijas (`.wide`) no entra en 560–640: en laptop va encima con velo, ocupando la
  vista; en monitor la columna fija se ensancha a 1100 px. Las hijas se apilan debajo con un container query del panel
  (`@container (width < 900px)`), no con el ancho de la ventana.
- Un click afuera cierra el panel solo cuando tapa algo (`dismissOnOutside`): empujando o fijo no se cierra solo.
- En monitor, sin sesión elegida, el panel dice cómo llenarlo. Esc lo vacía.
- Pantalla completa (⇧F) tapa todo en cualquier modo.
- El borde se arrastra con pointer events (y con ← → si tiene el foco: `role="separator"`).

## Lo que sale

`body.noside`, el riel (`.rail`, `.rbtn`, `#railNew`, `#sideBtn`, `#hideSideBtn`), `.side-top`, `.newsess`,
`sideVisible` / `toggleSide` y la media query de 900 px. La cruz de 44 px y el paginado del tablero pasan a
`body[data-shell="phone"]`.

# UX etapa 7: el teclado

Etapa 7 del plan de rediseño (Plan.txt): atajos y paleta. Sale de «Teclado» de `Sistema`, de la maqueta `Paleta-Claro` y de los referentes (Superhuman y n8n para la paleta, Luma y Subframe para la hoja de atajos).

## Un solo manejador

Antes había siete listeners de `keydown` en el documento: ⌥⌘1…9, Esc y letras del menú ⋯ (en captura), ←/→ de Coordinadoras, Y/N, ⇧F, ⌘\ y Esc de la barra y la sesión. Ahora hay uno, `onKey`, registrado en captura. Le pregunta a `resolveKey(e, ctx, seq)` de `web/keys.js`, que no toca el DOM y tiene test, y hace lo que esa función devuelve con `runKey`, que también usa la paleta.

`ctx` dice qué hay abierto y dónde está el foco. El orden de precedencia es parte del contrato:

1. ⌥⌘1…9 y ⌘\ andan en cualquier lado, como antes.
2. ⌘K (Ctrl+K fuera de Mac) anda también desde un campo. Con la paleta abierta la cierra. Con otro diálogo u hoja abiertos no hace nada: nunca se apilan. Con un menú abierto, lo cierra y abre la paleta.
3. Con la paleta abierta, ninguna otra tecla es atajo. La paleta maneja ↑↓↵ en su campo y Esc es el de `<dialog>`.
4. Con un menú o popover abierto:
   - Esc lo cierra esté el foco donde esté.
   - Las letras son las del menú ⋯ (P fija, R renombra, A archiva…), salvo que haya un formulario o un campo.
   - Una G pendiente se pierde: G y A con el menú abierto archiva, no va a Actividad.
5. Con otro diálogo u hoja abiertos, nada. Antes, Esc en «Nueva sesión» cerraba también la sesión de atrás; ya no.
6. Esc cierra la barra asomada y después la sesión, nunca mientras se escribe. Ahora la guarda es `typing` o el foco en un campo, no solo `typing`.
7. Escribiendo, o con ⌘, Ctrl o ⌥, ninguna letra es atajo.
8. La secuencia de G:
   - G y después I, B o A va a la Bandeja, el Tablero o Actividad, dentro de 1,5 s (`SEQ_MS`).
   - Otra tecla después de G se descarta: G y después E no marca terminada.
   - Vencida, la letra vuelve a ser lo que es.
9. El resto de las teclas sueltas:
   - `?` abre la hoja de atajos.
   - ⇧F agranda la sesión abierta.
   - Y/N pasan por `dockKey`, sin cambios: 600 ms a la vista, sin respuesta en camino y solo con un pedido que tiene teclas. Antes de contestar se compara `dockSig` (`answerDock`).
   - ←/→ pasan de coordinadora.
   - J/K mueven, ↵ abre, R responde, W esperando, E terminada, P prioridad y C nueva sesión.
   - Solo J/K se repiten con la tecla apretada.
   - ↵ con el foco en un botón es el click del botón.

En sus elementos quedan las teclas que son de ese campo: ⌘↩ del composer y de los formularios, las flechas de Filtrar y de la paleta, Esc de un formulario chico y las flechas del borde del panel.

## La tabla

`SHORTCUTS` de `web/keys.js` es la única lista: id, teclas, nombre y grupo (General, Moverse, Sesión). De ahí salen:

- qué letra es qué en `resolveKey`;
- las teclas que muestra la paleta (`keyLabels`: ⌘K en Mac, «Ctrl K» afuera);
- la hoja de atajos (`helpGroups`). Un test exige que no le falte ninguno.

## J/K: la elegida

- `state.cursor` es un sid, no el foco del DOM, porque el refresco redibuja `#content` cada vez. `cardEl` y `listRow` le ponen `.cur`.
- `moveCursor(orden, actual, ±1)` es pura. El orden es el de `#content [data-sid]`, sin las columnas plegadas.
- Al apretar se desplaza hasta la elegida y se le pasa el foco, así ↵ la abre aunque antes el foco estuviera en Filtrar.
- La marca es un contorno de foco (`--working`), distinto del borde de la abierta (`.sel`). Solo se ve con `body.kbdnav`, que se apaga con el mouse o el dedo.
- Abrir una sesión la vuelve la elegida.
- P deja el foco en la prioridad actual del menú: Tab cambia y ↵ elige. Adentro de los menús las flechas no se mueven.
- R, W, E y P actúan sobre la elegida si está a la vista; si no, sobre la abierta. Usan el mismo camino que la cabecera: `headerAct`, anclado al ícono del panel o al ⋯ de la tarjeta.
- **Decisión: J/K no abre la sesión.** `select` la marca como leída y redibuja todo, así que abre ↵. Esto vale también en el monitor, donde el panel siempre abierto no sigue a J/K.

## La paleta

- Es `<dialog id="palette">` con `showModal`: el foco queda adentro, Esc la cierra y el velo también. Se abre también con «Buscar o saltar… ⌘K», arriba en la barra lateral (en la barra plegada, solo la lupa), así nada depende solo del teclado.
- Los grupos van en este orden, como en la maqueta: Sesión seleccionada, Ir a, Acciones y Sesiones.
  - Sesión seleccionada: Aprobar y Rechazar (si el permiso acoplado está a la vista), Abrir (si no está abierta), Responder, Esperando, Terminada y Prioridad. Las tres últimas dicen «Quitar…» si ya están marcadas.
  - Ir a: las nueve vistas.
  - Acciones: nueva sesión, barra lateral, tema y atajos.
  - Sesiones: las del workspace, de la más reciente. Sin consulta se muestran 8.
- Lo arma `paletteItems` al abrir. El refresco de 2 s no la toca.
- El filtro es `paletteFilter`, con `fuzzyScore`:
  - sin tildes ni mayúsculas (`normalize`);
  - cada palabra tiene que estar: seguida al inicio de una palabra vale 3, en el medio 2, y salteada 1 (salteada tiene que arrancar en el inicio de una palabra y no estirarse más del triple de su largo, así «pagos» no trae «página de precios»);
  - también busca en palabras clave: la máquina, «kanban»…;
  - cada grupo queda en su lugar y adentro se ordena por puntaje.
- Actúa sobre lo que mostraba al abrirse. Guarda la sesión del chip y la firma del permiso a la vista (`pal.from`):
  - El mouse adentro de la paleta apaga la marca de J/K, y eso no cambia el blanco.
  - Si detrás del velo el «1 de 3» pasó al siguiente, Aprobar no contesta un pedido que no viste.
- Elegir cierra la paleta y después actúa: un menú abierto desde ahí quedaría detrás del `<dialog>`, y el foco del composer se lo robaría el cierre.
- En el celular va arriba, casi del ancho, con filas de 44 px y sin teclas, y sin «barra lateral» ni «atajos». Abrirla cierra el menú, la hoja «Más» y la fila deslizada; con otra hoja abierta, ⌘K no hace nada.

## La hoja de atajos

`<dialog id="keysDlg">`, en dos columnas por grupo (`columns: 2 240px`), sale entera de `helpGroups`.

## Cómo se prueba

- `test/web-keys.test.ts` (24 tests):
  - la tabla;
  - cada contexto de `resolveKey`: campo, `typing`, modificadores, repetición, menú, diálogo, paleta, Esc, Y/N con las guardas de `dockKey`, ⇧F, ←/→, ⌘\ y ⌥⌘1…9;
  - la secuencia G con su vencimiento y el descarte;
  - `moveCursor`, `keyLabels` y `helpGroups`;
  - `normalize`, `fuzzyScore`, `paletteItems` y `paletteFilter`.
- `test/board-html.test.ts`:
  - un solo `document.addEventListener("keydown"`, en captura, que llama a `resolveKey`;
  - `answerDock` compara `dockSig`;
  - el centro sirve `/web/keys.js`;
  - la paleta y la hoja son `<dialog>`, con el botón en la barra;
  - `.cur` en la tarjeta y en la fila.

  Dos tests de etapas anteriores, que miraban el texto del listener del menú, ahora miran `onKey` y `resolveKey`.
- A mano, en el navegador:
  - a 1440 × 900 en claro y oscuro, a 2560 × 1440 y a 375 × 812, con teclas reales;
  - que escribir en el composer y en Filtrar no dispare nada, que ⌘K abra y cierre, que J/K/↵ naveguen, que R, W, E, P, G I/B/A y ? anden, y que Y apruebe solo sin foco en un campo.

## Pendiente

- ⌥⌘1…9 y ⌘\ se probaron con eventos sintéticos: la herramienta del navegador no manda ⌘\ como tecla.
- J/K solo recorre `#content`, no la barra lateral.

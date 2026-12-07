# UX, etapa 1: arreglar lo roto — diseño

Primera de ocho etapas del rediseño (auditoría y propuesta en el artefacto privado «vk: auditoría y rediseño»). Esta etapa arregla lo que hoy está roto **sin cambiar el diseño**. Las etapas siguientes (tokens, shell, tarjeta, conversación, celular, teclado) van en PRs aparte.

## Qué está roto

1. **Kanban:** la grilla tiene 5 pistas para 6 columnas (Borradores + 5). Terminadas cae a una segunda fila, a miles de píxeles de alto, y la barra horizontal queda al pie de ese bloque. Cada columna reserva casi una pantalla de alto aunque esté vacía.
2. **Celular, panel de sesión:** la cruz mide 24 × 29 px y queda pegada al borde. No hay safe-area. Los campos de menos de 16 px hacen que iOS haga zoom al enfocarlos y la cruz queda fuera de la vista. Bajo 900 px, `.dmain` crece con la conversación entera, así que una coordinadora no se desplaza.
3. **`.fchip` definida dos veces:** los chips de filtro y los de adjunto comparten clase, y el bloque de adjuntos le pone fondo y margen al «+N más» de los filtros.
4. **Panel cerrado:** su sombra se asoma por el borde derecho de la pantalla, y sus botones siguen recibiendo foco con Tab.
5. **Barra de filtros:** desborda con la barra de scroll oculta, así que Archivadas y Ordenar quedan fuera sin indicio.

## Diseño

- **Tablero:** con la vista Tablero, `#content` deja de desplazarse y pasa a columna flex. `.board` es un carril flex con `overflow-x: auto` que ocupa la altura disponible. Cada `.col` mide 280 px fijos (bajo 900 px, `min(280px, 86vw)` con scroll-snap) y tiene un `.colbody` con su propio scroll vertical. Sale el `min-height` de `.col`: se puede soltar en toda la columna porque la columna ocupa todo el alto.
- **Celular:**
  - `viewport-fit=cover`, y el panel respeta `env(safe-area-inset-top)` y `-bottom`;
  - bajo 900 px los botones de la cabecera del panel miden 44 × 44;
  - bajo 768 px los campos usan 16 px;
  - `.dmain` y `.dbody` llevan `min-height: 0`.
- **Chips:** los de adjunto pasan a `.file-chip`, y `.fchip` queda solo para filtros.
- **Panel cerrado:** sin sombra y con `visibility: hidden`, con la transición diferida para que la animación de cierre se siga viendo.
- **Filtros:** barra de scroll fina y visible (`scrollbar-width: thin`).

## Enfoques descartados

Plegar columnas, rediseñar los filtros y la navegación por pila en el celular son las etapas 4 y 6.

## Pruebas

- **`board-html.test.ts`:**
  - `.board` no es una grilla de pistas fijas;
  - el viewport lleva `viewport-fit=cover`;
  - la media query móvil pone 16 px a los campos;
  - `.dmain` y `.dbody` tienen `min-height: 0`;
  - `.fchip` se define una sola vez como bloque base;
  - el panel cerrado no tiene sombra.
- **A mano:** laptop 1440, monitor 2560 y celular 390, en claro y oscuro. Ver que Terminadas queda al costado y que el arrastre entre columnas sigue andando.

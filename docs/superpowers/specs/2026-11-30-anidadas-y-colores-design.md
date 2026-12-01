# Sesiones anidadas y color por proyecto — diseño corto

Fecha: 2026-11-30. Pedido de César: que el tablero muestre las sesiones anidadas, como la barra de la app de Claude, y que cada proyecto tenga un color para distinguirlo a simple vista.

## Sesiones anidadas

- **De dónde sale la relación:** el transcript de una sesión lanzada desde otra trae una línea `{"type":"derived-from","sessions":[{"id":"<madre>","via":"launch"}]}`. El parser la lee como `parentSessionId`.
- **Título:** la línea `agent-name` trae el título que muestra la app. El tablero lo usa en vez del primer prompt.
- El agente guarda los dos datos en el registro de la sesión y los manda con la foto. No son secretos.
- **Barra lateral:** cada sesión hija va debajo de su madre, con sangría, aunque sea de otro proyecto. Si la madre no está en el tablero (archivada o vieja), la hija va suelta.
- **Tarjetas:** las hijas llevan «↳ <título de la madre>».
- El panel de la madre lista sus hijas con un link a cada una.

## Color por proyecto

- **Paleta fija de 8 colores** que se ven bien en claro y en oscuro. El color se elige en la barra lateral, con un punto al lado del nombre del proyecto que abre la paleta.
- **Sin elegir,** el proyecto tiene un color estable derivado del nombre, con un hash.
- **Dónde se guarda:** en el centro, en `hub-state.json` (`projectColors`), con `POST /api/projects/:nombre/color {color}`. Solo se aceptan colores de la paleta.
- **Dónde se ve:**
  - el punto en la barra lateral;
  - una franja a la izquierda de cada tarjeta y de cada fila de la lista;
  - el nombre del proyecto en el panel.

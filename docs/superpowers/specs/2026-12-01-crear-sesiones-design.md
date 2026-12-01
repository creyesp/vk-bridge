# Crear sesiones desde el tablero — diseño corto

Fecha: 2026-12-01. Pedido de César: un botón «Nueva sesión», como en Devin web. Decidió que la sesión corra en **tmux** en la máquina elegida.

## Qué ve César

- **«Nueva sesión»** arriba del tablero abre un formulario con:
  - **máquina**, solo las conectadas;
  - **carpeta**: las que esa máquina ya usó con Claude, o una ruta escrita a mano;
  - **modelo**: por defecto, Opus, Sonnet o Haiku;
  - **modo de permisos**: Normal, Aceptar ediciones, Plan o Auto. «Saltar permisos» no se ofrece;
  - **nombre**, opcional;
  - **primer mensaje**, obligatorio.
- Al crear, el panel se abre en la sesión nueva, que aparece apenas Claude arranca.
- En el panel, «Retomar en la terminal» muestra `tmux attach -t vkb-<id>`, para tomarla en esa máquina, también por SSH.

## Cómo

- **Centro:** `POST /api/machines/:m/sessions` valida y genera el `sessionId` (UUID). Le manda a la máquina el comando `create-session` y devuelve `{ok, sessionId}`.
- **Agente:** valida otra vez, porque es quien ejecuta:
  - la carpeta es absoluta, existe, es un directorio y está dentro de su home, con `realpath`;
  - el modelo y el modo están en una lista cerrada;
  - el UUID es válido;
  - el mensaje no está vacío y tiene hasta 20.000 caracteres.
- Corre `tmux new-session -d -s vkb-<8> -c <carpeta> -- claude --session-id <uuid> --permission-mode <modo> [--model] [-n nombre] <mensaje>` con `execFile`: sin shell, así que el mensaje va como un solo argumento.
  - Busca tmux y claude en rutas conocidas, porque el servicio no siempre tiene el PATH de la terminal.
  - Deja un registro de la sesión con `tmux: "vkb-<8>"`, oculto hasta el primer prompt.
- **Foto del agente:** suma `folders`, las carpetas de sus sesiones de Claude ordenadas por uso reciente, hasta 50. El centro las guarda por máquina.

## Límites

- Una carpeta que Claude nunca abrió puede frenar en el diálogo de «confiar en esta carpeta». Por eso el formulario ofrece primero las conocidas. Si la sesión no aparece, se toma con `tmux attach`.
- Solo Claude. Codex queda afuera.
- En la Mac, tmux se instala con `brew install tmux`.

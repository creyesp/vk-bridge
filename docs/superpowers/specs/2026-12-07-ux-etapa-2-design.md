# UX etapa 2 · Tokens y CSS aparte

Una sola fuente de verdad visual, sin cambiar el layout (eso es de la etapa 3 en adelante).

## Archivos

- `src/web/tokens.css`: solo variables. `:root` (claro, más las escalas), el oscuro del sistema
  (`@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) }`) y el elegido a mano
  (`:root[data-theme="dark"]`). Los dos oscuros son iguales; un test lo traba.
- `src/web/board.css`: los componentes, más el CSS del roadmap que antes inyectaba `roadmap-ui.js`
  (va al final, el mismo lugar que ocupaba en la cascada).
- `board.html` los enlaza con `<link rel="stylesheet">`. El centro los sirve en `/web/tokens.css` y
  `/web/board.css` (`text/css; charset=utf-8`), detrás de los mismos controles de Tailscale y con su
  propia regex (`tokens|board`), aparte de la de los `.js`.

## Tokens

Los de Sistema.txt: `--bg --side --col --surface --hover --line --line2 --ink --ink2 --ink3` y los
estados `--working --decide --waiting --done --error`. De las maquetas se suman `--user` (mensaje de
la persona), `--sh1`, `--sh2` y `--scrim`.

Mapeo de los nombres viejos (ninguno queda como alias):

| Viejo | Nuevo |
|---|---|
| `--panel`, `--chip`, `--popover` | `--surface` |
| `--rail` | `--col` |
| `--muted` / `--faint` | `--ink2` / `--ink3` |
| `--body`, `--strong`, `--accent` | `--ink` |
| `--link` | `--working` |
| `--shadow` | `--sh1`; las sombras sueltas de menús y diálogos, `--sh2` |
| `--quote` | `--line2` |
| `--code-bg/ink/line` | `--hover` / `--ink` / `--line` (código en línea neutro, como en la maqueta) |
| `--user-bg/line` | `--user` / `--line` |

`--yours` se reparte uso por uso:

| Uso | Token |
|---|---|
| Pide permiso o pregunta (`.st-yours`, `.pending`, columna Decidir, `.dot`, aviso de workspace) | `--decide` |
| Respondió, para revisar (`.stpill.st-replied`, columna Revisar, `.dot.hollow`) | `--ink2` |
| Sin leer, soltar, coordinadora, enlaces | `--working` |
| Tarjeta seleccionada | `--ink` (anillo) |

Prioridad: `--working` deja de ser ámbar, así que Media y Baja dejan de tener color propio. Alta
sigue en `--error`; Media va en tinta sobre `--hover` y Baja en `--ink2`. Se leen por las barras y el
texto, como antes.

El texto «hoy» del roadmap pasa de `#fff` a `--bg`: sobre el `--error` claro del oscuro no se leía.

Campos (inputs del menú, del diálogo, de «Esperando a otros» y del roadmap): fondo `--surface` y borde
`--line2`. Bloques de código: `--col`.

La barra de la app instalada (`theme-color` del `<head>`, `manifest.webmanifest` y `themeBarColors`)
sale del `--bg` de cada tema: `#ffffff` y `#0f0f11`. Un test compara los tres contra `tokens.css`.

## Escalas

- Letra: `--fs-xl 28`, `--fs-lg 20`, `--fs-md 16`, `--fs-base 14`, `--fs-sm 13`, `--fs-xs 12`.
  Redondeo: 26 → 28; 22 y 18 → 20; 17,5 a 15,5 → 16; 15 y 14,5 → 14 (salvo los glifos ⋯ y la
  letra del workspace, a 16); 13,5 → 13; 12,8 a 10 → 12. La única excepción es la regla de 16 px de
  los campos en táctil de la etapa 1.
- Radios: `--r-xs 4`, `--r-sm 6`, `--r-md 8`, `--r-lg 12`, `--r-pill 999px`. La píldora también hace
  los círculos (antes `50%`). 1 a 5 → 4; 6 y 7 → 6; 8 a 10 → 8; 12 a 20 → 12. `0` vale.
- Un test recorre cada `font-size`, `font` y `border-radius` de `board.css` y falla con cualquier
  valor que no sea un token.

## Clases

Cada clase, un significado:

- `.wsbtn` del riel → `.rail-ws`. El otro `.wsbtn` era de un selector de la barra que ya no existe.
- `.fchip` → `.filter-chip`; su «+N más» era `fchip more` y heredaba las medidas del botón ⋯
  (`.more`, 24 × 22 px): ahora es `.filter-chip.overflow`.
- `ctx sub` (submenú) → `ctx submenu`; `.sub` queda para los subtítulos.
- `.card.act` → `.card.to-decide` (`.act` es la vista Actividad).
- `.tag.sched` → `.tag.auto` (`.sched` es la vista Programadas).
- `.card .chead` estaba definida dos veces; queda una (la que ganaba).
- Salen reglas de clases que nadie usa: `.chip` y la del carrusel, `.mtoggle`, `.rsep`,
  `.side-head`, `.subhead`, `.hfolders`, `.hsec`, `.hgrid`.

`.card` no se renombra: sus otras reglas (`.hgrid .card`, `.kids .card`, `.carousel .ccards .card`…) son
la misma tarjeta en otro contenedor, no otro componente.

Quedan como están los modificadores de estado compartidos (`.on`, `.sel`, `.drop`, `.off`, `.open`):
significan lo mismo en todos lados.

## Roadmap

`roadmap-ui.js` deja en línea solo posiciones y medidas (`left`, `top`, `width`, `height`), el color
de un frente y `--pc`. Lo fijo pasa a clases: `.rm-lane.idea-row`, `.rm-tk.link`, `.rm-tk.on`.
`roadmap-edit.js` usa `hidden` en vez de `style.display`. Un test lo traba en los dos archivos.

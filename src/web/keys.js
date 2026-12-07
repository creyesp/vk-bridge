// El teclado del tablero (UX etapa 7): la tabla de atajos, el manejador sin DOM y la paleta ⌘K.
// board.html tiene un solo listener de keydown que le pregunta a resolveKey qué hacer; la hoja de atajos (?) y las
// teclas que muestra la paleta salen de la misma tabla, así no pueden quedar distintas.
import { dockKey } from "./conversation.js";
import { wsForShortcut } from "./board.js";

/** Cuánto espera la segunda tecla de «G y después I/B/A». */
export const SEQ_MS = 1500;

/**
 * Todos los atajos. `keys` es la combinación (`mod` es ⌘ en Mac y Ctrl afuera) o, con dos elementos, una secuencia.
 * El orden es el de la hoja de atajos.
 */
export const SHORTCUTS = [
  { id: "palette", keys: ["mod+k"], label: "Paleta: saltar a una sesión o hacer una acción", group: "General" },
  { id: "newSession", keys: ["c"], label: "Nueva sesión", group: "General" },
  { id: "sidebar", keys: ["mod+\\"], label: "Mostrar u ocultar la barra lateral", group: "General" },
  { id: "workspace", keys: ["alt+mod+1…9"], label: "Cambiar de workspace", group: "General" },
  { id: "close", keys: ["escape"], label: "Cerrar el menú, la barra o la sesión", group: "General" },
  { id: "help", keys: ["?"], label: "Todos los atajos", group: "General" },
  { id: "next", keys: ["j"], label: "Bajar por las tarjetas o filas", group: "Moverse" },
  { id: "prev", keys: ["k"], label: "Subir por las tarjetas o filas", group: "Moverse" },
  { id: "open", keys: ["enter"], label: "Abrir la sesión", group: "Moverse" },
  { id: "goInbox", keys: ["g", "i"], label: "Ir a la Bandeja", group: "Moverse" },
  { id: "goBoard", keys: ["g", "b"], label: "Ir al Tablero", group: "Moverse" },
  { id: "goActivity", keys: ["g", "a"], label: "Ir a Actividad", group: "Moverse" },
  { id: "coordPrev", keys: ["arrowleft"], label: "Coordinadora anterior", group: "Moverse" },
  { id: "coordNext", keys: ["arrowright"], label: "Coordinadora siguiente", group: "Moverse" },
  { id: "reply", keys: ["r"], label: "Responder: foco en el mensaje", group: "Sesión" },
  { id: "approve", keys: ["y"], label: "Aprobar el permiso", group: "Sesión" },
  { id: "deny", keys: ["n"], label: "Rechazar el permiso", group: "Sesión" },
  { id: "waiting", keys: ["w"], label: "Esperando a otros", group: "Sesión" },
  { id: "done", keys: ["e"], label: "Marcar terminada", group: "Sesión" },
  { id: "priority", keys: ["p"], label: "Prioridad", group: "Sesión" },
  { id: "full", keys: ["shift+f"], label: "Pantalla completa o panel", group: "Sesión" },
];
const BY_ID = Object.fromEntries(SHORTCUTS.map((s) => [s.id, s]));
/** Las letras sueltas (sin secuencia) → su atajo. */
const SINGLE = Object.fromEntries(SHORTCUTS.filter((s) => s.keys.length === 1 && /^[a-z]$/.test(s.keys[0])).map((s) => [s.keys[0], s.id]));
/** La segunda tecla de cada secuencia que empieza con G. */
const AFTER_G = Object.fromEntries(SHORTCUTS.filter((s) => s.keys.length === 2 && s.keys[0] === "g").map((s) => [s.keys[1], s.id]));
/** Los que actúan sobre una sesión (la elegida con J/K o la abierta): sin ninguna, no se comen la tecla. */
const NEEDS_TARGET = new Set(["open", "reply", "waiting", "done", "priority"]);

const out = (action, seq, arg) => (arg === undefined ? { action, seq } : { action, arg, seq });
const CLEAR = { g: 0 };

/**
 * Qué hace una tecla. `e` es el evento (o algo con su forma); `ctx` dice qué hay abierto y dónde está el foco:
 * - mac; now (ms); menu, menuForm, menuField (un ⋯ o popover abierto, con un formulario o un buscador adentro);
 * - palette (la paleta abierta); dialog (otro <dialog> u hoja abiertos); field (foco en un campo); typing (la variable
 *   del tablero); control (foco en un botón o enlace: ↵ es su click);
 * - peek (barra asomada); session (la sesión abierta, o ""); target (hay una sesión elegida o abierta); view;
 * - dock: el contexto que pide dockKey, solo si la sesión abierta tiene un permiso acoplado a la vista (o null);
 * - workspaces: para ⌥⌘1…9.
 * `seq` es `{ g }`: cuándo se apretó una G que espera su segunda tecla (0 si no hay).
 * Devuelve `{ action, arg?, seq }`. `action` null es «no es un atajo»: la tecla sigue su camino.
 */
export function resolveKey(e, ctx, seq) {
  const key = String(e.key ?? "");
  const lower = key.toLowerCase();
  const mods = e.metaKey || e.ctrlKey || e.altKey;
  // 1. Lo que anda en cualquier lado, como antes: ⌥⌘1…9 y ⌘\.
  const ws = wsForShortcut(e, ctx.workspaces ?? []);
  if (ws) return out("workspace", CLEAR, ws);
  if (key === "\\" && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey) return out("sidebar", CLEAR);
  // 2. ⌘K (Ctrl+K fuera de Mac: en Mac Ctrl+K borra hasta el final de la línea). Anda desde un campo.
  const mod = ctx.mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  if (lower === "k" && mod && !e.altKey && !e.shiftKey) {
    if (ctx.palette) return out("paletteClose", CLEAR);
    if (ctx.dialog) return out(null, CLEAR); // otro diálogo u hoja: no se apilan
    return out("palette", CLEAR);
  }
  // 3. La paleta maneja sus propias teclas (flechas, ↵, Esc del <dialog>).
  if (ctx.palette) return out(null, seq);
  // 4. Un menú o popover abierto: Esc lo cierra esté el foco donde esté; sus letras ganan (y una G pendiente se pierde).
  if (ctx.menu) {
    if (mods) return out(null, CLEAR);
    if (key === "Escape") return out("menuClose", CLEAR);
    if (ctx.menuForm || ctx.menuField || ctx.field) return out(null, CLEAR);
    if (/^[a-z]$/.test(lower) && !e.shiftKey) return out("menuKey", CLEAR, lower);
    return out(null, CLEAR);
  }
  // 5. Otro diálogo u hoja: lo suyo lo maneja el diálogo.
  if (ctx.dialog) return out(null, CLEAR);
  // 6. Esc: la barra asomada, después la sesión. Nunca mientras se escribe.
  if (key === "Escape") {
    if (mods || ctx.typing || ctx.field) return out(null, CLEAR);
    if (ctx.peek) return out("peekClose", CLEAR);
    if (ctx.session) return out("close", CLEAR);
    return out(null, CLEAR);
  }
  // 7. Escribiendo, o con modificadores: ninguna letra es atajo.
  if (ctx.typing || ctx.field || mods) return out(null, CLEAR);
  // 8. La segunda tecla de G: I, B o A; otra se descarta (G y E no marca terminada). Vencida, no cuenta.
  if (seq?.g && ctx.now - seq.g <= SEQ_MS) {
    const id = !e.shiftKey && AFTER_G[lower];
    return out(id || "swallow", CLEAR);
  }
  if (lower === "g" && !e.shiftKey && !e.repeat) return out("seq", { g: ctx.now });
  if (key === "?") return out(e.repeat ? null : "help", CLEAR);
  if (key === "F" && e.shiftKey) return out(ctx.session && !e.repeat ? "full" : null, CLEAR);
  if (e.shiftKey) return out(null, CLEAR);
  // 9. Y/N: el permiso acoplado, con las guardas de dockKey (600 ms a la vista, sin respuesta en camino…).
  if (lower === "y" || lower === "n") {
    if (!ctx.dock) return out(null, CLEAR);
    const a = dockKey(e, { typing: ctx.typing, field: ctx.field, menu: ctx.menu, dialog: ctx.dialog, ...ctx.dock });
    return out(a === "allow" ? "approve" : a === "deny" ? "deny" : null, CLEAR);
  }
  if (key === "ArrowLeft" || key === "ArrowRight") {
    return out(ctx.view === "coord" && !ctx.session ? (key === "ArrowLeft" ? "coordPrev" : "coordNext") : null, CLEAR);
  }
  const id = key === "Enter" ? (ctx.control ? null : "open") : SINGLE[lower];
  if (!id) return out(null, CLEAR);
  if (e.repeat && id !== "next" && id !== "prev") return out(null, CLEAR);
  if (NEEDS_TARGET.has(id) && !ctx.target) return out(null, CLEAR);
  return out(id, CLEAR);
}

/** J/K: la próxima sesión en el orden que se ve. Se queda en los bordes; sin elegida (o si desapareció) arranca. */
export function moveCursor(order, cur, delta) {
  if (!order.length) return "";
  const i = order.indexOf(cur);
  if (i < 0) return delta > 0 ? order[0] : order[order.length - 1];
  return order[Math.max(0, Math.min(order.length - 1, i + delta))];
}

const NAMED = { enter: "↵", escape: "Esc", arrowleft: "←", arrowright: "→", "?": "?" };
/** Cómo se muestra una combinación: ⌘K en Mac, «Ctrl K» afuera. */
function comboLabel(k, mac) {
  if (NAMED[k]) return NAMED[k];
  const parts = k.split("+"), last = parts.pop();
  const main = last.length === 1 ? last.toUpperCase() : last;
  if (!parts.length) return main;
  if (mac) return parts.map((p) => ({ mod: "⌘", alt: "⌥", shift: "⇧" })[p]).join("") + main;
  if (parts.length === 1 && parts[0] === "shift") return `⇧${main}`;
  return [...parts.map((p) => ({ mod: "Ctrl", alt: "Alt", shift: "Shift" })[p]), main].join(" ");
}
/** Las teclas de un atajo, una por tecla de la secuencia: ["G", "I"], ["⌘K"]. */
export function keyLabels(id, mac) {
  const s = BY_ID[id];
  return s ? s.keys.map((k) => comboLabel(k, mac)) : [];
}

/** La hoja de atajos (?): todos, por grupos, en el orden de la tabla. */
export function helpGroups(mac) {
  const groups = [];
  for (const s of SHORTCUTS) {
    let g = groups.find((x) => x.group === s.group);
    if (!g) groups.push((g = { group: s.group, items: [] }));
    g.items.push({ id: s.id, label: s.label, keys: keyLabels(s.id, mac) });
  }
  return groups;
}

/** Para buscar: sin tildes ni mayúsculas. */
export function normalize(s) {
  return String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}
const BOUNDARY = /[\s·\-_/.:,()«»"'#]/;
/** La palabra salteada: arranca en el inicio de una palabra y no se estira más del triple de su largo. */
function subsequenceAtWord(w, t) {
  for (let i = 0; i < t.length; i++) {
    if (t[i] !== w[0] || (i > 0 && !BOUNDARY.test(t[i - 1]))) continue;
    let j = 1, k = i + 1;
    for (; k < t.length && j < w.length && k - i < w.length * 3; k++) if (t[k] === w[j]) j++;
    if (j === w.length) return true;
  }
  return false;
}
/**
 * Búsqueda difusa simple, sin librería: cada palabra de la consulta tiene que estar en el texto. Seguida al inicio de
 * una palabra vale 3, seguida en el medio 2 y salteada 1 (desde el inicio de una palabra y sin desparramarse). -1 si alguna no está; 0 sin consulta.
 */
export function fuzzyScore(query, text) {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  const t = normalize(text);
  let score = 0;
  for (const w of words) {
    let best = 0;
    for (let i = t.indexOf(w); i >= 0; i = t.indexOf(w, i + 1)) {
      best = Math.max(best, i === 0 || BOUNDARY.test(t[i - 1]) ? 3 : 2);
      if (best === 3) break;
    }
    if (!best) {
      if (!subsequenceAtWord(w, t)) return -1;
      best = 1;
    }
    score += best;
  }
  return score;
}

const GO = [
  ["goInbox", "Bandeja", "inicio home decidir"],
  ["goBoard", "Tablero", "sesiones kanban columnas"],
  ["goList", "Lista", "sesiones filas"],
  ["goCoord", "Coordinadoras", ""],
  ["goIdeas", "Ideas", "borradores"],
  ["goHistory", "Historial", ""],
  ["goActivity", "Actividad", "horas uso"],
  ["goSched", "Programadas", "cron tareas"],
  ["goRoadmap", "Roadmap", "iniciativas"],
];
/**
 * Lo que ofrece la paleta, en grupos: primero lo que se puede hacer con la sesión elegida (Superhuman), después ir a
 * una vista, las acciones generales y las sesiones. `target` es la sesión elegida o abierta (o null).
 */
export function paletteItems({ mac, target, dockKeys, sessions, dark }) {
  const items = [];
  const add = (group, id, label, extra = {}) => items.push({ id, group, label, keywords: "", keys: keyLabels(id, mac), ...extra });
  if (target) {
    const g = "Sesión seleccionada";
    if (target.open && dockKeys) { add(g, "approve", "Aprobar el permiso pendiente"); add(g, "deny", "Rechazar el permiso pendiente"); }
    if (!target.open) add(g, "open", "Abrir la sesión");
    if (target.canMessage) add(g, "reply", "Responder");
    add(g, "waiting", target.waiting ? "Quitar «Esperando a otros»" : "Marcar esperando a otros");
    add(g, "done", target.done ? "Quitar «Terminada»" : "Marcar terminada");
    if (!target.archived) add(g, "priority", "Cambiar prioridad");
  }
  for (const [id, label, keywords] of GO) add("Ir a", id, label, { keywords });
  add("Acciones", "newSession", "Nueva sesión", { keywords: "crear arrancar" });
  add("Acciones", "sidebar", "Mostrar u ocultar la barra lateral");
  add("Acciones", "theme", dark ? "Cambiar a modo claro" : "Cambiar a modo oscuro", { keywords: "tema" });
  add("Acciones", "help", "Todos los atajos", { keywords: "teclado ayuda" });
  for (const s of sessions) {
    items.push({ id: `session:${s.sid}`, group: "Sesiones", sid: s.sid, state: s.state, label: `${s.title} · ${s.project}`, keywords: s.machine ?? "", keys: keyLabels("open", mac) });
  }
  return items;
}

/** Filtra la paleta: sin consulta, todo; con consulta, lo que coincide, cada grupo en su lugar y ordenado por puntaje. */
export function paletteFilter(items, query) {
  if (!String(query ?? "").trim()) return items;
  const scored = items.map((it, i) => ({ it, i, s: Math.max(fuzzyScore(query, it.label), fuzzyScore(query, `${it.label} ${it.keywords ?? ""}`) - 0.5) })).filter((x) => x.s >= 0);
  const groupOrder = [...new Set(items.map((it) => it.group))];
  scored.sort((a, b) => groupOrder.indexOf(a.it.group) - groupOrder.indexOf(b.it.group) || b.s - a.s || a.i - b.i);
  return scored.map((x) => x.it);
}

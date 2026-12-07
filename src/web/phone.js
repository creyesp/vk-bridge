// El celular (UX etapa 6): navegación por pila, paginador, deslizar filas y barra inferior. Sin DOM: lo testea node --test.

/* ---------- Navegación por pila ----------
   Una entrada de historia con `{ vk: "session", sid }` es una sesión empujada encima del tablero; `{ vk: "base" }` es
   el tablero debajo. Cada función devuelve qué hacer con `history`: `push`, `replace` (con `state` y `url`; una url
   vacía es la dirección sin hash), `back` o `none`. Quien llama nunca escribe historia desde `popstate`. */

const session = (sid) => ({ vk: "session", sid });

/** Cerrar la sesión: atrás si está empujada (vuelve al tablero sin salir de la app); si no, la dirección sin hash. */
export function navClose(entry) {
  if (entry?.vk === "session") return { op: "back" };
  return { op: "replace", state: entry?.vk === "base" ? { vk: "base" } : null, url: "" };
}

/**
 * Abrir una sesión. En el celular es una pantalla: se empuja. De una sesión a otra se reemplaza, así la pila no
 * crece. En los demás tamaños se reemplaza como siempre (en el monitor el panel no se cierra nunca).
 */
export function navOpen(entry, sid, mode) {
  if (!sid) return navClose(entry);
  if (entry?.vk === "session") return entry.sid === sid ? { op: "none" } : { op: "replace", state: session(sid), url: `#${sid}` };
  if (mode === "phone") return { op: "push", state: session(sid), url: `#${sid}` };
  return { op: "replace", state: null, url: `#${sid}` };
}

/** Después de atrás o adelante: la sesión que queda abierta. Sin marca (entradas de antes) manda el hash. */
export function navPop(entry, hash) {
  if (entry?.vk === "session") return entry.sid;
  if (entry?.vk === "base") return "";
  return decodeURI(String(hash ?? "").replace(/^#/, ""));
}

/** Al cargar en el celular con una sesión en la dirección: la base debajo y la sesión encima, así atrás no sale. */
export function navBoot(mode, sel, entry) {
  if (mode !== "phone" || !sel || entry?.vk === "session") return [];
  return [{ op: "replace", state: { vk: "base" }, url: "" }, { op: "push", state: session(sel), url: `#${sel}` }];
}

/* ---------- El tablero como paginador ---------- */
/** La página que se ve: la más cerca del desplazamiento, dentro del rango. */
export function pagerIndex(scrollLeft, pageWidth, count) {
  if (!(pageWidth > 0) || !(count > 0)) return 0;
  return Math.max(0, Math.min(count - 1, Math.round(scrollLeft / pageWidth)));
}
/** El nombre corto de cada columna en las pestañas del paginador. */
export const PAGER_LABELS = { working: "Trabajando", decide: "Decidir", review: "Revisar", waiting: "Esperando", done: "Terminadas" };

/* ---------- Deslizar una fila ---------- */
/** Cuánto hay que correr una fila para que quede abierta al soltarla. */
export const SWIPE_OPEN_PX = 56;
const SLOP = 10;
/**
 * Al empezar a mover el dedo: `wait` hasta 10 px; después el eje queda trabado. Más vertical que horizontal es el
 * scroll (`pass`); hacia la derecha con la fila cerrada no hay nada que mostrar (`pass`); si no, es un deslizamiento.
 */
export function swipeStart(dx, dy, open) {
  if (Math.hypot(dx, dy) < SLOP) return "wait";
  if (Math.abs(dy) >= Math.abs(dx)) return "pass";
  if (dx > 0 && !open) return "pass";
  return "swipe";
}
/** Dónde queda la fila: desde donde estaba (`base`, 0 o abierta), entre cerrada y el ancho de los botones. */
export function swipeOffset(dx, base, max) {
  return Math.max(-max, Math.min(0, base + dx));
}
/** Al soltar: abierta si pasó el umbral (y hay botones); si no, vuelve. */
export function swipeEnd(offset, max) {
  return max > 0 && offset <= -Math.min(SWIPE_OPEN_PX, max) ? "open" : "close";
}
/**
 * Los botones que aparecen al deslizar, con el estado manual que ponen. Una terminada sola (sin estado manual)
 * no tiene nada que sacar, las archivadas no se marcan y lo que espera un permiso o una respuesta tampoco.
 */
export function swipeActions(c) {
  // Con un pedido abierto el centro la deja en Decidir aunque se marque: el gesto mentiría. Primero se contesta.
  if (c.archived || c.pending?.actionable) return [];
  const done = { id: "done", label: "Terminada", state: "done", tone: "done", toast: "Marcada como terminada" };
  if (c.col === "done") return c.manual?.state === "done" ? [{ id: "reopen", label: "Reabrir", state: null, tone: "neutral", toast: "Reabierta" }] : [];
  if (c.col === "waiting") return [{ id: "resume", label: "Retomar", state: null, tone: "neutral", toast: "Ya no está esperando" }, done];
  return [{ id: "waiting", label: "Esperar", state: "waiting", tone: "waiting", toast: "Esperando a otros" }, done];
}
/** Lo que repone «Deshacer»: el estado manual y la nota de antes. */
export function undoOf(c) {
  return { state: c.manual?.state ?? null, note: c.manual?.note ?? "" };
}

/* ---------- La barra inferior ---------- */
const OWN_TAB = { home: "home", board: "board", list: "board", activity: "activity" };
/** Qué botón de la barra inferior va marcado (las vistas sin botón propio viven en «Más») y el número de la Bandeja. */
export function tabbarState(view, counts) {
  return { active: OWN_TAB[view] ?? "more", badge: counts?.decide ?? 0 };
}

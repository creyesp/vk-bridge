// Ayudas puras para dibujar la conversación de una sesión (las testea node --test).
import { cardState, PRIORITY_LABELS } from "./board.js";

const LABELS = {
  Bash: "Ejecutó", Read: "Leyó", Edit: "Editó", MultiEdit: "Editó", Write: "Escribió", NotebookEdit: "Editó",
  Grep: "Buscó", Glob: "Buscó", WebFetch: "Leyó la web", WebSearch: "Buscó en la web", Agent: "Subagente", Task: "Subagente",
  TodoWrite: "Plan", Skill: "Skill", AskUserQuestion: "Preguntó", ToolSearch: "Cargó herramientas",
};

export function toolLabel(name) {
  if (LABELS[name]) return LABELS[name];
  const m = /^mcp__.+?__(.+)$/.exec(name);
  return m ? m[1] : name;
}

export function duration(ms) {
  const s = Math.max(1, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ${s % 60} s`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

// Qué hizo, como lo dice la app: verbo, y la cosa en singular y en plural.
const PHRASES = {
  Bash: ["ejecutó", "un comando", "comandos"], Read: ["leyó", "un archivo", "archivos"],
  Edit: ["editó", "un archivo", "archivos"], MultiEdit: ["editó", "un archivo", "archivos"], NotebookEdit: ["editó", "un archivo", "archivos"],
  Write: ["escribió", "un archivo", "archivos"], Grep: ["hizo", "una búsqueda", "búsquedas"], Glob: ["hizo", "una búsqueda", "búsquedas"],
  WebFetch: ["leyó", "una página", "páginas"], WebSearch: ["buscó en la web", "una vez", "veces"],
  Agent: ["lanzó", "un subagente", "subagentes"], Task: ["lanzó", "un subagente", "subagentes"],
};
const isPlan = (name) => /(^|__)update_plan$/.test(name) || name === "TodoWrite";
const isWrap = (name) => /(^|__)wrap_up$/.test(name);
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** El resumen de un bloque de pasos plegado: «Ejecutó 3 comandos, leyó un archivo». */
export function stepsSummary(items) {
  const tools = items.filter((x) => x.kind === "tool" && !isWrap(x.name));
  if (!tools.length) return items.length ? "Pensó" : "Pensando";
  const groups = new Map();
  for (const t of tools) {
    const key = PHRASES[t.name] ? PHRASES[t.name].join("|") : isPlan(t.name) ? "plan" : `other:${toolLabel(t.name)}`;
    groups.set(key, (groups.get(key) ?? 0) + 1);
  }
  const phrases = [...groups].map(([key, n]) => {
    if (key === "plan") return "actualizó el plan";
    if (key.startsWith("other:")) { const name = key.slice(6); return n === 1 ? `usó ${name}` : `usó ${name} ${n} veces`; }
    const [verb, one, many] = key.split("|");
    return n === 1 ? `${verb} ${one}` : `${verb} ${n} ${many}`;
  });
  const shown = phrases.slice(0, 3), rest = phrases.length - shown.length;
  const restCount = rest > 0 ? [...groups.values()].slice(3).reduce((a, b) => a + b, 0) : 0;
  const text = shown.join(", ") + (restCount ? ` y ${restCount === 1 ? "una acción más" : `${restCount} acciones más`}` : "");
  return cap(text);
}

/** La lista de tareas como la muestra la app: el último estado que dejaron update_plan (o TodoWrite) y wrap_up. */
export function planState(entries) {
  let items;
  for (const e of entries) {
    if (e.kind !== "tool") continue;
    if (isWrap(e.name) && items) { items = items.map((x) => ({ ...x, status: "completed" })); continue; }
    if (!isPlan(e.name)) continue;
    let inp; try { inp = JSON.parse(e.input); } catch { continue; } // recortada o rota: se ignora
    const list = inp.items ?? inp.todos;
    if (Array.isArray(list)) { items = list.map((x) => ({ content: String(x.content ?? ""), status: String(x.status ?? "pending") })); continue; }
    if (!items) continue;
    items = items.map((x) => ({ ...x }));
    if (inp.advance) {
      const i = items.findIndex((x) => x.status === "in_progress");
      if (i >= 0) items[i].status = "completed";
      const n = items.findIndex((x, j) => j > i && x.status === "pending");
      if (n >= 0) items[n].status = "in_progress";
    }
    for (const d of inp.done ?? []) if (items[d - 1]) items[d - 1].status = "completed";
    if (inp.start && items[inp.start - 1]) items[inp.start - 1].status = "in_progress";
  }
  return items;
}

/** Las líneas «Adjunto: <ruta>» que agrega el agente se muestran como archivos, con el nombre sin la fecha. */
export function splitAttachments(text) {
  const files = [];
  const rest = String(text ?? "").split("\n").filter((l) => {
    const m = /^Adjunto: (.+)$/.exec(l);
    if (!m) return true;
    const base = m[1].split("/").pop() ?? m[1];
    files.push({ path: m[1], name: base.replace(/^\d{8}T\d{6}(-\d+)?-/, "") });
    return false;
  });
  return { text: rest.join("\n").trim(), files };
}

/** Las acciones de la app que tienen sentido como pedido a la sesión; archivar o abrir otra sesión no. */
const APP_ACTIONS = {
  commit: ["Hacer commit", "Hacé el commit."],
  create_pr: ["Crear PR", "Creá la PR."],
  merge: ["Mergear", "Mergeá la PR."],
  verify: ["Verificar", "Verificá los cambios."],
  fix_ci: ["Arreglar CI", "Arreglá el CI."],
  address_comments: ["Atender comentarios", "Atendé los comentarios de la PR."],
  resolve_conflicts: ["Resolver conflictos", "Resolvé los conflictos."],
};

/** El cuadro de cierre de la app (`wrap_up`): resumen, pregunta y botones; cada botón manda su texto a la sesión. */
export function wrapInfo(input) {
  let o; try { o = JSON.parse(input); } catch { return undefined; } // recortada o rota
  if (!o || typeof o !== "object" || typeof o.recap !== "string" || !o.recap.trim()) return undefined;
  const buttons = [];
  for (const a of Array.isArray(o.actions) ? o.actions : []) {
    if (a?.action) { const m = APP_ACTIONS[a.action]; if (m) buttons.push({ label: m[0], text: m[1] }); continue; }
    const label = String(a?.label ?? "").trim();
    if (label) buttons.push({ label, text: label });
  }
  return { recap: o.recap.trim(), ask: typeof o.ask === "string" ? o.ask.trim() : "", buttons };
}

/* ---------- UX etapa 5: el panel de la sesión ---------- */

/** Cuántos mensajes se dibujan al abrir una sesión; «Cargar anteriores» suma otros tantos. */
export const MESSAGE_WINDOW = 60;
const isMessage = (e) => !e.side && (e.kind === "user" || e.kind === "assistant");

/**
 * Desde qué entrada se dibuja la conversación para mostrar los últimos `shown` mensajes (tuyos y del agente).
 * Corta justo después del último mensaje oculto, así el primero que se ve llega con sus pasos. Si un mensaje tuyo
 * queda a pocos mensajes (WINDOW_SLACK) arranca ahí, para ver el turno entero; un turno largo se corta igual.
 * Nunca deja un resultado sin su acción. `hidden` es cuántos mensajes quedan arriba, para «Cargar anteriores».
 */
const WINDOW_SLACK = 10;
export function messageWindow(entries, shown = MESSAGE_WINDOW) {
  const msgs = [];
  entries.forEach((e, i) => { if (isMessage(e)) msgs.push(i); });
  if (msgs.length <= shown) return { start: 0, hidden: 0 };
  const first = msgs.length - shown; // el primer mensaje que se ve, contado en msgs
  let start = msgs[first - 1] + 1;
  for (let m = first; m >= Math.max(0, first - WINDOW_SLACK); m--) {
    const e = entries[msgs[m]];
    if (e.kind === "user") { start = m > 0 ? msgs[m - 1] + 1 : 0; break; }
  }
  // Un resultado de la ventana cuya acción quedó arriba: el corte sube hasta esa acción.
  for (;;) {
    if (start === 0) break;
    const before = new Map();
    for (let i = 0; i < start; i++) if (entries[i].kind === "tool") before.set(entries[i].toolUseId, i);
    let to = start;
    for (let i = start; i < entries.length; i++) if (entries[i].kind === "result" && before.has(entries[i].toolUseId)) to = Math.min(to, before.get(entries[i].toolUseId));
    if (to === start) break;
    start = to;
  }
  return { start, hidden: msgs.filter((i) => i < start).length };
}

const PERMISSION_VERBS = { Bash: "ejecutar", Edit: "editar", MultiEdit: "editar", NotebookEdit: "editar", Write: "escribir", Read: "leer", WebFetch: "leer la web", WebSearch: "buscar en la web" };
/**
 * Qué se acopla arriba del composer: el permiso o la pregunta abiertos. Si no se puede contestar desde acá
 * se acopla igual, con el motivo. Los atajos Y y N son solo para un permiso que se puede contestar.
 */
export function dockFor(c) {
  const p = c?.pending;
  if (!p) return null;
  const actionable = !!p.actionable && !!c.machineConnected;
  const verb = PERMISSION_VERBS[p.tool];
  return {
    kind: p.kind,
    requestId: p.requestId,
    title: p.kind === "permission" ? `Pide permiso para ${verb ?? `usar ${toolLabel(p.tool)}`}` : "Te hace una pregunta",
    count: (c.pendingCount ?? 1) > 1 ? `1 de ${c.pendingCount}` : "",
    detail: p.description ?? "",
    code: p.inputPreview ?? "",
    actionable,
    keys: actionable && p.kind === "permission",
    note: actionable ? "" : !c.machineConnected ? "La máquina está desconectada." : "Contestala en la sesión: la máquina está en modo Presente.",
  };
}

const LIVE = {
  Bash: "Ejecutando", Read: "Leyendo", Edit: "Editando", MultiEdit: "Editando", NotebookEdit: "Editando", Write: "Escribiendo",
  Grep: "Buscando", Glob: "Buscando", WebFetch: "Leyendo la web", WebSearch: "Buscando en la web", Agent: "Con un subagente", Task: "Con un subagente",
};
/**
 * La barra en vivo arriba del composer, mientras la sesión trabaja: el paso en curso (la última acción sin resultado)
 * y cuánto lleva el turno. `stop` es si se puede detener: el centro todavía no sabe interrumpir una sesión.
 */
export function liveStatus(c, entries, now = Date.now()) {
  if (c?.col !== "working" || c.pending || c.error || c.machineConnected === false) return null;
  const es = entries.filter((e) => !e.side);
  let u = -1;
  for (let i = es.length - 1; i >= 0; i--) if (es[i].kind === "user") { u = i; break; }
  const turn = es.slice(u + 1);
  const ms = u >= 0 ? now - Date.parse(es[u].at) : NaN;
  const elapsed = ms > 0 ? duration(ms) : "";
  const last = turn[turn.length - 1];
  let text = es.length ? "Pensando" : "Trabajando";
  if (last?.kind === "tool" && !isWrap(last.name)) {
    const done = turn.some((e) => e.kind === "result" && e.toolUseId === last.toolUseId);
    if (!done) {
      const verb = isPlan(last.name) ? "Actualizando el plan" : LIVE[last.name] ?? `Usando ${toolLabel(last.name)}`;
      text = last.summary && !isPlan(last.name) ? `${verb} ${last.summary}` : verb;
    }
  }
  return { text, elapsed, stop: false };
}

/** Cuánto tiene que estar a la vista un permiso antes de que Y o N lo contesten (el siguiente de «1 de 3» aparece bajo el dedo). */
export const DOCK_KEY_DELAY_MS = 600;
/**
 * Y aprueba y N rechaza el permiso acoplado; nunca con el foco en un campo, un menú o un diálogo abiertos, ni con
 * modificadores, ni con una respuesta en camino (`busy`), ni con un pedido que lleva menos de DOCK_KEY_DELAY_MS a la vista.
 */
export function dockKey(e, ctx) {
  if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return null;
  if (ctx.typing || ctx.field || ctx.menu || ctx.dialog || ctx.busy || !ctx.dock?.keys) return null;
  if (!(ctx.shownMs >= DOCK_KEY_DELAY_MS)) return null;
  const k = String(e.key).toLowerCase();
  return k === "y" ? "allow" : k === "n" ? "deny" : null;
}

const STATE_LABELS = { working: "Trabajando", decide: "Decidir", review: "Revisar", waiting: "Esperando a otros", done: "Terminada", error: "Falló" };
/**
 * La cabecera del panel: línea 1, estado y título; línea 2, los datos. Las acciones de la sesión van como íconos
 * (si entran) y siempre también en ⋯, que en el celular es el único lugar donde están.
 */
export function sessionHeader(c, { archived = false } = {}) {
  const state = cardState(c);
  const meta = [{ k: "project", text: c.project }, { k: "machine", text: c.machine }];
  if (c.machineConnected === false) meta.push({ k: "offline", text: "desconectada" });
  meta.push({ k: "agent", text: c.agent === "claude" ? "Claude" : "Codex" });
  if (c.origin) meta.push({ k: "origin", text: c.origin === "app" ? "app" : "terminal" });
  if (c.detected) meta.push({ k: "detected", text: "sin hooks" });
  if (c.scheduled) meta.push({ k: "scheduled", text: `programada: ${c.scheduled}` });
  if (c.loop) meta.push({ k: "loop", text: "con loop" });
  if (c.branch) meta.push({ k: "branch", text: c.branch });
  if (c.manual?.state === "waiting" && c.manual.note) meta.push({ k: "note", text: `Espera: ${c.manual.note}` });
  const waiting = c.manual?.state === "waiting", done = c.manual?.state === "done";
  // La terminal: solo sesiones vivas en el tmux de vk, con su máquina conectada.
  const term = c.viaTmux && !c.resumable && c.machineConnected !== false && !archived;
  const icons = [
    ...(term ? [{ id: "terminal", label: "Terminal de la sesión", pressed: false }] : []),
    ...(archived ? [] : [{ id: "priority", label: `Prioridad: ${PRIORITY_LABELS[c.priority] ?? "Sin"}`, pressed: !!c.priority }]),
    { id: "waiting", label: waiting ? "Quitar «Esperando a otros»" : "Esperando a otros…", pressed: waiting },
    { id: "done", label: done ? "Quitar «Terminada»" : "Marcar terminada", pressed: done },
  ];
  const menu = [...icons, { id: "coordinator", label: c.coordinator ? "Dejar de coordinar" : "Es coordinadora" }];
  if (c.coordinator) menu.push({ id: "idea", label: "Anotar una idea" });
  return { state, stateLabel: STATE_LABELS[state], title: String(c.title ?? "").replace(/^\[(Claude|Codex)\] /, ""), meta, icons, menu };
}

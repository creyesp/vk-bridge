// Decisiones del tablero que no dependen del DOM (las testea node --test).
import { sessionTree } from "./tree.js";

/** Qué estado manual pone soltar una tarjeta en una columna; null si no cambia nada. «Trabajando» lo decide la sesión. */
export function dropAction(card, to) {
  if (to === card.col || to === "working") return null;
  if (to === "waiting" || to === "done") return card.manual?.state === to ? null : { state: to };
  if (to === "yours") return card.manual ? { state: null } : null;
  return null;
}

/** En «Te toca»: «Decidir» si espera algo tuyo (un permiso, una pregunta o la pregunta del cierre); si no, «Revisar». */
export function yoursKind(card) {
  return card.pending || card.asks ? "action" : "replied";
}

/** Prioridades en orden, con su texto. Sin prioridad va al final. */
export const PRIORITY_LABELS = { high: "Alta", medium: "Media", low: "Baja" };
const RANK = { high: 0, medium: 1, low: 2 };
const rank = (c) => RANK[c.priority] ?? 3;
const recent = (a, b) => String(b.updatedAt ?? "").localeCompare(String(a.updatedAt ?? ""));

/** Los órdenes que ofrece el tablero dentro de cada columna. */
export const SORTS = { priority: "Prioridad", recent: "Más reciente", oldest: "Más vieja", project: "Proyecto" };

/** Una copia ordenada: por prioridad, por fecha o por proyecto; el desempate es siempre lo más reciente arriba. */
export function sortCards(cards, by) {
  const cmp = {
    priority: (a, b) => rank(a) - rank(b) || recent(a, b),
    recent,
    oldest: (a, b) => -recent(a, b),
    project: (a, b) => String(a.project).localeCompare(String(b.project)) || rank(a) - rank(b) || recent(a, b),
  }[by] ?? recent;
  // Lo fijado desde el menú «⋯» va arriba, con cualquier orden.
  return [...cards].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || cmp(a, b));
}

/**
 * La vista «Coordinadoras»: cada sesión marcada como coordinadora con todas sus descendientes
 * (hijas, nietas…) de la misma máquina, repartidas por columna y en el orden elegido.
 */
export function coordinatorGroups(all, by) {
  const kidsOf = (p) => all.filter((x) => x.machine === p.machine && x.parentSessionId === p.sessionId);
  return sortCards(all.filter((c) => c.coordinator), by).map((coord) => {
    const seen = new Set([coord.sessionId]), out = [];
    const walk = (p) => { for (const k of kidsOf(p)) if (!seen.has(k.sessionId)) { seen.add(k.sessionId); out.push(k); walk(k); } };
    walk(coord);
    const byCol = { working: [], yours: [], waiting: [], done: [] };
    for (const k of sortCards(out, by)) (byCol[k.col] ?? byCol.working).push(k);
    return { coord, total: out.length, byCol };
  });
}

/**
 * Para «+» en un proyecto de la barra lateral: la máquina y la carpeta de su sesión más reciente,
 * prefiriendo una máquina conectada. Un worktree de Claude se cambia por la carpeta del repo.
 */
export function newSessionDefaults(cards, project) {
  const xs = cards.filter((c) => c.project === project && c.cwd).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  const c = xs.find((x) => x.machineConnected) ?? xs[0];
  if (!c) return {};
  return { machine: c.machine, cwd: c.cwd.replace(/\/\.claude\/worktrees\/[^/]+.*$/, "") };
}

/** Lo que se ve de un borrador: su nombre o la primera línea del pedido. */
export function draftTitle(d) {
  return String(d.title || "").trim() || String(d.prompt ?? "").split("\n")[0].trim().slice(0, 120);
}
/** Un filtro es una lista de valores (vacía = todos); un valor suelto también se acepta. */
const vals = (v) => (Array.isArray(v) ? v : v ? [v] : []);
const passes = (v, x) => { const xs = vals(v); return !xs.length || xs.includes(x); };
/** Dentro de un filtro alcanza con uno de sus valores; entre filtros tienen que cumplirse todos. */
export function matchesFilters(c, f, q) {
  const s = String(q ?? "").trim().toLowerCase();
  return passes(f.status, c.col) && passes(f.project, c.project) && passes(f.machine, c.machine) && passes(f.agent, c.agent)
    && (!vals(f.kind).length || vals(f.kind).some((k) => k === "scheduled" ? !!c.scheduled : k === "loop" ? !!c.loop : !c.scheduled && !c.loop))
    && (!s || `${c.title} ${c.project} ${c.branch ?? ""} ${c.machine}`.toLowerCase().includes(s));
}
/** Prende o apaga un valor de un filtro (una copia: no toca el original). */
export function toggleFilter(f, key, v) {
  const xs = vals(f[key]);
  return { ...f, [key]: xs.includes(v) ? xs.filter((x) => x !== v) : [...xs, v] };
}
export function filtersActive(f) { return Object.values(f).some((v) => vals(v).length); }
/** El único valor de un filtro, si hay exactamente uno (para prellenar). */
export function onlyValue(f, key) { const xs = vals(f[key]); return xs.length === 1 ? xs[0] : undefined; }

/** Los borradores con los filtros del tablero (proyecto, máquina, búsqueda), lo más nuevo arriba. */
export function visibleDrafts(drafts, f, q) {
  const s = String(q ?? "").trim().toLowerCase();
  return drafts
    .filter((d) => passes(f.project, d.project) && passes(f.machine, d.machine)
      && (!s || `${d.title} ${d.prompt} ${d.project}`.toLowerCase().includes(s)))
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}
/** Los borradores colgados de una coordinadora. */
export function draftsOf(drafts, coord) {
  return drafts.filter((d) => d.parent?.machine === coord.machine && d.parent?.sessionId === coord.sessionId);
}

/** La parte «Pendiente» del historial: de lo más urgente a las ideas sin arrancar. */
export function pendingGroups(cards, drafts) {
  const by = (pred) => sortCards(cards.filter(pred), "priority");
  return [
    { key: "action", label: "Decidir", items: by((c) => c.col === "yours" && yoursKind(c) === "action") },
    { key: "replied", label: "Revisar", items: by((c) => c.col === "yours" && yoursKind(c) === "replied") },
    { key: "waiting", label: "Esperando a otros", items: by((c) => c.col === "waiting") },
    { key: "working", label: "Trabajando", items: by((c) => c.col === "working") },
    { key: "drafts", label: "Ideas sin arrancar", items: [...drafts].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))) },
  ].filter((g) => g.items.length);
}

/** «Mover debajo de»: sesiones de la misma máquina que no sean ella ni sus descendientes. Coordinadoras primero, después su proyecto. */
export function parentCandidates(cards, card) {
  const same = cards.filter((c) => c.machine === card.machine);
  const below = new Set([card.sessionId]);
  for (let grew = true; grew;) { grew = false; for (const c of same) if (c.parentSessionId && below.has(c.parentSessionId) && !below.has(c.sessionId)) { below.add(c.sessionId); grew = true; } }
  const rankOf = (c) => (c.coordinator ? 0 : c.project === card.project ? 1 : 2);
  return same.filter((c) => !below.has(c.sessionId)).sort((a, b) => rankOf(a) - rankOf(b) || String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

/** Si una tarjeta o un borrador es del workspace elegido (sin dato, es del principal). */
export function inWorkspace(x, ws) { return (x.workspace ?? "main") === ws; }
/** Las cuentas de Claude que todavía no tienen workspace; con un solo workspace no hay nada que preguntar. */
export function accountsToAsk(accounts, workspaces) {
  return workspaces.length > 1 ? accounts.filter((a) => !a.workspace) : [];
}

/**
 * La barra lateral: primero las carpetas del workspace (cada sesión en la suya, o en la de su madre si no tiene),
 * con sus hijas debajo; después el resto, por proyecto.
 */
export function sideGroups(cards, folders, ws, compare) {
  const mine = folders.filter((f) => f.workspace === ws);
  const ids = new Set(mine.map((f) => f.id));
  const byKey = new Map(cards.map((c) => [`${c.machine}/${c.sessionId}`, c]));
  const folderOf = (c) => {
    const seen = new Set();
    for (let x = c; x && !seen.has(x); x = x.parentSessionId ? byKey.get(`${x.machine}/${x.parentSessionId}`) : undefined) {
      seen.add(x);
      if (x.folder && ids.has(x.folder)) return x.folder;
    }
    return undefined;
  };
  const inFolder = new Map(mine.map((f) => [f.id, []]));
  const rest = [];
  for (const c of cards) { const f = folderOf(c); if (f) inFolder.get(f).push(c); else rest.push(c); }
  return {
    folders: mine.map((folder) => ({ folder, items: sessionTree(inFolder.get(folder.id), compare).flatMap((g) => g.items) })),
    projects: sessionTree(rest, compare),
  };
}

/** Las vistas donde el panel de sesiones ayuda a moverse; en las de resumen (Historial, Actividad) queda oculto. */
const SIDE_BY_VIEW = { home: true, board: true, list: true, coord: true, history: false, activity: false, sched: false };
/** Si se ve el panel de sesiones en una vista: lo que eligió la persona para esa vista, si no el de la vista. */
export function sideVisible(view, prefs) {
  if (prefs?.hidden) return false;
  return typeof prefs?.[view] === "boolean" ? prefs[view] : SIDE_BY_VIEW[view] ?? true;
}

/**
 * El botón del panel: si se ve, lo oculta en todas las vistas (es para ganar ancho); si no, lo muestra en esta
 * y vuelve a lo de cada vista en las demás.
 */
export function toggleSide(view, prefs) {
  return sideVisible(view, prefs) ? { ...prefs, hidden: true } : { [view]: true };
}

/** Los chips de Proyecto: solo los que tienen algo abierto (trabajando, te toca o esperando), más los que ya están elegidos. */
export function filterProjects(cards, selected) {
  const ps = new Set([...cards.filter((c) => c.col !== "done").map((c) => c.project), ...vals(selected)]);
  return [...ps].sort((a, b) => a.localeCompare(b));
}

/** Qué chips de Proyecto se ven en la fila: los elegidos, después los de más sesiones abiertas, hasta `limit`; el resto, a «+N más». */
export function splitChips(projects, selected, cards, limit) {
  const sel = vals(selected);
  const open = new Map();
  for (const c of cards) if (c.col !== "done") open.set(c.project, (open.get(c.project) ?? 0) + 1);
  const order = [...projects].sort((a, b) => Number(sel.includes(b)) - Number(sel.includes(a)) || (open.get(b) ?? 0) - (open.get(a) ?? 0) || a.localeCompare(b));
  const shown = order.slice(0, Math.max(limit, sel.length));
  return { shown, rest: [...projects].filter((p) => !shown.includes(p)).sort((a, b) => a.localeCompare(b)) };
}

/** ⌥⌘1…9 (o Alt+Ctrl en Linux y Windows): el workspace en esa posición. Se mira la tecla física: ⌥ cambia el carácter. */
export function wsForShortcut(e, workspaces) {
  if (!e.altKey || !(e.metaKey || e.ctrlKey) || e.shiftKey) return undefined;
  const m = /^Digit([1-9])$/.exec(e.code ?? "");
  return m ? workspaces[Number(m[1]) - 1]?.id : undefined;
}

/** Los chips de Máquina: las que tienen sesiones en lo que se ve (el workspace elegido), más las ya elegidas. */
export function filterMachines(cards, machines, selected) {
  const has = new Set([...cards.map((c) => c.machine), ...vals(selected)]);
  return machines.map((m) => m.name).filter((n) => has.has(n));
}

/** La Home del workspace: lo que pide algo de vos primero, después coordinadoras, ideas y lo reciente; sin repetir y con tope. */
export function homeSections(cards, drafts, limit = 6) {
  const used = new Set();
  const take = (xs) => { const out = xs.filter((c) => !used.has(c.sessionId)).slice(0, limit); for (const c of out) used.add(c.sessionId); return out; };
  const recent = (a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt));
  const yours = cards.filter((c) => c.col === "yours").sort(recent);
  return [
    { key: "action", label: "Decidir", items: take(yours.filter((c) => yoursKind(c) === "action")) },
    { key: "replied", label: "Revisar", items: take(yours.filter((c) => yoursKind(c) === "replied")) },
    { key: "coord", label: "Coordinadoras", items: take(cards.filter((c) => c.coordinator && c.col !== "done").sort(recent)) },
    { key: "ideas", label: "Ideas sin arrancar", items: [...drafts].sort(recent).slice(0, limit) },
    { key: "recent", label: "Recientes", items: take([...cards].sort(recent)) },
  ].filter((s) => s.items.length);
}
/** Las carpetas para arrancar en una máquina: la más reciente de cada proyecto (el repo, no el worktree). */
export function homeFolders(cards, machine, limit = 8) {
  const seen = new Map();
  for (const c of [...cards].filter((x) => x.machine === machine && x.cwd).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))) {
    if (!seen.has(c.project)) seen.set(c.project, c.cwd.replace(/\/\.claude\/worktrees\/[^/]+.*$/, ""));
  }
  return [...seen].slice(0, limit).map(([project, cwd]) => ({ project, cwd }));
}

const DAYS = ["domingos", "lunes", "martes", "miércoles", "jueves", "viernes", "sábados", "domingos"];
/** La frecuencia de una tarea programada en palabras, solo para las formas que no dejan dudas; si no, el cron tal cual. */
export function cronText(cron) {
  const s = String(cron ?? "").trim();
  if (!s) return "Sin frecuencia";
  const tz = /^CRON_TZ=(\S+)\s+(.*)$/.exec(s);
  const expr = tz ? tz[2] : s, zone = tz ? ` (${tz[1]})` : "";
  const m = /^(\d{1,2}) (\d{1,2}) \* \* (\*|1-5|[0-7])$/.exec(expr);
  if (!m || +m[1] > 59 || +m[2] > 23) return s;
  const at = `a las ${m[2].padStart(2, "0")}:${m[1].padStart(2, "0")}`;
  const when = m[3] === "*" ? "Todos los días" : m[3] === "1-5" ? "De lunes a viernes" : `Los ${DAYS[+m[3]]}`;
  return `${when} ${at}${zone}`;
}
/** Las ejecuciones de tareas programadas no van al tablero: tienen su propia vista. */
export function withoutScheduled(cards) { return cards.filter((c) => !c.scheduled); }
/** Busca una tarjeta por `máquina/sesión` entre las del tablero y las ejecuciones de las tareas programadas. */
export function findCard(cards, schedules, sid) {
  const key = (c) => `${encodeURIComponent(c.machine)}/${encodeURIComponent(c.sessionId)}`;
  return cards.find((c) => key(c) === sid) ?? (schedules ?? []).flatMap((t) => t.runs ?? []).find((c) => key(c) === sid);
}
/** `máquina/tarea` de las tareas programadas con alguna ejecución que te pide algo: el riel y la tarjeta lo marcan. */
export function scheduledAttention(cards) {
  return new Set(cards.filter((c) => c.scheduled && (c.col === "yours" || c.pending)).map((c) => `${c.machine}/${c.scheduled}`));
}
/** Los workspaces con alguna sesión que te pide algo (te toca o tiene un pedido pendiente): el selector los marca con un punto. */
export function workspacesNeedingYou(cards) {
  return new Set(cards.filter((c) => c.manual?.state !== "done" && (c.col === "yours" || c.pending)).map((c) => c.workspace ?? "main"));
}

/** Color de la barra de la app instalada (meta theme-color claro y oscuro): el tema elegido en el riel gana sobre el del sistema. */
export function themeBarColors(choice) {
  const C = { light: "#ffffff", dark: "#0f0f11" }; // el --bg de cada tema en tokens.css
  return choice === "light" || choice === "dark" ? { light: C[choice], dark: C[choice] } : C;
}

/** Cómo se reconoce una columna entre redibujos: Decidir y Revisar comparten data-key y se distinguen por data-kind. */
function colId(c) {
  if (c.dataset.key) return c.dataset.kind ? `${c.dataset.key}/${c.dataset.kind}` : c.dataset.key;
  return c.classList.contains("drafts") ? "drafts" : null;
}
/** La posición del tablero antes de redibujarlo: el scroll del carril y el de cada columna (Borradores es «drafts»). */
export function boardScroll(board) {
  if (!board) return null;
  const cols = {};
  for (const c of board.querySelectorAll(".col")) {
    const key = colId(c);
    const body = c.querySelector(".colbody");
    if (key && body) cols[key] = body.scrollTop;
  }
  return { left: board.scrollLeft, cols };
}
/** Repone en el tablero nuevo la posición guardada con boardScroll. */
export function restoreBoardScroll(board, snap) {
  if (!board || !snap) return;
  board.scrollLeft = snap.left;
  for (const c of board.querySelectorAll(".col")) {
    const key = colId(c);
    const body = c.querySelector(".colbody");
    if (key && body && snap.cols[key] !== undefined) body.scrollTop = snap.cols[key];
  }
}

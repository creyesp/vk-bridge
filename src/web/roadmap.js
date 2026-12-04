// Lo que decide qué mostrar en la pestaña Roadmap. Puro, sin DOM: board.html solo dibuja.
// `today` siempre llega como día YYYY-MM-DD.

const OPEN_OUT = ["done", "cancelled"];
const isOpen = (t) => !t.archived && !OPEN_OUT.includes(t.status);
const of = (i, tasks) => tasks.filter((t) => t.initiativeId === i.id && !t.archived);
const dayOf = (iso) => String(iso).slice(0, 10);
const DAY = 864e5;
const toMs = (d) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
const addDays = (d, n) => new Date(toMs(d) + n * DAY).toISOString().slice(0, 10);

export const daysLeft = (day, today) => Math.round((toMs(day) - toMs(today)) / DAY);

/** % de un proyecto: hechas sobre todas menos las canceladas. Las continuas no tienen. */
export function pct(initiative, tasks) {
  if (initiative.kind === "continuous") return null;
  const v = of(initiative, tasks).filter((t) => t.status !== "cancelled");
  return v.length ? Math.round((100 * v.filter((t) => t.status === "done").length) / v.length) : 0;
}

/** Panel de atención: lo que espera a alguien, lo listo para prender y lo que espera a terceros. */
export function attention(tasks, initiatives, who = "person:cesar") {
  const row = (x, kind) => ({ ...x, kind });
  const openTasks = tasks.filter(isOpen);
  const openInis = initiatives.filter((i) => !i.archived && i.horizon !== "done");
  const bySince = (a, b) => String(a.waitingOn.since).localeCompare(String(b.waitingOn.since));
  const waitingFor = (match) => [
    ...openInis.filter((i) => i.waitingOn && match(i.waitingOn.who)).map((i) => row(i, "initiative")),
    ...openTasks.filter((t) => t.waitingOn && match(t.waitingOn.who)).map((t) => row(t, "task")),
  ].sort(bySince);
  const readyAt = (t) => String(t.closedAt || t.updatedAt || "");
  return {
    waiting: waitingFor((w) => w === who),
    ready: tasks.filter((t) => !t.archived && t.status === "dark").map((t) => row(t, "task")).sort((a, b) => readyAt(a).localeCompare(readyAt(b))),
    external: waitingFor((w) => w.startsWith("external:")),
  };
}

/** Las próximas tareas de una iniciativa: primero lo que espera, después por fecha objetivo. */
export function nextTasks(initiative, tasks, n = 3) {
  return of(initiative, tasks).filter(isOpen)
    .sort((a, b) => (!!b.waitingOn - !!a.waitingOn) || (a.targetDate || "9").localeCompare(b.targetDate || "9"))
    .slice(0, n);
}

/** Sin nada empezado: todas planeadas (o canceladas), o ninguna tarea. */
export const notStarted = (initiative, tasks) => of(initiative, tasks).every((t) => t.status === "todo" || t.status === "cancelled");

/** Rango de la barra en la línea de tiempo. */
export function barRange(initiative, tasks, today) {
  const ts = of(initiative, tasks);
  const targets = ts.map((t) => t.targetDate).filter(Boolean).sort();
  const lastTarget = targets.at(-1) ?? initiative.targetDate ?? null;
  if (notStarted(initiative, tasks)) return { start: today, end: lastTarget && lastTarget > today ? lastTarget : addDays(today, 28), target: null, ghost: true };
  const start = ts.map((t) => dayOf(t.createdAt)).sort()[0] ?? today;
  const end = ts.some(isOpen) ? today : (ts.map((t) => t.closedAt && dayOf(t.closedAt)).filter(Boolean).sort().at(-1) ?? today);
  const tg = [lastTarget, initiative.targetDate].filter(Boolean).sort().at(-1) ?? null;
  return { start, end, target: tg && tg > end ? tg : null, ghost: false };
}

/** Lo planeado: tareas por arrancar con fecha (círculos) y cuántas sin fecha. */
export function plannedMarks(initiative, tasks) {
  const todo = of(initiative, tasks).filter((t) => t.status === "todo");
  return { dated: todo.filter((t) => t.targetDate).map((t) => ({ taskId: t.id, date: t.targetDate })), undated: todo.filter((t) => !t.targetDate).length };
}

/** Grupos de la línea de tiempo: un objetivo vivo por grupo, y al final «Sin objetivo». */
export function timelineGroups(objectives, initiatives, frontFilter) {
  const visible = initiatives.filter((i) => !i.archived && i.horizon !== "done" && (!frontFilter || i.front === frontFilter));
  const live = objectives.filter((o) => !o.archived);
  const used = new Set();
  const groups = live.map((o) => {
    const inis = visible.filter((i) => i.objectiveId === o.id);
    inis.forEach((i) => used.add(i.id));
    return { objective: o, initiatives: inis, ideas: frontFilter ? [] : o.ideas };
  }).filter((g) => g.initiatives.length || g.ideas.length);
  const rest = visible.filter((i) => !used.has(i.id));
  if (rest.length) groups.push({ objective: null, initiatives: rest, ideas: [] });
  return groups;
}

/** Columnas de Ahora · Próximo · Después. */
export function horizonColumns(initiatives) {
  const col = (h) => initiatives.filter((i) => !i.archived && i.horizon === h).sort((a, b) => a.order - b.order);
  return { now: col("now"), next: col("next"), later: col("later") };
}

/** Bandeja «sin asignar» de un producto. */
export function trayFor(product, tasks, tray) {
  return {
    tasks: tasks.filter((t) => t.productId === product.id && !t.initiativeId && !t.archived),
    sessions: tray.filter((s) => s.productId === product.id),
  };
}

/** Un frente que ya no está en la lista del producto se muestra como «otro». */
export const frontLabel = (product, front) => ({ name: front, known: product.fronts.includes(front) });

export function milestoneState(m, today) {
  return m.status === "planned" && m.date < today ? "overdue" : m.status;
}

/** Sugerir pasarla a Hecha: un proyecto sin nada abierto, o casi terminado y fuera de «Ahora». */
export function suggestClose(initiative, tasks) {
  if (initiative.kind !== "project" || initiative.horizon === "done") return false;
  const ts = of(initiative, tasks), open = ts.filter(isOpen);
  if (!ts.length) return false;
  if (!open.length) return true;
  return initiative.horizon !== "now" && pct(initiative, tasks) >= 90;
}

/** «Espera a» partido para el formulario: a quién (nadie, César, persona, tercero, frente) y su nombre. */
export function whoParts(who) {
  if (!who) return { kind: "none", name: "" };
  if (who === "person:cesar") return { kind: "cesar", name: "" };
  const k = who.indexOf(":");
  return { kind: who.slice(0, k), name: who.slice(k + 1) };
}
/** Lo inverso: arma el `who` desde el formulario; sin nombre (salvo César) no espera a nadie. */
export function whoFrom(kind, name) {
  if (kind === "cesar") return "person:cesar";
  const n = String(name ?? "").trim();
  return kind === "none" || !n ? null : `${kind}:${n}`;
}

/** Iniciativas que ofrece el panel de una sesión: las del producto de su proyecto, o las del primero del workspace. */
export function initiativesForSession(products, initiatives, project, workspace) {
  const live = products.filter((p) => !p.archived && p.workspace === workspace);
  const p = live.find((x) => x.projects.includes(project)) ?? live[0];
  return p ? initiatives.filter((i) => i.productId === p.id && !i.archived) : [];
}

/** Lo que un formulario manda al guardar: solo los campos que la persona cambió (así no revierte ni bloquea lo que cambió otro). */
export function changedOnly(initial, current) {
  return Object.fromEntries(Object.entries(current).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(initial[k])));
}

/**
 * Trae el roadmap con caché de 30 s. Un pedido nunca corre en paralelo con otro: si llega uno forzado (una escritura)
 * o de otro workspace mientras otro viaja, corre apenas termina, y su respuesta es la que queda.
 * Un fallo también espera los 30 s y conserva lo último que se trajo.
 */
export function createLoader({ fetchJson, onDone, now = () => Date.now(), ttl = 30_000 }) {
  const state = { data: null, dataKey: null, lastKey: null, lastAt: -Infinity, loading: false, failed: false, pending: null };
  function load(key, force = false) {
    if (state.loading) {
      if (force || key !== state.lastKey) state.pending = { key, force: force || !!state.pending?.force };
      return;
    }
    if (!force && state.lastKey === key && now() - state.lastAt < ttl) return;
    state.loading = true; state.lastKey = key;
    fetchJson(key).then((d) => { state.data = d; state.dataKey = key; state.failed = false; }, () => { state.failed = true; })
      .finally(() => {
        state.loading = false; state.lastAt = now();
        const p = state.pending; state.pending = null;
        onDone(force);
        if (p) load(p.key, true);
      });
  }
  return { state, load, current: (key) => (state.dataKey === key ? state.data : null) };
}

/** Si el refresco del tablero se salta el redibujo del roadmap: no con un formulario abierto, el foco en uno o un arrastre en curso. */
export const holdRedraw = ({ force, editing, dragging, focusInForm }) => !force && (editing || dragging || focusInForm);

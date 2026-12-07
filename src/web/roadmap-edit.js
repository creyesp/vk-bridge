// Edición del roadmap desde el tablero: formularios y acciones. Cada acción es una operación de /api/roadmap.
// Lo que decide algo (cómo se arma «espera a», qué iniciativas ofrece una sesión) está en roadmap.js, con tests.
import { whoParts, whoFrom, trayFor, changedOnly } from "/web/roadmap.js";

const TASK_TYPES = { feature: "Funcionalidad", improvement: "Mejora", fix: "Arreglo", refactor: "Refactor", chore: "Mantenimiento", docs: "Documentación" };
const KINDS = { project: "Proyecto", continuous: "Continua" };
const MS_STATUS = { planned: "Planeado", done: "Cumplido", missed: "No se cumplió" };
const WHO = [["none", "Nadie"], ["cesar", "César"], ["person", "Otra persona"], ["external", "Un tercero"], ["front", "Otro frente"]];
const LOCK_LABELS = { title: "título", status: "estado", type: "tipo", initiativeId: "iniciativa", front: "frente", waitingOn: "espera a", blockedBy: "bloqueada por", targetDate: "fecha", note: "nota" };
const list = (s) => String(s ?? "").split(",").map((x) => x.trim()).filter(Boolean);

export function makeEditor(rm, ctx) {
  const { el } = ctx;
  const { op, ui, h, btn, HZ, STATUS_LABELS, rerender } = rm;
  const isOpen = (key) => ui.edit === key;
  const toggle = (key) => { ui.edit = ui.edit === key ? null : key; ui.focusNext = !!ui.edit; rerender(true); };
  const close = () => { ui.edit = null; };

  /* ---------- Formulario genérico ---------- */
  /**
   * Elegir uno de una lista sin <select> nativo (UX etapa 8): un botón con lo elegido que abre el menú del tablero
   * (en el celular, una hoja). Devuelve [botón, leer el valor].
   */
  function choice(options, value, label, onPick) {
    let cur = options.some(([v]) => v === value) ? value : options[0]?.[0] ?? "";
    const b = el("button", "rm-pick"); b.type = "button"; b.setAttribute("aria-haspopup", "true");
    if (label) b.setAttribute("aria-label", label);
    const txt = el("span");
    b.append(txt, ctx.svg?.("chev") ?? "");
    const paint = () => { txt.textContent = options.find(([v]) => v === cur)?.[1] ?? "—"; };
    paint();
    b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); ctx.menu(b, options, cur, (v) => { cur = v; paint(); b.focus({ preventScroll: true }); onPick?.(v); }, label); };
    return [b, () => cur];
  }
  function control(f) {
    if (f.type === "textarea") { const t = el("textarea"); t.rows = 3; t.value = f.value ?? ""; return [t, () => t.value]; }
    if (f.type === "select") return choice(f.options, f.value, f.label);
    if (f.type === "checks") {
      const box = el("div", "rm-checks"), boxes = [];
      for (const [v, l] of f.options) {
        const c = el("input"); c.type = "checkbox"; c.value = v; c.checked = (f.value ?? []).includes(v); boxes.push(c);
        const lab = el("label", "rm-check"); lab.append(c, el("span", null, l)); box.append(lab);
      }
      if (!f.options.length) box.append(el("span", "rm-sub", "No hay nada para elegir."));
      // Lo que ya estaba y la lista no ofrece (una tarea cerrada, una iniciativa) se conserva.
      const hidden = (f.value ?? []).filter((v) => !f.options.some(([o]) => o === v));
      return [box, () => [...hidden, ...boxes.filter((c) => c.checked).map((c) => c.value)]];
    }
    if (f.type === "who") {
      const cur = whoParts(f.value);
      const n = el("input"); n.placeholder = "Nombre"; n.value = cur.name; n.hidden = ["none", "cesar"].includes(cur.kind);
      const [s, kind] = choice(WHO, cur.kind, f.label, (v) => { n.hidden = ["none", "cesar"].includes(v); if (!n.hidden) n.focus(); });
      const row = el("div", "rm-who"); row.append(s, n);
      return [row, () => whoFrom(kind(), n.value)];
    }
    const i = el("input"); i.type = f.type ?? "text"; i.value = f.value ?? ""; if (f.placeholder) i.placeholder = f.placeholder;
    return [i, () => i.value];
  }
  /**
   * Un formulario: `submit(valores, cambiados)` devuelve el resultado de la operación (null si falló, y el formulario queda abierto).
   * `cambiados` trae solo lo que la persona tocó: una edición manda eso y nada más, así no revierte ni bloquea lo que cambió otro.
   */
  function form(fields, label, submit, extra) {
    const f = el("form", "rm-form"), getters = {};
    for (const x of fields) {
      const [c, get] = control(x); getters[x.k] = get;
      const lab = el("label"); lab.append(el("span", null, x.label), c); f.append(lab);
    }
    const read = () => Object.fromEntries(Object.entries(getters).map(([k, g]) => [k, g()]));
    const initial = read();
    const ok = el("button", "rm-btn pri", label); ok.type = "submit";
    const row = h("div", "rm-row", ok, btn("Cancelar", "rm-btn", () => { close(); rerender(true); }), extra ?? "");
    f.append(row);
    f.onsubmit = async (e) => {
      e.preventDefault(); ok.disabled = true;
      const v = read();
      const r = await submit(v, changedOnly(initial, v));
      ok.disabled = false;
      if (r) { close(); document.activeElement?.blur?.(); }
    };
    // Foco solo al abrirlo, no en cada redibujo.
    if (ui.focusNext) { ui.focusNext = false; setTimeout(() => f.querySelector("input,textarea,.rm-pick")?.focus(), 0); }
    return f;
  }
  const opts = (pairs, none) => [...(none ? [["", none]] : []), ...pairs];
  const frontOpts = (p, cur) => opts([...p.fronts, ...(cur && !p.fronts.includes(cur) ? [cur] : [])].map((f) => [f, f]), "Sin frente");
  const day = (v) => v || null;
  const confirmDo = (msg, body) => () => { if (confirm(msg)) op(body); };
  /** Varias operaciones seguidas y una sola recarga; corta en la primera que falla. */
  async function batch(bodies) {
    for (const b of bodies) {
      const r = await ctx.post("/api/roadmap", b);
      if (r.status !== 200) { ui.err = r.data?.reason || `No se pudo guardar (${r.status})`; rm.load(true); return null; }
    }
    ui.err = ""; rm.load(true);
    return { ok: true };
  }

  /* ---------- Productos y frentes ---------- */
  function productButton(p) {
    const box = el("span", "rm-inline");
    box.append(btn("+ Producto", "rm-btn", () => toggle("product:new")));
    if (p) box.append(btn("Producto…", "rm-btn", () => { ui.panel = { kind: "product" }; rerender(true); }));
    if (isOpen("product:new")) box.append(form([
      { k: "name", label: "Nombre" },
      { k: "fronts", label: "Frentes (separados por coma)", placeholder: "Tablero, Centro" },
      { k: "projects", label: "Proyectos de vk (separados por coma)", placeholder: "vk-bridge" },
    ], "Crear producto", async (v) => {
      const r = await op({ op: "product.create", name: v.name, workspace: ctx.ws(), fronts: list(v.fronts), projects: list(v.projects) });
      if (r?.product) localStorage.setItem(`vkb:rm-product:${ctx.ws()}`, r.product.id);
      return r;
    }));
    return box;
  }
  function frontButton(view) {
    const box = el("span", "rm-inline");
    box.append(btn("+ Frente", "rm-btn", () => toggle("front:new")));
    if (isOpen("front:new")) box.append(form([{ k: "name", label: "Frente nuevo" }], "Sumar", (v) => op({ op: "product.update", id: view.p.id, fronts: [...view.p.fronts, v.name.trim()].filter(Boolean) })));
    return box;
  }
  function productPanel(view, pnl) {
    const p = view.p;
    pnl.append(el("h2", null, p.name), el("div", "rm-sub", "Producto del workspace actual"));
    pnl.append(form([
      { k: "name", label: "Nombre", value: p.name },
      { k: "projects", label: "Proyectos de vk (separados por coma) · deciden a qué bandeja va cada sesión", value: p.projects.join(", ") },
    ], "Guardar", (_, c) => op({ op: "product.update", id: p.id, ...("name" in c ? { name: c.name } : {}), ...("projects" in c ? { projects: list(c.projects) } : {}) })));
    pnl.append(el("h3", null, "Frentes"));
    for (const f of p.fronts) {
      const n = view.initiatives.filter((i) => i.front === f).length + view.tasks.filter((t) => t.front === f).length;
      const row = h("div", "rm-tk", el("span", "t", f), el("span", "rm-sub", n ? `${n} lo usan` : "sin uso"),
        btn("Quitar", "rm-btn", confirmDo(`¿Quitar el frente «${f}»? Lo que ya lo usa lo conserva y se ve como «otro».`, { op: "product.update", id: p.id, fronts: p.fronts.filter((x) => x !== f) })));
      pnl.append(row);
    }
    pnl.append(frontButton(view));
    pnl.append(el("h3", null, "Archivar"), btn("Archivar el producto", "rm-btn", confirmDo(`¿Archivar «${p.name}»? Deja de verse en el tablero.`, { op: "product.archive", id: p.id })));
    return pnl;
  }

  /* ---------- Objetivos e ideas ---------- */
  const objectiveFields = (o) => [
    { k: "name", label: "Nombre", value: o?.name },
    { k: "desc", label: "Descripción", type: "textarea", value: o?.desc },
    { k: "targetDate", label: "Fecha (vacía = siempre activo)", type: "date", value: o?.targetDate ?? "" },
  ];
  function objectiveCreate(view) {
    const box = el("div", "rm-ob rm-new");
    if (!isOpen("objective:new")) { box.append(btn("+ Objetivo", "rm-btn", () => toggle("objective:new"))); return box; }
    box.append(el("h3", null, "Objetivo nuevo"), form(objectiveFields(null), "Crear objetivo", (v) =>
      op({ op: "objective.create", productId: view.p.id, name: v.name, desc: v.desc, targetDate: day(v.targetDate) })));
    return box;
  }
  function objectiveActions(view, o) {
    const box = el("div");
    box.append(h("div", "rm-row", btn("Editar", "rm-btn", () => toggle(`objective:${o.id}`)), btn("+ Idea", "rm-btn", () => toggle(`idea:${o.id}`)),
      btn("+ Iniciativa", "rm-btn", () => toggle(`ini-ob:${o.id}`)), btn("Archivar", "rm-btn", confirmDo(`¿Archivar el objetivo «${o.name}»?`, { op: "objective.archive", id: o.id }))));
    if (isOpen(`objective:${o.id}`)) box.append(form(objectiveFields(o), "Guardar", (_, c) => op({ op: "objective.update", id: o.id, ...c, ...("targetDate" in c ? { targetDate: day(c.targetDate) } : {}) })));
    if (isOpen(`idea:${o.id}`)) box.append(form([{ k: "text", label: "Idea" }], "Sumar idea", (v) => op({ op: "objective.addIdea", id: o.id, text: v.text })));
    if (isOpen(`ini-ob:${o.id}`)) box.append(initiativeNewForm(view, { objectiveId: o.id }));
    return box;
  }

  /* ---------- Iniciativas ---------- */
  function initiativeNewForm(view, preset) {
    return form([
      { k: "name", label: "Nombre" },
      { k: "horizon", label: "Horizonte", type: "select", value: preset.horizon ?? "next", options: ["now", "next", "later"].map((x) => [x, HZ[x]]) },
      { k: "kind", label: "Tipo", type: "select", options: Object.entries(KINDS) },
      { k: "front", label: "Frente", type: "select", options: frontOpts(view.p) },
      ...(preset.objectiveId ? [] : [{ k: "objectiveId", label: "Objetivo", type: "select", options: opts(view.objectives.map((o) => [o.id, o.name]), "Sin objetivo") }]),
    ], "Crear iniciativa", (v) => op({ op: "initiative.create", productId: view.p.id, name: v.name, horizon: v.horizon, kind: v.kind, front: v.front || null, objectiveId: preset.objectiveId ?? (v.objectiveId || null) }));
  }
  function initiativeCreate(view, horizon) {
    const key = `ini-hz:${horizon}`;
    const box = el("div");
    box.append(btn("+ Iniciativa", "rm-lnk", () => toggle(key)));
    if (isOpen(key)) box.append(initiativeNewForm(view, { horizon }));
    return box;
  }
  function initiativeForm(view, i) {
    const box = el("div");
    const [mv] = choice(["now", "next", "later", "done"].map((x) => [x, `Mover a ${HZ[x]}`]), i.horizon, "Horizonte", (v) => { if (v !== i.horizon) op({ op: "initiative.move", id: i.id, horizon: v }); });
    box.append(h("div", "rm-row", btn("Editar", "rm-btn", () => toggle(`ini:${i.id}`)), mv,
      btn("Archivar", "rm-btn", confirmDo(`¿Archivar «${i.name}»? Sus tareas quedan sin tocar.`, { op: "initiative.archive", id: i.id }))));
    if (i.locked?.length) box.append(el("div", "rm-lock", `🔒 Editado a mano: ${i.locked.join(", ")} · una importación no lo pisa`));
    if (isOpen(`ini:${i.id}`)) box.append(form([
      { k: "name", label: "Nombre", value: i.name },
      { k: "desc", label: "Descripción", type: "textarea", value: i.desc },
      { k: "front", label: "Frente", type: "select", value: i.front ?? "", options: frontOpts(view.p, i.front) },
      { k: "objectiveId", label: "Objetivo", type: "select", value: i.objectiveId ?? "", options: opts(view.objectives.map((o) => [o.id, o.name]), "Sin objetivo") },
      { k: "kind", label: "Tipo", type: "select", value: i.kind, options: Object.entries(KINDS) },
      { k: "targetDate", label: "Fecha objetivo", type: "date", value: i.targetDate ?? "" },
      { k: "waitingOn", label: "Espera a", type: "who", value: i.waitingOn?.who },
      { k: "blockedBy", label: "Bloqueada por", type: "checks", value: i.blockedBy, options: view.initiatives.filter((x) => x.id !== i.id && x.horizon !== "done").map((x) => [x.id, x.name]) },
    ], "Guardar", (_, c) => op({ op: "initiative.update", id: i.id, ...iniBody(c) })));
    return box;
  }
  function metricForm(i) {
    const box = el("div");
    box.append(btn("Cargar valor de la métrica", "rm-lnk", () => toggle(`metric:${i.id}`)));
    if (isOpen(`metric:${i.id}`)) box.append(form([
      { k: "name", label: "Métrica", value: i.metric?.name ?? "" },
      { k: "value", label: "Valor" },
      { k: "note", label: "Nota" },
    ], "Guardar", (v) => op({ op: "initiative.setMetric", id: i.id, name: v.name, value: v.value, note: v.note })));
    return box;
  }

  /* ---------- Tareas ---------- */
  const taskFields = (view, t) => [
    { k: "title", label: "Título", value: t?.title },
    { k: "status", label: "Estado", type: "select", value: t?.status ?? "todo", options: Object.entries(STATUS_LABELS) },
    { k: "type", label: "Tipo", type: "select", value: t?.type ?? "", options: opts(Object.entries(TASK_TYPES), "Sin tipo") },
    { k: "initiativeId", label: "Iniciativa", type: "select", value: t?.initiativeId ?? "", options: opts(view.initiatives.map((i) => [i.id, i.name]), "Sin iniciativa") },
    { k: "front", label: "Frente", type: "select", value: t?.front ?? "", options: frontOpts(view.p, t?.front) },
    { k: "targetDate", label: "Fecha objetivo", type: "date", value: t?.targetDate ?? "" },
    { k: "note", label: "Nota", value: t?.note ?? "" },
    { k: "waitingOn", label: "Espera a", type: "who", value: t?.waitingOn?.who },
    { k: "blockedBy", label: "Bloqueada por", type: "checks", value: t?.blockedBy ?? [],
      options: view.tasks.filter((x) => x.id !== t?.id && !["done", "cancelled"].includes(x.status)).map((x) => [x.id, x.title]) },
  ];
  // Traduce los valores del formulario a la operación; con un objeto parcial (solo lo cambiado) traduce solo eso.
  const pick = (v, map) => Object.fromEntries(Object.entries(map).filter(([k]) => k in v).map(([k, f]) => [k, f(v[k])]));
  const same = (x) => x, orNull = (x) => x || null, who = (x) => (x ? { who: x } : null);
  const taskBody = (v) => pick(v, { title: same, status: same, type: orNull, initiativeId: orNull, front: orNull, targetDate: day, note: same, waitingOn: who, blockedBy: same });
  const iniBody = (v) => pick(v, { name: same, desc: same, front: orNull, objectiveId: orNull, kind: same, targetDate: day, waitingOn: who, blockedBy: same });
  function taskForm(view, t) {
    if (!isOpen(`task:${t.id}`)) return "";
    const box = el("div", "rm-edit");
    if (t.locked.length) {
      const lk = el("div", "rm-lock"); lk.append(el("span", null, "🔒 Editado a mano (una sincronización no lo pisa): "));
      for (const k of t.locked) lk.append(btn(`${LOCK_LABELS[k] ?? k} · Desbloquear`, "rm-lnk", () => op({ op: "task.update", id: t.id, unlock: [k] })));
      box.append(lk);
    }
    box.append(form(taskFields(view, t), "Guardar", (_, c) => op({ op: "task.update", id: t.id, ...taskBody(c) }),
      btn("Archivar", "rm-btn", confirmDo(`¿Archivar «${t.title}»?`, { op: "task.archive", id: t.id }))));
    return box;
  }
  function taskCreate(view, i) {
    const box = el("div");
    box.append(btn("+ Tarea", "rm-lnk", () => toggle(`task-new:${i.id}`)));
    if (isOpen(`task-new:${i.id}`)) box.append(form(taskFields(view, { initiativeId: i.id, front: i.front, blockedBy: [] }), "Crear tarea",
      (v) => op({ op: "task.create", productId: view.p.id, ...taskBody(v) })));
    return box;
  }

  /* ---------- Hitos ---------- */
  const milestoneFields = (view, m) => [
    { k: "name", label: "Nombre", value: m?.name },
    { k: "date", label: "Fecha", type: "date", value: m?.date ?? "" },
    { k: "status", label: "Estado", type: "select", value: m?.status ?? "planned", options: Object.entries(MS_STATUS) },
    { k: "initiativeId", label: "Iniciativa", type: "select", value: m?.initiativeId ?? "", options: opts(view.initiatives.map((i) => [i.id, i.name]), "De todo el producto") },
    { k: "note", label: "Nota", value: m?.note ?? "" },
  ];
  const msBody = (v) => pick(v, { name: same, date: same, status: same, initiativeId: orNull, note: same });
  function milestoneCreate(view, initiativeId) {
    const key = `ms-new:${initiativeId ?? ""}`;
    const box = el("span", "rm-inline");
    box.append(btn("+ Hito", "rm-lnk", () => toggle(key)));
    if (isOpen(key)) box.append(form(milestoneFields(view, { initiativeId }), "Crear hito", (v) => op({ op: "milestone.create", productId: view.p.id, ...msBody(v) })));
    return box;
  }
  function milestoneEdit(view, m) { ui.panel = { kind: "milestone", id: m.id }; ui.edit = `ms:${m.id}`; rerender(true); }
  function milestonePanel(view, pnl) {
    const m = view.milestones.find((x) => x.id === ui.panel.id);
    if (!m) { ui.panel = null; return pnl; }
    pnl.append(el("h2", null, `◆ ${m.name}`));
    pnl.append(form(milestoneFields(view, m), "Guardar", (_, c) => op({ op: "milestone.update", id: m.id, ...msBody(c) }),
      btn("Archivar", "rm-btn", confirmDo(`¿Archivar el hito «${m.name}»?`, { op: "milestone.archive", id: m.id }))));
    return pnl;
  }

  /* ---------- Sesiones y bandeja ---------- */
  function unlinkButton(i, s) { return btn("Quitar", "rm-lnk", () => op({ op: "session.unlink", initiativeId: i.id, sessions: [{ machine: s.machine, sessionId: s.sessionId }] })); }
  function linkSessions(view, i) {
    const tray = trayFor(view.p, view.tasks, view.tray).sessions;
    if (!tray.length) return el("div", "rm-sub", "No hay sesiones sin iniciativa para enlazar.");
    const box = el("div");
    box.append(btn("Enlazar sesiones…", "rm-lnk", () => toggle(`link:${i.id}`)));
    if (isOpen(`link:${i.id}`)) box.append(form([{ k: "s", label: "Sesiones de las últimas cuatro semanas sin iniciativa", type: "checks", options: tray.map((s) => [`${s.machine}\n${s.sessionId}`, `${s.title} · ${s.project}`]) }],
      "Enlazar", (v) => (v.s.length ? op({ op: "session.link", initiativeId: i.id, sessions: v.s.map((x) => { const [machine, sessionId] = x.split("\n"); return { machine, sessionId }; }) }) : null)));
    return box;
  }
  function trayPanel(view, pnl) {
    const tr = trayFor(view.p, view.tasks, view.tray);
    pnl.append(el("h2", null, "Sin iniciativa"), el("div", "rm-sub", "Elegí tareas y sesiones y asignalas a una iniciativa de una vez."));
    pnl.append(form([
      { k: "tasks", label: `Tareas · ${tr.tasks.length}`, type: "checks", options: tr.tasks.map((t) => [t.id, t.title]) },
      { k: "sessions", label: `Sesiones · ${tr.sessions.length}`, type: "checks", options: tr.sessions.map((s) => [`${s.machine}\n${s.sessionId}`, `${s.title} · ${s.project}`]) },
      { k: "ini", label: "Iniciativa", type: "select", options: view.initiatives.filter((i) => i.horizon !== "done").map((i) => [i.id, i.name]) },
    ], "Asignar", (v) => {
      if (!v.ini || (!v.tasks.length && !v.sessions.length)) { ui.err = "Elegí una iniciativa y al menos una tarea o sesión."; rerender(true); return null; }
      ui.panel = null; // asignado, la bandeja se cierra; si falla, el aviso queda arriba
      return batch([
        ...v.tasks.map((id) => ({ op: "task.update", id, initiativeId: v.ini })),
        ...(v.sessions.length ? [{ op: "session.link", initiativeId: v.ini, sessions: v.sessions.map((x) => { const [machine, sessionId] = x.split("\n"); return { machine, sessionId }; }) }] : []),
      ]);
    }));
    return pnl;
  }

  return { productButton, frontButton, productPanel, objectiveCreate, objectiveActions, initiativeCreate, initiativeForm, metricForm,
    taskForm, taskCreate, milestoneCreate, milestoneEdit, milestonePanel, unlinkButton, linkSessions, trayPanel, toggle };
}

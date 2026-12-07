// Pestaña «Roadmap» del tablero: solo dibuja. Lo que decide qué mostrar está en roadmap.js (con tests).
// Todo texto que viene del roadmap se escribe con textContent, nunca como HTML.
import { createLoader, pct, attention, nextTasks, notStarted, barRange, plannedMarks, timelineGroups, horizonColumns, trayFor, frontLabel, daysLeft, milestoneState, suggestClose } from "/web/roadmap.js";

const FRONT_COLORS = ["#7a52c7", "#2f8a6a", "#c27a1a", "#2f6fe4", "#b2457a", "#5a7a2f"];
const ZOOM = [["Semanas", 14], ["Meses", 6.4], ["Trimestres", 2.6]];
const MS = { planned: "planeado", done: "cumplido", missed: "no se cumplió", overdue: "vencido" };
const HZ = { now: "Ahora", next: "Próximo", later: "Después", done: "Hecha" };
export const STATUS_LABELS = { todo: "Por arrancar", doing: "En curso", review: "En revisión", hold: "En pausa", dark: "En main, apagado", done: "Hecha", cancelled: "Cancelada" };
const DAY = 864e5;
const toMs = (d) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
const addDays = (d, n) => new Date(toMs(d) + n * DAY).toISOString().slice(0, 10);
const fmt = (d) => (d ? new Date(toMs(d)).toLocaleDateString("es", { day: "numeric", month: "short", timeZone: "UTC" }) : "—");
const todayDay = () => { const t = new Date(); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`; };
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const who = (w) => (w.startsWith("person:") ? w.slice(7) : w.startsWith("external:") ? w.slice(9) : w.slice(6));

/** Monta la vista. `ctx` trae lo del tablero: el(), post(), ago(), el estado y cómo redibujar. */
export function mountRoadmap(ctx) {
  const { el, post, ago } = ctx;
  const ls = (k, d) => localStorage.getItem(`vkb:rm-${k}`) ?? d;
  const set = (k, v) => localStorage.setItem(`vkb:rm-${k}`, v);
  const ui = { data: null, err: "", scrollLeft: null, panelTop: 0, closedOpen: false, focusNext: false, PX: +ls("px", "6.4"), fold: new Set(JSON.parse(ls("fold", "[]"))), att: ls("att", "waiting"), attFold: ls("attFold", "0") === "1",
    panel: null, edit: null, front: "", showAll: false, scrollTo: null };
  const rerender = (force = false) => { if (ctx.active()) ctx.render(force); };

  // La carga (caché, pedidos en fila, workspace) la decide createLoader, en roadmap.js con tests.
  const loader = createLoader({
    fetchJson: (key) => fetch(`/api/roadmap?workspace=${encodeURIComponent(key)}`).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); }),
    onDone: (force) => { ui.data = loader.current(ctx.ws()); rerender(force); ctx.loaded?.(); },
  });
  function load(force = false) { ui.data = loader.current(ctx.ws()); loader.load(ctx.ws(), force); }
  /** Toda escritura pasa por acá: manda la operación y recarga. Devuelve el resultado o null si falló. */
  async function op(body) {
    const r = await post("/api/roadmap", body);
    if (r.status !== 200) { ui.err = r.data?.reason || `No se pudo guardar (${r.status})`; rerender(true); return null; }
    ui.err = ""; load(true);
    return r.data;
  }

  const h = (tag, cls, ...kids) => { const n = el(tag, cls); for (const k of kids) if (k != null && k !== false) n.append(k); return n; };
  const btn = (text, cls, onclick) => { const b = el("button", cls, text); b.type = "button"; b.onclick = onclick; return b; };

  function render() {
    load();
    const box = el("div", "rm");
    if (ui.err) box.append(el("div", "rm-err", ui.err));
    if (!ui.data) { box.append(el("div", "rm-empty", loader.state.failed && !loader.state.loading ? "No se pudo traer el roadmap." : "Buscando el roadmap…")); return box; }
    const D = ui.data, products = D.products.filter((p) => !p.archived);
    let pid = ls(`product:${ctx.ws()}`, "");
    if (!products.some((p) => p.id === pid)) pid = products[0]?.id ?? "";
    const tabs = h("div", "rm-tabs", ...products.map((p) => btn(p.name, p.id === pid ? "on" : "", () => { set(`product:${ctx.ws()}`, p.id); ui.front = ""; rerender(); })));
    const p = products.find((x) => x.id === pid);
    tabs.append(ctx.editor?.productButton?.(p) ?? "");
    box.append(tabs);
    if (!p) { box.append(el("div", "rm-empty", "Este workspace no tiene productos en el roadmap. Creá uno con «+ Producto».")); return box; }
    const pick = (list) => list.filter((x) => x.productId === p.id && !x.archived);
    const view = { p, objectives: pick(D.objectives), initiatives: pick(D.initiatives), tasks: pick(D.tasks), milestones: pick(D.milestones), tray: D.tray, today: todayDay() };
    view.color = (f) => { const k = p.fronts.indexOf(f); return k >= 0 ? FRONT_COLORS[k % FRONT_COLORS.length] : "#8a8984"; };
    box.append(attentionPanel(view));
    const v = ls("view", "tl");
    const seg = h("div", "rm-seg", ...[["ob", "Objetivos"], ["tl", "Línea de tiempo"], ["hz", "Ahora · Próximo · Después"]].map(([k, l]) => btn(l, v === k ? "on" : "", () => { set("view", k); rerender(); })));
    const bar = h("div", "rm-bar", seg);
    if (p.fronts.length || view.initiatives.some((i) => i.front)) bar.append(frontChips(view));
    box.append(bar);
    const tr = trayFor(p, view.tasks, view.tray);
    if (tr.tasks.length || tr.sessions.length) {
      box.append(h("div", "rm-tray", el("span", null, `${plural(tr.sessions.length, "sesión", "sesiones")} y ${plural(tr.tasks.length, "tarea", "tareas")} sin iniciativa.`), btn("Ordenarlas →", "rm-lnk", () => { ui.panel = { kind: "tray" }; rerender(); })));
    }
    box.append(v === "ob" ? objectivesView(view) : v === "hz" ? horizonsView(view) : timelineView(view));
    box.append(closedSection(view));
    if (ui.panel) box.append(panel(view));
    return box;
  }

  function frontChips(view) {
    const { p } = view;
    const used = [...new Set(view.initiatives.map((i) => i.front).filter(Boolean))];
    const all = [...p.fronts, ...used.filter((f) => !p.fronts.includes(f))];
    const n = (f) => view.initiatives.filter((i) => !i.archived && i.horizon !== "done" && (!f || i.front === f)).length;
    const box = h("div", "rm-chips", el("span", null, "Frente"), btn(`Todos ${n("")}`, ui.front ? "" : "on", () => { ui.front = ""; rerender(); }));
    for (const f of all) {
      const lab = frontLabel(p, f);
      const b = btn(`${lab.known ? f : `${f} (otro)`} ${n(f)}`, `${ui.front === f ? "on" : ""} ${lab.known ? "" : "other"}`, () => { ui.front = f; rerender(); });
      box.append(b);
    }
    box.append(ctx.editor?.frontButton?.(view) ?? "");
    return box;
  }
  const frontTag = (view, f) => { if (!f) return ""; const s = el("span", "rm-fr", f); s.style.color = view.color(f); return s; };
  const waitChip = (w) => (w ? el("span", `rm-chip ${w.who === "person:cesar" ? "cesar" : "ext"}`, `espera a ${who(w.who)}`) : "");

  function attentionPanel(view) {
    const A = attention(view.tasks, view.initiatives);
    const T = [["waiting", "Espera a César", A.waiting], ["ready", "Listo para prender", A.ready], ["external", "Espera a terceros", A.external]];
    const box = el("div", "rm-att");
    const tabs = el("div", "tabs");
    for (const [k, l, list] of T) { const b = btn("", ui.att === k ? "on" : "", () => { ui.att = k; set("att", k); ui.attFold = false; set("attFold", "0"); rerender(); }); b.append(el("b", null, String(list.length)), l); tabs.append(b); }
    tabs.append(el("span", "sp"), btn(ui.attFold ? "Mostrar" : "Plegar", "rm-lnk", () => { ui.attFold = !ui.attFold; set("attFold", ui.attFold ? "1" : "0"); rerender(); }));
    box.append(tabs);
    if (ui.attFold) return box;
    const cur = T.find((t) => t[0] === ui.att)[2];
    if (!cur.length) box.append(el("div", "rm-empty", "Nada por acá."));
    for (const r of cur.slice(0, 3)) box.append(attRow(view, r));
    if (cur.length > 3) box.append(btn(`Ver las ${cur.length} →`, "rm-lnk", () => { ui.panel = { kind: "attention", tab: ui.att }; rerender(); }));
    return box;
  }
  function attRow(view, r) {
    const row = el("div", "row");
    const ini = r.kind === "initiative" ? r : view.initiatives.find((i) => i.id === r.initiativeId);
    const st = el("span", `rm-st ${r.status ?? ""}`);
    row.append(st, el("span", "t", r.kind === "initiative" ? `◆ ${r.name}` : r.title), el("span", "n", r.waitingOn?.note ?? r.note ?? ini?.name ?? ""),
      el("span", "a", ui.att === "ready" ? `mergeado ${ago(r.updatedAt)}` : ui.att === "external" ? `${who(r.waitingOn.who)} · ${ago(r.waitingOn.since)}` : ago(r.waitingOn.since)));
    row.onclick = () => { if (ini) { ui.panel = { kind: "initiative", id: ini.id, task: r.kind === "task" ? r.id : null }; rerender(); } };
    return row;
  }

  /* ---------- Objetivos ---------- */
  function objectivesView(view) {
    const box = el("div", "rm-obs");
    const live = view.objectives;
    if (!live.length) box.append(el("div", "rm-empty", "Todavía no hay objetivos. Un objetivo agrupa iniciativas y tiene fecha o es siempre activo."));
    for (const o of live) {
      const inis = view.initiatives.filter((i) => i.objectiveId === o.id && !i.archived && (!ui.front || i.front === ui.front));
      const ob = el("div", "rm-ob");
      const h3 = el("h3", null, o.name);
      ob.append(h3, el("div", "when", o.targetDate ? `Objetivo ${fmt(o.targetDate)} · faltan ${daysLeft(o.targetDate, view.today)} días` : "Siempre activo"));
      if (o.desc) ob.append(el("div", "d", o.desc));
      const ul = el("ul");
      for (const i of inis) {
        const li = el("li"); const pc = pct(i, view.tasks);
        li.append(el("span", null, i.name), frontTag(view, i.front), el("span", "rm-hz", HZ[i.horizon]), el("span", "rm-sub", pc == null ? "continua" : `${pc}%`));
        li.onclick = () => { ui.panel = { kind: "initiative", id: i.id }; rerender(); };
        ul.append(li);
      }
      if (!inis.length) ul.append(el("li", "rm-sub", "Sin iniciativas todavía"));
      ob.append(ul);
      const ideas = el("div", "rm-ideas"); ideas.append(el("b", null, "Ideas · todavía no son iniciativas"));
      for (const x of o.ideas) { const d = el("div"); d.append(el("span", null, x.text), btn("Pasar a iniciativa", "rm-lnk", () => op({ op: "objective.promoteIdea", id: o.id, ideaId: x.id }))); ideas.append(d); }
      if (!o.ideas.length) ideas.append(el("div", "rm-sub", "Sin ideas cargadas"));
      ob.append(ideas, ctx.editor?.objectiveActions?.(view, o) ?? "");
      box.append(ob);
    }
    const loose = timelineGroups(view.objectives, view.initiatives, ui.front).find((g) => !g.objective)?.initiatives ?? [];
    if (loose.length) {
      const ob = el("div", "rm-ob"); ob.append(el("h3", null, "Sin objetivo"), el("div", "d", "Iniciativas que todavía no cuelgan de ningún objetivo."));
      const ul = el("ul");
      for (const i of loose) { const li = h("li", null, el("span", null, i.name), frontTag(view, i.front), el("span", "rm-hz", HZ[i.horizon])); li.onclick = () => { ui.panel = { kind: "initiative", id: i.id }; rerender(); }; ul.append(li); }
      ob.append(ul); box.append(ob);
    }
    box.append(ctx.editor?.objectiveCreate?.(view) ?? "");
    return box;
  }

  /* ---------- Línea de tiempo ---------- */
  function timelineView(view) {
    const groups = timelineGroups(view.objectives, view.initiatives, ui.front);
    const visTasks = view.tasks;
    const ranges = new Map(groups.flatMap((g) => g.initiatives).map((i) => [i.id, barRange(i, visTasks, view.today)]));
    const days = [view.today, ...[...ranges.values()].flatMap((r) => [r.start, r.end, r.target].filter(Boolean)),
      ...view.milestones.map((m) => m.date), ...view.objectives.map((o) => o.targetDate).filter(Boolean)].sort();
    // Un mes antes de lo primero, y al menos lo que llena una pantalla ancha a este zoom.
    const PX = ui.PX, START = addDays(days[0], -14).slice(0, 8) + "01";
    const END = [addDays(days.at(-1), 30), addDays(START, Math.ceil(1600 / PX))].sort().at(-1);
    const X = (d) => ((toMs(d) - toMs(START)) / DAY) * PX, W = X(END);
    const labs = el("div", "rm-labs"), cv = el("div", "rm-cv");
    const head = el("div", "rm-head");
    const zm = el("div", "rm-zm");
    for (const [l, v] of ZOOM) zm.append(btn(l, Math.abs(PX - v) < 0.01 ? "on" : "", () => zoom(v, null)));
    zm.append(btn("Hoy", "", () => { const gw = document.querySelector(".rm-gw"); gw?.scrollTo({ left: X(view.today) - gw.clientWidth / 2, behavior: "smooth" }); }));
    head.append(zm, h("span", null, "Por objetivo · zoom con ⌘ + rueda ", ctx.editor?.milestoneCreate?.(view, null) ?? ""));
    labs.append(head);
    // Meses, semanas, hitos y hoy.
    for (let d = START; d < END; d = addDays(d.slice(0, 7) + "-28", 7).slice(0, 7) + "-01") {
      const m = el("span", "rm-mon", new Date(toMs(d)).toLocaleDateString("es", { month: "long", timeZone: "UTC", ...(d.slice(5, 7) === "01" ? { year: "numeric" } : {}) }));
      m.style.left = `${X(d)}px`; cv.append(m);
    }
    if (PX >= 9) for (let d = START; d < END; d = addDays(d, 1)) if (new Date(toMs(d)).getUTCDay() === 1) { const w = el("span", "rm-wk", String(+d.slice(8))); w.style.left = `${X(d)}px`; cv.append(w); }
    view.milestones.filter((m) => !ui.front || !m.initiativeId || view.initiatives.find((i) => i.id === m.initiativeId)?.front === ui.front).sort((a, b) => a.date.localeCompare(b.date)).forEach((m, k) => {
      const st = milestoneState(m, view.today);
      const ms = el("div", `rm-ms ${st}`); ms.style.left = `${X(m.date)}px`;
      const b = el("b", null, `◆ ${fmt(m.date)} · ${m.name}${st === "overdue" ? " · vencido" : ""}`); b.style.top = `${4 + (k % 3) * 21}px`;
      b.title = m.note ?? ""; b.onclick = () => ctx.editor?.milestoneEdit?.(view, m);
      ms.append(b); cv.append(ms);
    });
    const now = el("div", "rm-now"); now.style.left = `${X(view.today)}px`; now.append(el("b", null, "hoy")); cv.append(now);
    let y = 96;
    for (const g of groups) {
      const o = g.objective, folded = o && ui.fold.has(o.id), n = g.initiatives.length;
      const lab = el("div", "rm-lab og");
      lab.append(el("span", "t", o ? `${folded ? "▸" : "▾"} ◎ ${o.name}` : "Sin objetivo"),
        el("span", "m", [o ? (o.targetDate ? `meta ${fmt(o.targetDate)} · faltan ${daysLeft(o.targetDate, view.today)} días` : "siempre activo") : "", `${n} ${n === 1 ? "iniciativa" : "iniciativas"}`, g.ideas.length ? `${g.ideas.length} ${g.ideas.length === 1 ? "idea" : "ideas"}` : ""].filter(Boolean).join(" · ")));
      if (o) { lab.title = `${o.name} · click para plegar`; lab.onclick = () => { ui.fold.has(o.id) ? ui.fold.delete(o.id) : ui.fold.add(o.id); set("fold", JSON.stringify([...ui.fold])); rerender(); }; }
      labs.append(lab);
      const band = el("div", "rm-band"); band.style.top = `${y}px`; cv.append(band);
      if (o?.targetDate) {
        const mk = el("span", "rm-meta", `◎ meta ${fmt(o.targetDate)}`); mk.style.left = `${X(o.targetDate)}px`; band.append(mk);
        const ln = el("span", "rm-metal"); ln.style.left = `${X(o.targetDate)}px`; ln.style.top = `${y}px`; ln.style.height = `${folded ? 54 : 54 + n * 66 + g.ideas.length * 52}px`; cv.append(ln);
      }
      y += 54;
      if (folded) continue;
      for (const i of g.initiatives) { labs.append(iniLabel(view, i)); cv.append(lane(view, i, ranges.get(i.id), X, y)); y += 66; }
      for (const idea of g.ideas) {
        const l = el("div", "rm-lab idl"); l.append(el("span", "t", `💡 ${idea.text}`), el("span", "m", "idea · todavía no es iniciativa")); labs.append(l);
        const ln = el("div", "rm-lane"); ln.style.top = `${y}px`; ln.style.height = "52px"; ln.style.cursor = "default";
        const end = o?.targetDate ?? END;
        const b = el("div", `rm-idea ${o?.targetDate ? "" : "open"}`); b.style.left = `${X(view.today) + 4}px`; b.style.width = `${Math.max(96, X(end) - X(view.today) - 4)}px`;
        b.append(el("span", null, `idea · ${o?.targetDate ? fmt(o.targetDate) : "siempre activo"}`));
        const pi = btn("Pasar a iniciativa", "rm-pi", () => op({ op: "objective.promoteIdea", id: o.id, ideaId: idea.id })); pi.style.left = `${X(view.today) + 4}px`;
        ln.append(b, pi); cv.append(ln); y += 52;
      }
    }
    if (!groups.length) labs.append(el("div", "rm-empty", "No hay iniciativas activas."));
    cv.style.width = `${W}px`; cv.style.height = `${y}px`;
    const gw = el("div", "rm-gw"); gw.append(cv);
    // Zoom con ⌘/Ctrl + rueda (y pellizco del trackpad), anclado a la fecha bajo el cursor.
    gw.addEventListener("wheel", (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const r = gw.getBoundingClientRect(), x = e.clientX - r.left;
      zoom(Math.min(30, Math.max(1.2, ui.PX * Math.exp(-e.deltaY * 0.01))), { atDay: (gw.scrollLeft + x) / ui.PX, x });
    }, { passive: false });
    // El refresco del tablero redibuja seguido: el scroll se guarda y se repone, y solo la primera vez arranca en «hoy».
    gw.addEventListener("scroll", () => { ui.scrollLeft = gw.scrollLeft; }, { passive: true });
    requestAnimationFrame(() => {
      if (ui.scrollTo) { gw.scrollLeft = ui.scrollTo.atDay * ui.PX - ui.scrollTo.x; ui.scrollTo = null; }
      else if (ui.scrollLeft != null) gw.scrollLeft = ui.scrollLeft;
      else gw.scrollLeft = Math.max(0, X(view.today) - gw.clientWidth * 0.3);
      ui.scrollLeft = gw.scrollLeft;
    });
    return h("div", "rm-tl", labs, gw);
  }
  function zoom(px, anchor) {
    const gw = document.querySelector(".rm-gw");
    ui.scrollTo = anchor ?? (gw ? { atDay: (gw.scrollLeft + gw.clientWidth / 2) / ui.PX, x: gw.clientWidth / 2 } : null);
    ui.PX = px; set("px", String(px)); rerender();
  }
  function iniLabel(view, i) {
    const lab = el("div", "rm-lab");
    const ts = view.tasks.filter((t) => t.initiativeId === i.id);
    const m = el("span", "m");
    m.append(el("span", "rm-hz", HZ[i.horizon]), frontTag(view, i.front), el("span", null, i.kind === "project" ? `${ts.filter((t) => t.status === "done").length}/${ts.filter((t) => t.status !== "cancelled").length}` : "continua"));
    if (ts.some((t) => t.waitingOn && !["done", "cancelled"].includes(t.status)) || i.waitingOn) m.append(el("span", "rm-chip cesar", "trabada"));
    lab.append(el("span", "t", i.name), m);
    lab.onclick = () => { ui.panel = { kind: "initiative", id: i.id }; rerender(); };
    return lab;
  }
  function lane(view, i, r, X, y) {
    const ln = el("div", "rm-lane"); ln.style.top = `${y}px`; ln.style.setProperty("--pc", view.color(i.front));
    ln.onclick = () => { ui.panel = { kind: "initiative", id: i.id }; rerender(); };
    const pm = plannedMarks(i, view.tasks), p = pct(i, view.tasks);
    const b = el("div", `rm-b ${r.ghost ? "ghost" : ""}`); b.style.left = `${X(r.start)}px`; b.style.width = `${Math.max(14, X(r.end) - X(r.start))}px`;
    if (r.ghost) b.append(el("span", null, `sin arrancar · ${pm.dated.length + pm.undated} planeadas`));
    else if (p == null) b.append(el("span", null, "continua"));
    else { const f = el("i"); f.style.width = `${p}%`; b.append(f, el("span", null, `${p}%`)); }
    ln.append(b);
    if (r.target) { const t = el("div", "rm-tg"); t.style.left = `${X(r.end)}px`; t.style.width = `${X(r.target) - X(r.end)}px`; t.append(el("b", null, `objetivo ${fmt(r.target)}`)); ln.append(t); }
    for (const t of view.tasks) if (t.initiativeId === i.id && t.status === "done" && t.closedAt) { const d = el("i", "rm-dot"); d.style.left = `${X(t.closedAt.slice(0, 10)) - 3}px`; ln.append(d); }
    for (const m of pm.dated) { const c = el("i", "rm-pl"); c.style.left = `${X(m.date) - 5}px`; c.title = `${view.tasks.find((t) => t.id === m.taskId)?.title ?? ""} · ${fmt(m.date)}`; ln.append(c); }
    if (pm.undated && !r.ghost) { const s = el("span", "rm-pn", `+${pm.undated} ${pm.undated > 1 ? "planeadas" : "planeada"} sin fecha`); s.style.left = `${X(r.target ?? r.end) + 8}px`; ln.append(s); }
    return ln;
  }

  /* ---------- Ahora · Próximo · Después ---------- */
  function horizonsView(view) {
    const cols = horizonColumns(view.initiatives.filter((i) => !ui.front || i.front === ui.front));
    const box = el("div", "rm-cols");
    for (const hz of ["now", "next", "later"]) {
      const col = el("div", "rm-col");
      col.append(h("h3", null, el("span", "rm-hz", HZ[hz]), el("span", null, String(cols[hz].length))));
      for (const i of cols[hz]) col.append(card(view, i));
      col.append(ctx.editor?.initiativeCreate?.(view, hz) ?? "");
      if (hz === "later") { const ic = ideasCard(view); if (ic) col.append(ic); }
      // Arrastrar una tarjeta a otra columna la mueve de horizonte.
      col.ondragover = (e) => { e.preventDefault(); col.classList.add("drop"); };
      col.ondragleave = () => col.classList.remove("drop");
      col.ondrop = (e) => { e.preventDefault(); col.classList.remove("drop"); document.body.classList.remove("rm-dragging"); const id = e.dataTransfer.getData("text/rm-ini"); if (id) op({ op: "initiative.move", id, horizon: hz }); };
      box.append(col);
    }
    return box;
  }
  function card(view, i) {
    const c = el("div", `rm-card ${notStarted(i, view.tasks) ? "ghost" : ""}`); c.style.setProperty("--pc", view.color(i.front));
    c.draggable = true;
    // Mientras se arrastra, el tablero no redibuja (reemplazaría la tarjeta y cortaría el arrastre).
    c.ondragstart = (e) => { e.dataTransfer.setData("text/rm-ini", i.id); document.body.classList.add("rm-dragging"); };
    c.ondragend = () => document.body.classList.remove("rm-dragging");
    c.onclick = () => { ui.panel = { kind: "initiative", id: i.id }; rerender(); };
    c.append(h("h4", null, el("span", null, i.name), frontTag(view, i.front)));
    const ts = view.tasks.filter((t) => t.initiativeId === i.id), open = ts.filter((t) => !["done", "cancelled"].includes(t.status)), planned = open.filter((t) => t.status === "todo").length;
    const plSpan = planned ? el("span", "pl", ` · ${planned} sin arrancar`) : "";
    if (notStarted(i, view.tasks)) c.append(h("div", "rm-sub", ts.length ? `Sin arrancar · ${ts.length} tareas planeadas` : "Sin arrancar · todavía sin tareas"));
    else if (i.kind === "project") {
      const p = pct(i, view.tasks), bar = el("div", "rm-prog"), f = el("i"); f.style.width = `${p}%`; bar.append(f);
      c.append(bar, h("div", "rm-sub", `${p}% · ${open.length} abiertas`, plSpan));
    } else {
      const last = ts.filter((t) => t.status === "done").sort((a, b) => String(b.closedAt).localeCompare(String(a.closedAt)))[0];
      c.append(h("div", "rm-sub", `Continua · lo último: ${last?.title ?? "—"}`, plSpan));
    }
    const ul = el("ul", "rm-nx");
    for (const t of nextTasks(i, view.tasks)) ul.append(h("li", null, el("i", `rm-st ${t.status}`), el("span", null, t.title), waitChip(t.waitingOn)));
    if (!ul.children.length) ul.append(el("li", "rm-sub", "Nada abierto"));
    c.append(ul);
    if (i.metric) c.append(el("div", "rm-met", `${i.metric.name}: ${i.metric.value} · ${fmt(i.metric.at.slice(0, 10))}`));
    if (suggestClose(i, view.tasks)) c.append(el("div", "rm-sug", "Lo grande está hecho. ¿Pasarla a Hecha y mover lo suelto a otra iniciativa?"));
    return c;
  }
  function ideasCard(view) {
    if (ui.front) return null;
    const all = view.objectives.flatMap((o) => o.ideas.map((x) => ({ o, x })));
    if (!all.length) return null;
    const c = el("div", "rm-card ideas");
    c.append(h("h4", null, el("span", null, `Ideas del plan · ${all.length}`)), el("div", "rm-sub", "Todavía no son iniciativas. Cada una cuelga de un objetivo."));
    const ul = el("ul", "rm-nx");
    for (const { o, x } of all) { const li = h("li", null, el("i", "rm-st todo"), el("span", null, x.text), btn("Pasar", "rm-lnk", () => op({ op: "objective.promoteIdea", id: o.id, ideaId: x.id }))); li.title = o.name; ul.append(li); }
    c.append(ul);
    return c;
  }
  function closedSection(view) {
    const done = view.initiatives.filter((i) => i.horizon === "done");
    const d = el("details", "rm-closed");
    d.open = ui.closedOpen; d.ontoggle = () => { ui.closedOpen = d.open; };
    d.append(el("summary", null, `Cerradas · ${done.length}`));
    for (const i of done) { const r = el("div", "rm-tk"); r.append(el("span", "t", i.name), frontTag(view, i.front)); r.style.cursor = "pointer"; r.onclick = () => { ui.panel = { kind: "initiative", id: i.id }; rerender(); }; d.append(r); }
    return d;
  }

  /* ---------- Panel lateral ---------- */
  function panel(view) {
    const pnl = el("div", "rm-panel");
    pnl.addEventListener("scroll", () => { ui.panelTop = pnl.scrollTop; }, { passive: true });
    const pk = JSON.stringify(ui.panel); if (pk !== ui.panelKey) { ui.panelKey = pk; ui.panelTop = 0; } // otro panel arranca arriba
    requestAnimationFrame(() => { pnl.scrollTop = ui.panelTop; });
    pnl.append(btn("×", "x", () => { ui.panel = null; ui.edit = null; ui.panelTop = 0; rerender(true); }));
    const P = ui.panel;
    if (P.kind === "attention") {
      const A = attention(view.tasks, view.initiatives)[P.tab];
      pnl.append(el("h2", null, { waiting: "Espera a César", ready: "Listo para prender", external: "Espera a terceros" }[P.tab]));
      const byIni = new Map();
      for (const r of A) { const k = r.kind === "initiative" ? r.id : r.initiativeId ?? ""; if (!byIni.has(k)) byIni.set(k, []); byIni.get(k).push(r); }
      for (const [k, rows] of byIni) {
        pnl.append(el("h3", null, view.initiatives.find((i) => i.id === k)?.name ?? "Sin iniciativa"));
        for (const r of rows) { const t = el("div", "rm-tk"); t.append(el("i", `rm-st ${r.status ?? ""}`), h("span", "t", r.kind === "initiative" ? `◆ ${r.name}` : r.title, r.note ? el("div", "note", r.note) : ""), waitChip(r.waitingOn)); pnl.append(t); }
      }
      return pnl;
    }
    if (P.kind === "tray") return ctx.editor?.trayPanel?.(view, pnl) ?? pnl;
    if (P.kind === "product") return ctx.editor?.productPanel?.(view, pnl) ?? pnl;
    if (P.kind === "milestone") return ctx.editor?.milestonePanel?.(view, pnl) ?? pnl;
    const i = view.initiatives.find((x) => x.id === P.id);
    if (!i) { ui.panel = null; return pnl; }
    pnl.append(el("h2", null, i.name));
    const meta = h("div", "rm-sub", el("span", "rm-hz", HZ[i.horizon]), " ", frontTag(view, i.front), ` · ${i.kind === "project" ? `${pct(i, view.tasks)}%` : "continua"}`, i.targetDate ? ` · objetivo ${fmt(i.targetDate)}` : "", " ", waitChip(i.waitingOn));
    pnl.append(meta);
    if (i.desc) pnl.append(el("p", null, i.desc));
    pnl.append(ctx.editor?.initiativeForm?.(view, i) ?? "");
    if (i.metric) {
      pnl.append(el("h3", null, "Métrica"));
      pnl.append(el("div", null, `${i.metric.name}: ${i.metric.value} · ${fmt(i.metric.at.slice(0, 10))}${i.metric.note ? ` · ${i.metric.note}` : ""}`));
      for (const m of [...i.metricHistory].reverse().slice(0, 8)) pnl.append(el("div", "rm-sub", `${m.value} · ${fmt(m.at.slice(0, 10))}`));
    }
    pnl.append(ctx.editor?.metricForm?.(i) ?? "");
    const ts = view.tasks.filter((t) => t.initiativeId === i.id).sort((a, b) => (["done", "cancelled"].includes(a.status) - ["done", "cancelled"].includes(b.status)) || String(a.targetDate || "9").localeCompare(String(b.targetDate || "9")));
    pnl.append(el("h3", null, `Tareas · ${ts.length}`));
    for (const t of ts) {
      const row = el("div", "rm-tk");
      row.append(el("i", `rm-st ${t.status}`), h("span", "t", t.title, t.note ? el("div", "note", t.note) : "", el("div", "note", [STATUS_LABELS[t.status], t.targetDate ? `para el ${fmt(t.targetDate)}` : "", t.source.kind !== "manual" ? t.source.kind : "", t.locked.length ? `🔒 ${t.locked.length}` : ""].filter(Boolean).join(" · "))), waitChip(t.waitingOn));
      if (ctx.editor) { row.style.cursor = "pointer"; row.onclick = () => ctx.editor.toggle(`task:${t.id}`); }
      if (P.task === t.id) row.style.background = "var(--hover)";
      pnl.append(row, ctx.editor?.taskForm?.(view, t) ?? "");
    }
    pnl.append(ctx.editor?.taskCreate?.(view, i) ?? "");
    const ms = view.milestones.filter((m) => m.initiativeId === i.id);
    pnl.append(el("h3", null, `Hitos · ${ms.length}`));
    for (const m of ms) { const r = el("div", "rm-tk", `◆ ${fmt(m.date)} · ${m.name} · ${MS[milestoneState(m, view.today)]}`); if (ctx.editor) { r.style.cursor = "pointer"; r.onclick = () => ctx.editor.milestoneEdit(view, m); } pnl.append(r); }
    pnl.append(ctx.editor?.milestoneCreate?.(view, i.id) ?? "");
    pnl.append(el("h3", null, `Sesiones · ${i.sessions.length}`));
    for (const s of i.sessions) {
      const row = el("div", "rm-tk"); row.append(el("span", "t", ctx.sessionTitle(s.machine, s.sessionId) ?? `${s.machine} · ${s.sessionId.slice(0, 8)}`));
      row.append(ctx.editor?.unlinkButton?.(i, s) ?? ""); pnl.append(row);
    }
    pnl.append(ctx.editor?.linkSessions?.(view, i) ?? "");
    return pnl;
  }

  return { render, load, op, ui, h, btn, fmt, STATUS_LABELS, HZ, rerender };
}

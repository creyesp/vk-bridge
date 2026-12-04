// Pestaña «Roadmap» del tablero: solo dibuja. Lo que decide qué mostrar está en roadmap.js (con tests).
// Todo texto que viene del roadmap se escribe con textContent, nunca como HTML.
import { createLoader, pct, attention, nextTasks, notStarted, barRange, plannedMarks, timelineGroups, horizonColumns, trayFor, frontLabel, daysLeft, milestoneState, suggestClose } from "/web/roadmap.js";

const CSS = `
.rm{display:flex;flex-direction:column;gap:14px;padding:4px 2px 40px}
.rm-tabs{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
.rm-tabs button,.rm-seg button,.rm-chips button{border:1px solid var(--line);background:var(--chip);color:var(--ink);border-radius:8px;padding:5px 11px;font:inherit;font-size:13px;cursor:pointer}
.rm-tabs button.on,.rm-seg button.on,.rm-chips button.on{background:var(--ink);color:var(--panel);border-color:var(--ink)}
.rm-bar{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.rm-seg{display:flex;gap:4px}.rm-chips{display:flex;gap:6px;flex-wrap:wrap;align-items:center;font-size:13px;color:var(--muted)}
.rm-chips .other{font-style:italic}
.rm-att{border:1px solid var(--line);border-radius:12px;background:var(--panel)}
.rm-att .tabs{display:flex;gap:4px;padding:8px;border-bottom:1px solid var(--line);align-items:center}
.rm-att .tabs button{border:0;background:none;color:var(--muted);font:inherit;font-size:13px;padding:4px 9px;border-radius:7px;cursor:pointer}
.rm-att .tabs button.on{background:var(--hover);color:var(--ink)}.rm-att .tabs b{color:var(--ink);margin-right:3px}
.rm-att .sp{flex:1}.rm-att .row{display:flex;gap:10px;align-items:center;padding:7px 12px;font-size:13px;border-bottom:1px solid var(--line);cursor:pointer}
.rm-att .row:last-child{border-bottom:0}.rm-att .row:hover{background:var(--hover)}
.rm-att .row .t{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.rm-att .row .n{color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:35%}.rm-att .row .a{color:var(--faint);white-space:nowrap}
.rm-lnk{border:0;background:none;color:var(--link);font:inherit;font-size:13px;cursor:pointer;padding:6px 12px}
.rm-empty{color:var(--muted);font-size:13px;padding:14px}
.rm-fr{display:inline-block;font-size:11px;border-radius:5px;padding:0 6px;background:var(--hover);color:var(--muted)}
.rm-hz{display:inline-block;font-size:11px;border:1px solid var(--line);border-radius:5px;padding:0 6px;color:var(--muted)}
.rm-tl{display:grid;grid-template-columns:280px 1fr;border:1px solid var(--line);border-radius:12px;overflow:hidden;background:var(--panel)}
.rm-labs{border-right:1px solid var(--line);background:var(--panel);z-index:2}
.rm-head{height:96px;padding:8px 12px;box-sizing:border-box;border-bottom:1px solid var(--line);display:flex;flex-direction:column;justify-content:space-between;font-size:12px;color:var(--muted)}
.rm-lab{height:66px;padding:8px 12px;box-sizing:border-box;border-bottom:1px solid var(--line);display:flex;flex-direction:column;justify-content:center;gap:3px;cursor:pointer;font-size:13px}
.rm-lab:hover{background:var(--hover)}.rm-lab .t{font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.rm-lab .m{display:flex;gap:6px;align-items:center;color:var(--muted);font-size:12px;white-space:nowrap;overflow:hidden}
.rm-lab.og{height:54px;background:var(--hover);border-top:2px solid var(--line)}.rm-lab.og .t{font-size:13.5px}
.rm-lab.idl{height:52px;cursor:default}.rm-lab.idl .t{font-weight:500}
.rm-gw{overflow-x:auto;position:relative}.rm-cv{position:relative}
.rm-mon{position:absolute;top:0;height:28px;border-left:1px solid var(--line);padding:6px 8px;font-size:12px;color:var(--muted);white-space:nowrap;box-sizing:border-box}
.rm-wk{position:absolute;top:28px;font-size:10px;color:var(--faint);transform:translateX(-50%)}
.rm-ms{position:absolute;top:28px;bottom:0;border-left:2px dashed var(--working);z-index:1;pointer-events:none}
.rm-ms b{position:absolute;left:4px;font-size:11px;white-space:nowrap;background:var(--panel);color:var(--working);border:1px solid var(--working);border-radius:5px;padding:0 5px;pointer-events:auto}
.rm-ms.overdue{border-color:var(--error)}.rm-ms.overdue b{color:var(--error);border-color:var(--error)}.rm-ms.done{opacity:.5}
.rm-now{position:absolute;top:28px;bottom:0;border-left:2px solid var(--error);z-index:2;pointer-events:none}.rm-now b{position:absolute;top:44px;left:-14px;font-size:10px;background:var(--error);color:#fff;border-radius:4px;padding:0 4px}
.rm-lane{position:absolute;left:0;right:0;height:66px;border-bottom:1px solid var(--line);cursor:pointer}.rm-lane:hover{background:var(--hover)}
.rm-band{position:absolute;left:0;right:0;height:54px;background:var(--hover);border-top:2px solid var(--line)}
.rm-meta{position:absolute;top:17px;transform:translateX(-50%);font-size:11px;font-weight:600;color:var(--waiting);background:var(--panel);border:1.5px solid var(--waiting);border-radius:10px;padding:1px 8px;white-space:nowrap;z-index:3}
.rm-metal{position:absolute;top:0;border-left:2px solid var(--waiting);opacity:.45;z-index:1;pointer-events:none}
.rm-b{position:absolute;top:22px;height:22px;border-radius:6px;background:color-mix(in srgb,var(--pc) 22%,transparent)}
.rm-b>i{position:absolute;inset:0 auto 0 0;background:var(--pc);opacity:.75;border-radius:6px}.rm-b>span{position:relative;font-size:11px;font-weight:600;padding:0 6px;line-height:22px;white-space:nowrap}
.rm-b.ghost{background:transparent;border:2px dashed color-mix(in srgb,var(--pc) 60%,transparent);box-sizing:border-box}.rm-b.ghost>span{line-height:18px}
.rm-tg{position:absolute;top:22px;height:22px;border:2px dashed color-mix(in srgb,var(--pc) 55%,transparent);border-left:0;border-radius:0 6px 6px 0;box-sizing:border-box}
.rm-tg b{position:absolute;right:-4px;top:23px;font-size:10.5px;color:var(--muted);white-space:nowrap}
.rm-dot{position:absolute;top:48px;width:6px;height:6px;border-radius:50%;background:var(--done)}
.rm-pl{position:absolute;top:47px;width:10px;height:10px;border-radius:50%;border:2px solid var(--pc);background:var(--panel);box-sizing:border-box;z-index:1}
.rm-pn{position:absolute;top:24px;font-size:10.5px;color:var(--muted);white-space:nowrap;border:1px dashed var(--line);border-radius:5px;padding:0 5px;background:var(--panel)}
.rm-idea{position:absolute;top:6px;height:22px;border-radius:6px;border:1.5px dashed var(--waiting);box-sizing:border-box;background:repeating-linear-gradient(135deg,color-mix(in srgb,var(--waiting) 12%,transparent) 0 6px,transparent 6px 12px)}
.rm-idea.open{border-right:0;-webkit-mask:linear-gradient(90deg,#000 60%,transparent);mask:linear-gradient(90deg,#000 60%,transparent)}.rm-idea span{font-size:11px;font-weight:600;padding:0 6px;line-height:19px;white-space:nowrap}
.rm-pi{position:absolute;top:31px;font-size:11px;border:0;background:none;color:var(--waiting);cursor:pointer;padding:0;text-decoration:underline}
.rm-zm{display:flex;gap:3px}.rm-zm button{border:0;background:none;color:var(--muted);font:inherit;font-size:12px;padding:3px 7px;border-radius:6px;cursor:pointer}.rm-zm button.on{background:var(--hover);color:var(--ink)}
.rm-cols{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}
.rm-col{min-height:80px;border-radius:10px;padding:4px}.rm-col.drop{background:var(--hover)}.rm-col h3{font-size:13px;margin:0 0 8px;display:flex;gap:6px;align-items:center}
.rm-card{background:var(--panel);border:1px solid var(--line);border-left:3px solid var(--pc);border-radius:10px;padding:11px 13px;margin-bottom:10px;cursor:pointer;font-size:13px}
.rm-card.ghost{border-style:dashed;background:transparent}.rm-card.ideas{border:1.5px dashed var(--waiting);background:transparent;cursor:default}
.rm-card h4{margin:0 0 6px;font-size:13.5px;display:flex;gap:6px;justify-content:space-between}
.rm-prog{height:5px;background:var(--hover);border-radius:3px;overflow:hidden}.rm-prog i{display:block;height:100%;background:var(--pc)}
.rm-sub{font-size:12px;color:var(--muted);margin-top:3px}.rm-sub .pl{color:var(--waiting)}
.rm-nx{list-style:none;margin:6px 0 0;padding:0;display:grid;gap:4px}.rm-nx li{display:flex;gap:6px;align-items:center;font-size:12.5px}.rm-nx li span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:1}
.rm-st{width:8px;height:8px;border-radius:50%;flex:none;background:var(--muted)}.rm-st.todo{background:transparent;border:1.5px solid var(--muted);box-sizing:border-box}.rm-st.doing{background:var(--working)}.rm-st.review{background:var(--yours)}.rm-st.hold{background:var(--faint)}.rm-st.dark{background:var(--waiting)}.rm-st.done{background:var(--done)}.rm-st.cancelled{background:var(--line)}
.rm-chip{font-size:11px;border-radius:5px;padding:0 6px;white-space:nowrap;flex:none}.rm-chip.cesar{background:color-mix(in srgb,var(--working) 20%,transparent);color:var(--working)}.rm-chip.ext{background:var(--hover);color:var(--muted)}
.rm-met{font-size:12px;color:var(--muted);margin-top:6px}.rm-sug{font-size:12px;margin-top:6px;padding:6px 8px;border-radius:7px;background:var(--hover)}
.rm-obs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
.rm-ob{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:14px 16px;font-size:13px}.rm-ob h3{margin:0 0 4px;font-size:15.5px}
.rm-ob .when{font-size:12px;color:var(--waiting);font-weight:600}.rm-ob .d{color:var(--muted);margin:6px 0}
.rm-ob ul{list-style:none;margin:8px 0;padding:0;display:grid;gap:5px}.rm-ob li{display:flex;gap:8px;align-items:center;cursor:pointer}.rm-ob li span:first-of-type{flex:1}
.rm-ideas{border-top:1px dashed var(--line);margin-top:8px;padding-top:8px}.rm-ideas b{font-size:12px;color:var(--muted)}.rm-ideas div{display:flex;gap:8px;align-items:center;margin-top:5px}.rm-ideas div span{flex:1}
.rm-closed summary{cursor:pointer;color:var(--muted);font-size:13px}
.rm-panel{position:fixed;top:0;right:0;bottom:0;width:min(520px,100vw);background:var(--panel);box-shadow:-8px 0 30px rgba(0,0,0,.18);z-index:40;overflow:auto;padding:18px 20px;box-sizing:border-box;font-size:13px}
.rm-panel h2{margin:0 0 4px;font-size:17px}.rm-panel h3{font-size:13px;margin:16px 0 6px;color:var(--muted);text-transform:uppercase;letter-spacing:.03em}
.rm-panel .x{position:absolute;top:12px;right:14px;border:0;background:none;font-size:18px;cursor:pointer;color:var(--muted)}
.rm-tk{display:flex;gap:8px;align-items:center;padding:6px 0;border-bottom:1px solid var(--line)}.rm-tk .t{flex:1;min-width:0}.rm-tk .note{color:var(--muted);font-size:12px}
.rm-lock{font-size:10px;color:var(--faint)}
.rm-form{display:grid;gap:8px;margin-top:8px}.rm-form label{display:grid;gap:3px;font-size:12px;color:var(--muted)}
.rm-form input,.rm-form textarea{font:inherit;font-size:13px;padding:6px 8px;border:1px solid var(--line);border-radius:7px;background:var(--chip);color:var(--ink)}
.rm-btn{border:1px solid var(--line);background:var(--chip);color:var(--ink);border-radius:7px;padding:5px 10px;font:inherit;font-size:12.5px;cursor:pointer}
.rm-btn.pri{background:var(--ink);color:var(--panel);border-color:var(--ink)}
.rm-err{color:var(--error);font-size:12.5px}
.rm-row{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:6px}.rm-inline{display:inline-flex;gap:6px;align-items:flex-start;flex-wrap:wrap}
.rm-inline .rm-form{flex-basis:100%;min-width:280px;background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:10px}
.rm-form select{font:inherit;font-size:13px;padding:5px 6px;border:1px solid var(--line);border-radius:7px;background:var(--chip);color:var(--ink)}
.rm-checks{display:grid;gap:3px;max-height:180px;overflow:auto;border:1px solid var(--line);border-radius:7px;padding:6px}.rm-check{display:flex!important;gap:6px;align-items:center;color:var(--ink)!important;font-size:12.5px!important}
.rm-who{display:flex;gap:6px}.rm-who input{flex:1}.rm-edit{padding:4px 0 10px 16px;border-bottom:1px solid var(--line)}.rm-new{display:flex;flex-direction:column;justify-content:center;border-style:dashed}
.rm-tray{border:1px dashed var(--line);border-radius:10px;padding:8px 12px;font-size:13px;display:flex;gap:10px;align-items:center}
`;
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
  if (!document.getElementById("rm-css")) { const s = document.createElement("style"); s.id = "rm-css"; s.textContent = CSS; document.head.append(s); }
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

import { test } from "node:test";
import assert from "node:assert/strict";

// UX etapa 7: el teclado. La tabla de atajos, el manejador sin DOM y la paleta (web/keys.js).
const K = () => import("../src/web/keys.js");

type Ev = { key: string; code?: string; metaKey?: boolean; ctrlKey?: boolean; altKey?: boolean; shiftKey?: boolean; repeat?: boolean };
const ev = (key: string, o: Partial<Ev> = {}): Ev => ({ key, code: "", metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, repeat: false, ...o });
/** El contexto de base: escritorio, nada abierto, foco en ningún lado, sin sesión abierta y con una tarjeta elegida. */
const base = (o: Record<string, unknown> = {}) => ({
  mac: true, now: 10_000, menu: false, menuField: false, menuForm: false, palette: false, dialog: false, field: false, typing: false,
  control: false, peek: false, session: "", target: true, view: "board", dock: null, workspaces: [{ id: "main" }, { id: "w2" }], ...o,
});
const NO_SEQ = { g: 0 };

test("tabla: cada atajo del plan está, con su tecla, su grupo y un nombre en español", async () => {
  const { SHORTCUTS } = await K();
  const by = Object.fromEntries(SHORTCUTS.map((s: any) => [s.id, s]));
  const want: Record<string, string[]> = {
    palette: ["mod+k"], help: ["?"], sidebar: ["mod+\\"], close: ["escape"], newSession: ["c"],
    next: ["j"], prev: ["k"], open: ["enter"], goInbox: ["g", "i"], goBoard: ["g", "b"], goActivity: ["g", "a"],
    reply: ["r"], approve: ["y"], deny: ["n"], waiting: ["w"], done: ["e"], priority: ["p"], full: ["shift+f"],
  };
  for (const [id, keys] of Object.entries(want)) {
    assert.ok(by[id], `falta ${id}`);
    assert.deepEqual(by[id].keys, keys, id);
    assert.ok(by[id].label && by[id].group, `${id} sin nombre o sin grupo`);
  }
  // Los que ya existían también están en la tabla: la hoja de atajos no puede olvidarlos.
  for (const id of ["workspace", "coordPrev", "coordNext"]) assert.ok(by[id], `falta ${id}`);
  const ids = SHORTCUTS.map((s: any) => s.id);
  assert.equal(new Set(ids).size, ids.length, "ids repetidos");
});

test("resolveKey: J/K, ↵, R, W, E, P, C y ? sin nada abierto", async () => {
  const { resolveKey } = await K();
  const a = (key: string, ctx = {}, o: Partial<Ev> = {}) => resolveKey(ev(key, o), base(ctx), NO_SEQ).action;
  assert.equal(a("j"), "next");
  assert.equal(a("k"), "prev");
  assert.equal(a("J"), "next", "con bloq mayús la letra llega en mayúscula sin shift");
  assert.equal(a("Enter"), "open");
  assert.equal(a("r"), "reply");
  assert.equal(a("w"), "waiting");
  assert.equal(a("e"), "done");
  assert.equal(a("p"), "priority");
  assert.equal(a("c"), "newSession");
  assert.equal(a("?", {}, { shiftKey: true }), "help", "? lleva shift en casi todos los teclados");
  assert.equal(a("x"), null);
});

test("resolveKey: sin tarjeta elegida ni sesión abierta, R/W/E/P/↵ no hacen nada (y no se come la tecla)", async () => {
  const { resolveKey } = await K();
  for (const k of ["r", "w", "e", "p", "Enter"]) assert.equal(resolveKey(ev(k), base({ target: false }), NO_SEQ).action, null, k);
  assert.equal(resolveKey(ev("j"), base({ target: false }), NO_SEQ).action, "next", "J arranca desde la primera");
});

test("resolveKey: ↵ solo si el foco no está en un control (si no, el botón hace su click)", async () => {
  const { resolveKey } = await K();
  assert.equal(resolveKey(ev("Enter"), base({ control: true }), NO_SEQ).action, null);
  assert.equal(resolveKey(ev("j"), base({ control: true }), NO_SEQ).action, "next", "las letras andan con el foco en un botón");
});

test("resolveKey: escribiendo en un campo (composer, Filtrar) ninguna letra es atajo", async () => {
  const { resolveKey } = await K();
  for (const k of ["j", "k", "r", "w", "e", "p", "c", "g", "y", "n", "?", "Enter", "F"]) {
    assert.equal(resolveKey(ev(k, { shiftKey: k === "?" || k === "F" }), base({ field: true }), NO_SEQ).action, null, `${k} con foco en campo`);
    assert.equal(resolveKey(ev(k, { shiftKey: k === "?" || k === "F" }), base({ typing: true, session: "m/s" }), NO_SEQ).action, null, `${k} con typing`);
  }
});

test("resolveKey: con modificadores las letras no son atajos (⌘R recarga, ⌘C copia)", async () => {
  const { resolveKey } = await K();
  for (const mod of ["metaKey", "ctrlKey", "altKey"]) for (const k of ["j", "r", "c", "e", "g", "Enter"]) {
    assert.equal(resolveKey(ev(k, { [mod]: true }), base(), NO_SEQ).action, null, `${mod}+${k}`);
  }
  assert.equal(resolveKey(ev("J", { shiftKey: true }), base(), NO_SEQ).action, null, "⇧J no es J");
});

test("resolveKey: repetir (tecla apretada) solo vale para J/K", async () => {
  const { resolveKey } = await K();
  assert.equal(resolveKey(ev("j", { repeat: true }), base(), NO_SEQ).action, "next");
  assert.equal(resolveKey(ev("k", { repeat: true }), base(), NO_SEQ).action, "prev");
  for (const k of ["e", "w", "p", "c", "r", "Enter", "g"]) assert.equal(resolveKey(ev(k, { repeat: true }), base(), NO_SEQ).action, null, k);
});

test("resolveKey: ⌘K en Mac y Ctrl+K fuera; anda desde un campo; con la paleta abierta la cierra", async () => {
  const { resolveKey } = await K();
  assert.equal(resolveKey(ev("k", { metaKey: true }), base(), NO_SEQ).action, "palette");
  assert.equal(resolveKey(ev("k", { ctrlKey: true }), base(), NO_SEQ).action, null, "Ctrl+K en Mac es borrar hasta el final de la línea");
  assert.equal(resolveKey(ev("k", { ctrlKey: true }), base({ mac: false }), NO_SEQ).action, "palette");
  assert.equal(resolveKey(ev("k", { metaKey: true }), base({ mac: false }), NO_SEQ).action, null);
  assert.equal(resolveKey(ev("K", { metaKey: true }), base({ field: true, typing: true }), NO_SEQ).action, "palette", "desde el composer");
  assert.equal(resolveKey(ev("k", { metaKey: true }), base({ palette: true, field: true }), NO_SEQ).action, "paletteClose");
  assert.equal(resolveKey(ev("k", { metaKey: true, shiftKey: true }), base(), NO_SEQ).action, null);
  assert.equal(resolveKey(ev("k", { metaKey: true }), base({ menu: true }), NO_SEQ).action, "palette", "con un menú abierto: lo cierra y abre la paleta");
  assert.equal(resolveKey(ev("k", { metaKey: true }), base({ dialog: true }), NO_SEQ).action, null, "con otro diálogo u hoja abierta no se apila");
});

test("resolveKey: con la paleta abierta nada más es atajo (la paleta maneja sus flechas)", async () => {
  const { resolveKey } = await K();
  for (const k of ["j", "Escape", "Enter", "ArrowDown", "e"]) assert.equal(resolveKey(ev(k), base({ palette: true, field: true }), NO_SEQ).action, null, k);
});

test("resolveKey: G y después I/B/A va a Bandeja, Tablero y Actividad; vence; otra tecla se descarta", async () => {
  const { resolveKey, SEQ_MS } = await K();
  const g = resolveKey(ev("g"), base(), NO_SEQ);
  assert.equal(g.action, "seq");
  assert.equal(g.seq.g, 10_000);
  const at = (ms: number) => base({ now: 10_000 + ms });
  assert.equal(resolveKey(ev("i"), at(300), g.seq).action, "goInbox");
  assert.equal(resolveKey(ev("b"), at(300), g.seq).action, "goBoard");
  assert.equal(resolveKey(ev("a"), at(300), g.seq).action, "goActivity");
  assert.deepEqual(resolveKey(ev("a"), at(300), g.seq).seq, { g: 0 }, "la secuencia se consume");
  // G y después E no marca terminada: se descarta (y se come la tecla).
  const e = resolveKey(ev("e"), at(300), g.seq);
  assert.equal(e.action, "swallow");
  assert.deepEqual(e.seq, { g: 0 });
  // Vencida, la letra vuelve a ser lo que es.
  assert.equal(resolveKey(ev("a"), at(SEQ_MS + 1), g.seq).action, null);
  assert.equal(resolveKey(ev("e"), at(SEQ_MS + 1), g.seq).action, "done");
  // Un campo en el medio la corta.
  assert.deepEqual(resolveKey(ev("i"), { ...at(300), field: true }, g.seq), { action: null, seq: { g: 0 } });
});

test("resolveKey: con el menú ⋯ abierto sus letras ganan (P fija, R renombra) y la G pendiente se pierde", async () => {
  const { resolveKey } = await K();
  const m = base({ menu: true });
  assert.deepEqual(resolveKey(ev("p"), m, NO_SEQ), { action: "menuKey", arg: "p", seq: { g: 0 } });
  assert.deepEqual(resolveKey(ev("a"), m, { g: 9_900 }), { action: "menuKey", arg: "a", seq: { g: 0 } }, "G y A con el menú abierto es archivar del menú, no Actividad");
  assert.equal(resolveKey(ev("j"), m, NO_SEQ).action, "menuKey");
  assert.equal(resolveKey(ev("Escape"), m, NO_SEQ).action, "menuClose");
  assert.equal(resolveKey(ev("Escape"), base({ menu: true, field: true, menuForm: true }), NO_SEQ).action, "menuClose", "Esc cierra el menú esté el foco donde esté");
  assert.equal(resolveKey(ev("p"), base({ menu: true, menuForm: true, field: true }), NO_SEQ).action, null, "escribiendo en el formulario del menú");
  assert.equal(resolveKey(ev("p"), base({ menu: true, menuField: true, field: true }), NO_SEQ).action, null, "escribiendo en el buscador de Filtrar");
  assert.equal(resolveKey(ev("p", { metaKey: true }), m, NO_SEQ).action, null);
});

test("resolveKey: con un diálogo u hoja abiertos no hay atajos (Esc lo cierra el propio diálogo)", async () => {
  const { resolveKey } = await K();
  const d = base({ dialog: true, session: "m/s" });
  for (const k of ["j", "e", "Escape", "Enter", "c", "g"]) assert.equal(resolveKey(ev(k), d, NO_SEQ).action, null, k);
});

test("resolveKey: Esc cierra la barra asomada, después la sesión; nunca mientras se escribe", async () => {
  const { resolveKey } = await K();
  assert.equal(resolveKey(ev("Escape"), base({ peek: true, session: "m/s" }), NO_SEQ).action, "peekClose");
  assert.equal(resolveKey(ev("Escape"), base({ session: "m/s" }), NO_SEQ).action, "close");
  assert.equal(resolveKey(ev("Escape"), base(), NO_SEQ).action, null);
  assert.equal(resolveKey(ev("Escape"), base({ session: "m/s", typing: true }), NO_SEQ).action, null);
  assert.equal(resolveKey(ev("Escape"), base({ session: "m/s", field: true }), NO_SEQ).action, null);
});

test("resolveKey: Y/N pasan por dockKey con sus guardas (600 ms, sin respuesta en camino, pedido con teclas)", async () => {
  const { resolveKey } = await K();
  const dock = (o = {}) => ({ busy: false, shownMs: 900, dock: { keys: true }, ...o });
  const s = (d: unknown) => base({ session: "m/s", dock: d });
  assert.equal(resolveKey(ev("y"), s(dock()), NO_SEQ).action, "approve");
  assert.equal(resolveKey(ev("N"), s(dock()), NO_SEQ).action, "deny");
  assert.equal(resolveKey(ev("y"), s(dock({ shownMs: 100 })), NO_SEQ).action, null, "recién aparecido");
  assert.equal(resolveKey(ev("y"), s(dock({ busy: true })), NO_SEQ).action, null, "respuesta en camino");
  assert.equal(resolveKey(ev("y"), s(dock({ dock: { keys: false } })), NO_SEQ).action, null, "pregunta sin teclas");
  assert.equal(resolveKey(ev("y"), s(null), NO_SEQ).action, null, "sin permiso acoplado");
  assert.equal(resolveKey(ev("y", { repeat: true }), s(dock()), NO_SEQ).action, null);
  assert.equal(resolveKey(ev("y"), { ...s(dock()), field: true }, NO_SEQ).action, null);
});

test("resolveKey: ⇧F agranda la sesión abierta; ←/→ pasan de coordinadora sin sesión abierta", async () => {
  const { resolveKey } = await K();
  assert.equal(resolveKey(ev("F", { shiftKey: true }), base({ session: "m/s" }), NO_SEQ).action, "full");
  assert.equal(resolveKey(ev("F", { shiftKey: true }), base(), NO_SEQ).action, null);
  assert.equal(resolveKey(ev("ArrowLeft"), base({ view: "coord" }), NO_SEQ).action, "coordPrev");
  assert.equal(resolveKey(ev("ArrowRight"), base({ view: "coord" }), NO_SEQ).action, "coordNext");
  assert.equal(resolveKey(ev("ArrowRight"), base({ view: "coord", session: "m/s" }), NO_SEQ).action, null);
  assert.equal(resolveKey(ev("ArrowRight"), base({ view: "board" }), NO_SEQ).action, null);
});

test("resolveKey: ⌘\\ y ⌥⌘1…9 andan en cualquier lado, como antes", async () => {
  const { resolveKey } = await K();
  assert.equal(resolveKey(ev("\\", { metaKey: true }), base({ field: true }), NO_SEQ).action, "sidebar");
  assert.equal(resolveKey(ev("\\", { ctrlKey: true }), base(), NO_SEQ).action, "sidebar");
  assert.equal(resolveKey(ev("\\", { metaKey: true, shiftKey: true }), base(), NO_SEQ).action, null);
  assert.deepEqual(resolveKey(ev("¡", { code: "Digit2", metaKey: true, altKey: true }), base({ field: true }), NO_SEQ), { action: "workspace", arg: "w2", seq: { g: 0 } });
  assert.equal(resolveKey(ev("x", { code: "Digit9", metaKey: true, altKey: true }), base(), NO_SEQ).action, null, "no hay noveno workspace");
});

test("moveCursor: baja y sube por el orden visible, se queda en los bordes y arranca si no hay", async () => {
  const { moveCursor } = await K();
  const order = ["a", "b", "c"];
  assert.equal(moveCursor(order, "a", 1), "b");
  assert.equal(moveCursor(order, "c", 1), "c");
  assert.equal(moveCursor(order, "a", -1), "a");
  assert.equal(moveCursor(order, "", 1), "a");
  assert.equal(moveCursor(order, "", -1), "c");
  assert.equal(moveCursor(order, "se-fue", 1), "a", "la tarjeta desapareció: arranca de nuevo");
  assert.equal(moveCursor([], "a", 1), "");
});

test("keyLabels: lo que se muestra de cada atajo, en Mac y fuera", async () => {
  const { keyLabels } = await K();
  assert.deepEqual(keyLabels("palette", true), ["⌘K"]);
  assert.deepEqual(keyLabels("palette", false), ["Ctrl K"]);
  assert.deepEqual(keyLabels("goInbox", true), ["G", "I"]);
  assert.deepEqual(keyLabels("open", true), ["↵"]);
  assert.deepEqual(keyLabels("close", true), ["Esc"]);
  assert.deepEqual(keyLabels("full", true), ["⇧F"]);
  assert.deepEqual(keyLabels("sidebar", false), ["Ctrl \\"]);
  assert.deepEqual(keyLabels("workspace", true), ["⌥⌘1…9"]);
});

test("helpGroups: la hoja de atajos sale entera de la tabla, por grupos", async () => {
  const { helpGroups, SHORTCUTS } = await K();
  const groups = helpGroups(true);
  assert.deepEqual(groups.map((g: any) => g.group), ["General", "Moverse", "Sesión"]);
  const ids = groups.flatMap((g: any) => g.items.map((i: any) => i.id));
  assert.deepEqual([...ids].sort(), SHORTCUTS.map((s: any) => s.id).sort(), "ningún atajo afuera de la hoja");
  const reply = groups.flatMap((g: any) => g.items).find((i: any) => i.id === "reply");
  assert.deepEqual(reply.keys, ["R"]);
});

test("normalize: sin tildes ni mayúsculas", async () => {
  const { normalize } = await K();
  assert.equal(normalize("Migración ÁÉÍÓÚ Ñandú"), "migracion aeiou nandu");
});

test("fuzzyScore: todas las palabras tienen que estar; inicio de palabra gana a medio; subsecuencia vale menos", async () => {
  const { fuzzyScore } = await K();
  assert.ok(fuzzyScore("pr 412", "Revisar el PR 412 de pagos") > 0);
  assert.equal(fuzzyScore("pr 999", "Revisar el PR 412 de pagos"), -1);
  assert.ok(fuzzyScore("migracion", "Migración del login") > 0, "sin tildes");
  assert.ok(fuzzyScore("ACTIV", "actividad") > 0, "sin mayúsculas");
  assert.ok(fuzzyScore("pag", "Revisar pagos") > fuzzyScore("ago", "Revisar pagos"), "inicio de palabra antes que en el medio");
  assert.ok(fuzzyScore("ago", "Revisar pagos") > fuzzyScore("rvpg", "Revisar pagos"), "seguido antes que salteado");
  assert.ok(fuzzyScore("rvpg", "Revisar pagos") > 0, "salteado igual entra");
  assert.equal(fuzzyScore("zz", "Revisar pagos"), -1);
  // Salteada, pero no desparramada: arranca en el inicio de una palabra y no se estira más del triple.
  assert.equal(fuzzyScore("pagos", "Copy de la página de precios"), -1);
  assert.equal(fuzzyScore("pagos", "Limpiar logs viejos de staging"), -1);
  assert.equal(fuzzyScore("evsr", "Revisar pagos"), -1, "salteada desde el medio de una palabra no cuenta");
  assert.equal(fuzzyScore("", "lo que sea"), 0);
});

test("paletteItems: primero las acciones de la seleccionada, después Ir a, Acciones y Sesiones", async () => {
  const { paletteItems } = await K();
  const sessions = [{ sid: "m/1", title: "Revisar el PR 412", project: "billing", machine: "mbp", state: "decide" }];
  const items = paletteItems({ mac: true, target: { sid: "m/1", title: "Revisar el PR 412", open: true, waiting: false, done: false, canMessage: true, archived: false }, dockKeys: true, sessions, dark: false });
  const groups = [...new Set(items.map((i: any) => i.group))];
  assert.deepEqual(groups, ["Sesión seleccionada", "Ir a", "Acciones", "Sesiones"]);
  const sel = items.filter((i: any) => i.group === "Sesión seleccionada").map((i: any) => i.id);
  assert.deepEqual(sel, ["approve", "deny", "reply", "waiting", "done", "priority"]);
  const goBoard = items.find((i: any) => i.id === "goBoard");
  assert.deepEqual(goBoard.keys, ["G", "B"], "las teclas salen de la tabla");
  const s = items.find((i: any) => i.group === "Sesiones");
  assert.equal(s.sid, "m/1");
  assert.equal(s.label, "Revisar el PR 412 · billing");
  assert.deepEqual(s.keys, ["↵"]);
});

test("paletteItems: sin permiso no hay Aprobar; cerrada se ofrece Abrir; marcada ofrece quitar; sin composer no hay Responder", async () => {
  const { paletteItems } = await K();
  const t = { sid: "m/1", title: "X", open: false, waiting: true, done: false, canMessage: false, archived: false };
  const items = paletteItems({ mac: true, target: t, dockKeys: false, sessions: [], dark: true });
  const sel = items.filter((i: any) => i.group === "Sesión seleccionada");
  assert.deepEqual(sel.map((i: any) => i.id), ["open", "waiting", "done", "priority"]);
  assert.equal(sel.find((i: any) => i.id === "waiting").label, "Quitar «Esperando a otros»");
  assert.ok(items.some((i: any) => i.id === "theme" && i.label === "Cambiar a modo claro"));
  const none = paletteItems({ mac: true, target: null, dockKeys: false, sessions: [], dark: false });
  assert.ok(!none.some((i: any) => i.group === "Sesión seleccionada"));
  const arch = paletteItems({ mac: true, target: { ...t, archived: true }, dockKeys: false, sessions: [], dark: false });
  assert.ok(!arch.some((i: any) => i.id === "priority"), "una archivada no tiene prioridad (como la cabecera)");
});

test("paletteFilter: vacío deja todo; con texto filtra difuso y ordena dentro de cada grupo", async () => {
  const { paletteFilter } = await K();
  const items = [
    { id: "goBoard", group: "Ir a", label: "Tablero", keywords: "sesiones kanban" },
    { id: "goActivity", group: "Ir a", label: "Actividad", keywords: "" },
    { id: "s1", group: "Sesiones", label: "Migrar el login a passkeys · atlas-api", keywords: "mbp" },
    { id: "s2", group: "Sesiones", label: "Revisar el PR 412 de pagos · billing-web", keywords: "imac" },
    { id: "s3", group: "Sesiones", label: "Arreglar pagina de pagos · billing-web", keywords: "mbp" },
  ];
  assert.equal(paletteFilter(items, "  ").length, 5);
  assert.deepEqual(paletteFilter(items, "pr 412").map((i: any) => i.id), ["s2"]);
  assert.deepEqual(paletteFilter(items, "PÁGOS").map((i: any) => i.id), ["s2", "s3"], "orden estable entre iguales");
  assert.deepEqual(paletteFilter(items, "kanban").map((i: any) => i.id), ["goBoard"], "por las palabras clave");
  assert.deepEqual(paletteFilter(items, "imac").map((i: any) => i.id), ["s2"], "por la máquina");
  assert.deepEqual(paletteFilter(items, "zzz"), []);
  // Grupo antes que puntaje: Ir a sigue arriba de Sesiones.
  assert.deepEqual(paletteFilter(items, "a").map((i: any) => i.group).filter((g: string, i: number, a: string[]) => a.indexOf(g) === i), ["Ir a", "Sesiones"]);
});

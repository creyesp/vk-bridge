import { test } from "node:test";
import assert from "node:assert/strict";
import { summarize } from "../src/activity.ts";
import { history } from "../src/history.ts";

const wrap = (at: string, recap: string) => ({ kind: "tool", at, name: "mcp__ccd_turn__wrap_up", input: JSON.stringify({ recap }) });

test("summarize guarda los cierres de la sesión (el recap de cada wrap_up)", () => {
  const s = summarize([
    { kind: "user", at: "2026-12-01T10:00:00Z" }, wrap("2026-12-01T10:30:00Z", "Quedó el PR 77."),
    { kind: "tool", at: "2026-12-01T10:31:00Z", name: "mcp__ccd_turn__wrap_up", input: "{roto" },
    { kind: "tool", at: "2026-12-01T10:32:00Z", name: "Bash", input: "{}" },
  ] as any);
  assert.deepEqual(s.recaps, [{ at: "2026-12-01T10:30:00Z", text: "Quedó el PR 77." }]);
});

test("history: por día, lo más nuevo arriba: cierres, terminadas a mano y borradores mandados", () => {
  const now = new Date("2026-12-02T15:00:00Z");
  const sessions = [
    { machine: "mac", sessionId: "A", project: "os", title: "Historial", finishedAt: "2026-12-02T14:00:00Z",
      summary: summarize([wrap("2026-12-01T10:30:00Z", "Primera parte."), wrap("2026-12-02T13:00:00Z", "Listo el historial.")] as any) },
    { machine: "linux", sessionId: "B", project: "dl", title: "Correos", summary: summarize([wrap("2026-11-20T10:00:00Z", "Viejo.")] as any) },
  ];
  const drafts = [
    { id: "d1", title: "", prompt: "Idea mandada\nmás", project: "os", machine: "mac", sentAt: "2026-12-02T09:00:00Z", sentTo: { machine: "mac", sessionId: "A", via: "new" } },
    { id: "d2", title: "Sin mandar", prompt: "x", project: "os", machine: "mac" },
  ];
  const r = history(sessions as any, drafts as any, { days: 7, tz: "UTC", now });
  assert.deepEqual(r.days.map((d) => d.date), ["2026-12-02", "2026-12-01"]);
  assert.deepEqual(r.days[0].items.map((i) => [i.kind, i.title, i.text ?? ""]), [
    ["finished", "Historial", ""], ["recap", "Historial", "Listo el historial."], ["sent", "Idea mandada", ""],
  ]);
  assert.deepEqual(r.days[0].items[2].session, { machine: "mac", sessionId: "A" });
  assert.deepEqual(r.days[1].items.map((i) => i.text), ["Primera parte."]);
  assert.equal(history(sessions as any, drafts as any, { days: 7, tz: "UTC", now, project: "dl" }).days.length, 0);
  assert.equal(history(sessions as any, drafts as any, { days: 30, tz: "UTC", now, machine: "linux" }).days[0].items[0].text, "Viejo.");
});

test("history: varios proyectos a la vez", () => {
  const now = new Date("2026-12-02T15:00:00Z");
  const ss = ["os", "dl", "um"].map((p) => ({ machine: "mac", sessionId: p, project: p, title: p, finishedAt: "2026-12-02T10:00:00Z" }));
  assert.equal(history(ss as any, [], { days: 1, tz: "UTC", now, project: ["os", "um"] }).days[0].items.length, 2);
});

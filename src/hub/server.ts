import http from "node:http";
import { readFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { readBody } from "../agent/server.ts";
import { answersFor } from "../agent/pending.ts";
import { boardView, toCard, PALETTE, defaultColor } from "../board-view.ts";
import { activity } from "../activity.ts";
import { history } from "../history.ts";
import { writeSse } from "../sse.ts";
import { machineForToken } from "./machines.ts";
import { MANUAL_STATES, PRIORITIES, type HubStore } from "./store.ts";
import { RoadmapStore } from "./roadmap-store.ts";
import { applyOp, NotFound } from "./roadmap-ops.ts";
import { roadmapFor } from "./roadmap-view.ts";
import { TranscriptStore, MACHINE } from "./transcripts.ts";
import { PERMISSION_MODES, MODELS, MODEL_OPTIONS, PROMPT_MAX } from "../agent/launch.ts";
import { randomUUID } from "node:crypto";
import type { CommandBus } from "./commands.ts";
import type { CommandResult } from "../agent/link.ts";
import type { PublicSession } from "../public-session.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const MAX_TEXT = 20_000;
export const FILE_MAX = 10 * 1024 * 1024;
const FILE_TTL_MS = 2 * 60_000;
const SID = /^[A-Za-z0-9_-]{1,100}$/;
type Upload = { machine: string; name: string; data: Buffer; expires: number };

export type HubServerOpts = {
  port?: number; store: HubStore; bus: CommandBus; allowedUsers: string[];
  /** Dónde se guarda la conversación de cada sesión (default: junto a hub-state.json, en memoria de tests no). */
  transcripts?: TranscriptStore;
  /** Nombres con los que se llega al tablero detrás de «tailscale serve» (p. ej. maquina.tailnet.ts.net). */
  allowedHosts?: string[];
  /** Roadmap (hub-roadmap.json). Sin él, uno en un directorio temporal (tests). */
  roadmap?: RoadmapStore;
  now?: () => Date; log?: (m: string) => void;
};

/** Centro: tablero (detrás de tailscale serve) y rutas de los agentes (con token de máquina). Solo 127.0.0.1. */
export async function startHubServer(o: HubServerOpts) {
  const log = o.log ?? (() => {});
  const now = o.now ?? (() => new Date());
  let port = o.port ?? 13303;
  const allowed = new Set(o.allowedUsers.map((u) => u.trim().toLowerCase()).filter(Boolean));
  const allowedHosts = new Set((o.allowedHosts ?? []).map((h) => h.trim().toLowerCase()).filter(Boolean));
  const send = (res: http.ServerResponse, code: number, body?: unknown, type = "application/json") => {
    if (res.headersSent) return;
    res.writeHead(code, { "content-type": type, "cache-control": "no-store" });
    res.end(body === undefined ? undefined : type === "application/json" ? JSON.stringify(body) : (body as string | Buffer));
  };
  const transcripts = o.transcripts ?? new TranscriptStore(mkdtempSync(join(tmpdir(), "vkb-hub-")));
  const roadmap = o.roadmap ?? RoadmapStore.load(join(mkdtempSync(join(tmpdir(), "vkb-rm-")), "hub-roadmap.json"));
  const ctx = { hasWorkspace: (id: string) => o.store.hasWorkspace(id) };
  const roadmapGet = (res: http.ServerResponse, url: URL) =>
    send(res, 200, { ok: true, ...roadmapFor(roadmap, o.store.sessions(), url.searchParams.get("workspace") || "main", now(), url.searchParams.get("archived") === "1") });
  const roadmapPost = (res: http.ServerResponse, body: any, actor: string) => {
    try { return send(res, 200, applyOp(roadmap, body, actor, now(), ctx)); }
    catch (e) { return send(res, e instanceof NotFound ? 404 : 400, { ok: false, reason: (e as Error).message }); }
  };
  const uploads = new Map<string, Upload>();
  const sweep = () => { const t = Date.now(); for (const [k, u] of uploads) if (u.expires < t) uploads.delete(k); };
  const json = async (req: http.IncomingMessage, limit = 2_000_000): Promise<any> => {
    try { return JSON.parse((await readBody(req, limit)) ?? ""); } catch { return undefined; }
  };

  // Una máquina revocada por el CLI se entera en el próximo latido.
  o.bus.onBeat = () => {
    o.store.reloadMachines();
    for (const m of o.bus.machines()) if (!o.store.machine(m)) { o.bus.detach(m); log(`máquina ${m} revocada: conexión cortada`); }
  };

  const agentRoute = async (req: http.IncomingMessage, res: http.ServerResponse, url: URL) => {
    o.store.reloadMachines();
    const token = String(req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
    const m = machineForToken(o.store.machines(), token);
    if (!m) return send(res, 401, { error: "token" });
    o.store.touch(m.name, now());
    o.bus.touch(m.name);
    if (req.method === "GET" && url.pathname === "/agent/commands") {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
      o.bus.attach(m.name, res);
      writeSse(res, "hello", { machine: m.name });
      log(`máquina ${m.name} conectada`);
      res.on("close", () => log(`máquina ${m.name} desconectada`));
      return;
    }
    if (req.method === "GET" && url.pathname === "/agent/transcript-cursors") return send(res, 200, transcripts.cursors(m.name));
    const fm = url.pathname.match(/^\/agent\/files\/([A-Za-z0-9-]+)$/);
    if (req.method === "GET" && fm) {
      sweep();
      const u = uploads.get(fm[1]);
      if (!u || u.machine !== m.name) return send(res, 404);
      res.writeHead(200, { "content-type": "application/octet-stream", "cache-control": "no-store" });
      return res.end(u.data);
    }
    if (req.method === "GET" && url.pathname === "/agent/roadmap") return roadmapGet(res, url);
    if (req.method !== "POST") return send(res, 404);
    // La foto puede traer más de mil sesiones (las previas a vk-bridge): tope propio.
    const body = await json(req, url.pathname === "/agent/transcript" ? 60_000_000 : url.pathname === "/agent/snapshot" ? 30_000_000 : 2_000_000);
    if (body === undefined) return url.pathname === "/agent/transcript" ? send(res, 413) : send(res, 400);
    if (url.pathname === "/agent/roadmap") return roadmapPost(res, body, `machine:${m.name}`);
    if (url.pathname === "/agent/transcript") {
      const ok = typeof body.sessionId === "string" && SID.test(body.sessionId) && Number.isInteger(body.fromBytes) && Number.isInteger(body.toBytes)
        && Array.isArray(body.entries) && Array.isArray(body.images ?? []);
      if (!ok) return send(res, 400);
      // Eliminada desde el tablero: se acepta y se descarta, así la máquina no reintenta.
      if (o.store.isDeleted(m.name, body.sessionId)) return send(res, 200, { ok: true, bytes: body.toBytes });
      const r = transcripts.append(m.name, body.sessionId, { fromBytes: body.fromBytes, toBytes: body.toBytes, entries: body.entries, images: body.images ?? [], reset: body.reset === true });
      return send(res, r.ok ? 200 : 409, r);
    }
    if (url.pathname === "/agent/usage") {
      if (typeof body.sessionId !== "string" || !SID.test(body.sessionId) || !Array.isArray(body.rows)) return send(res, 400);
      if (o.store.isDeleted(m.name, body.sessionId)) return send(res, 200, { ok: true, rows: 0 });
      return send(res, 200, { ok: true, rows: transcripts.setUsage(m.name, body.sessionId, body.rows) });
    }
    if (url.pathname === "/agent/schedules") {
      if (!Array.isArray(body.tasks)) return send(res, 400);
      return send(res, 200, { ok: true, tasks: o.store.setSchedules(m.name, body.tasks) });
    }
    if (url.pathname === "/agent/ping") return send(res, 200, { ok: true });
    if (url.pathname === "/agent/snapshot") {
      if (!Array.isArray(body.sessions)) return send(res, 400);
      o.store.applySnapshot(m.name, body.mode === "away" ? "away" : "present", body.sessions.map(clean), now());
      return send(res, 200, { ok: true });
    }
    if (url.pathname === "/agent/sessions") {
      if (!body.session || typeof body.session.sessionId !== "string") return send(res, 400);
      o.store.upsert(m.name, clean(body.session), now());
      return send(res, 200, { ok: true });
    }
    const r = url.pathname.match(/^\/agent\/commands\/([^/]+)\/result$/);
    if (r) return send(res, o.bus.settle(m.name, decodeURIComponent(r[1]), body.ok ? (body.data !== undefined ? { ok: true, data: body.data } : { ok: true }) : { ok: false, reason: String(body.reason ?? "error") }) ? 200 : 404, {});
    return send(res, 404);
  };

  const srv = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    try {
      if (url.pathname.startsWith("/agent/")) return await agentRoute(req, res, url);
      if (req.method === "GET" && url.pathname === "/health") return send(res, 200, { ok: true });

      // Tablero: solo personas que Tailscale identifica y que están en la lista.
      const user = String(req.headers["tailscale-user-login"] ?? "").toLowerCase();
      const host = String(req.headers.host ?? "");
      // El Host se valida siempre: con DNS rebinding una página podría mandar el header de Tailscale.
      const hostName = host.replace(/:443$/, "");
      if (![`127.0.0.1:${port}`, `localhost:${port}`].includes(host) && !allowedHosts.has(hostName.toLowerCase())) return send(res, 403, { error: "host" });
      if (!user || !allowed.has(user)) return send(res, 403, { error: "usuario" });

      if (req.method === "GET" && url.pathname === "/") {
        return send(res, 200, readFileSync(join(HERE, "..", "board.html"), "utf8"), "text/html; charset=utf-8");
      }
      // Para instalar el tablero como app: manifiesto e íconos, detrás de los mismos controles. Sin service worker.
      if (req.method === "GET" && url.pathname === "/manifest.webmanifest") {
        return send(res, 200, readFileSync(join(HERE, "..", "web", "manifest.webmanifest"), "utf8"), "application/manifest+json; charset=utf-8");
      }
      const im = url.pathname.match(/^\/icons\/(icon-192|icon-512|apple-touch-icon)\.png$/);
      if (req.method === "GET" && im) return send(res, 200, readFileSync(join(HERE, "..", "web", "icons", `${im[1]}.png`)), "image/png");
      const wm = url.pathname.match(/^\/web\/(markdown|conversation|tree|activity-view|board|phone|keys|queued|terminal|roadmap|roadmap-ui|roadmap-edit)\.js$/);
      if (req.method === "GET" && wm) return send(res, 200, readFileSync(join(HERE, "..", "web", `${wm[1]}.js`), "utf8"), "text/javascript; charset=utf-8");
      // Las dos hojas de estilo del tablero: los tokens (claro y oscuro) y los componentes.
      const cm = url.pathname.match(/^\/web\/(tokens|board)\.css$/);
      if (req.method === "GET" && cm) return send(res, 200, readFileSync(join(HERE, "..", "web", `${cm[1]}.css`), "utf8"), "text/css; charset=utf-8");
      if (req.method === "GET" && url.pathname === "/api/roadmap") return roadmapGet(res, url);
      if (req.method === "GET" && url.pathname === "/api/board") {
        // «Te toca» se parte en «Decidir» y «Revisar»: la pregunta del último cierre sale de la conversación guardada.
        const withAsks = o.store.sessions().map((r) => (r.status === "In review" && !r.archived && transcripts.summary(r.machine, r.sessionId)?.asks ? { ...r, asks: true } : r));
        return send(res, 200, { ...boardView(withAsks, o.store.machines(), (m) => o.bus.connected(m), now(), {
          project: url.searchParams.get("project") || undefined, agent: url.searchParams.get("agent") || undefined,
          machine: url.searchParams.get("machine") || undefined, archived: url.searchParams.get("archived") === "1", allDone: url.searchParams.get("done") === "all",
        }, o.store.projectColors()), models: MODEL_OPTIONS, drafts: o.store.drafts().filter((d) => !d.sentAt).map((d) => ({ ...d, workspace: o.store.draftWorkspace(d) })),
          workspaces: o.store.workspaces(), accounts: o.store.accounts(), folders: o.store.folders(), assignmentVersion: o.store.assignmentVersion() });
      }
      // Las tareas programadas locales de cada máquina, cada una con sus ejecuciones (todas, no solo las de 24 h).
      if (req.method === "GET" && url.pathname === "/api/schedules") {
        const ws = url.searchParams.get("workspace");
        return send(res, 200, { schedules: o.store.schedules().filter((t) => !ws || t.workspace === ws)
          .map((t) => ({ ...t, runs: t.runs.map((r) => ({ ...toCard(r, o.bus.connected(t.machine)), createdAt: r.createdAt })) })) });
      }
      const dm = url.pathname.match(/^\/api\/machines\/([^/]+)\/dirs$/);
      if (req.method === "GET" && dm) {
        const name = decodeURIComponent(dm[1]);
        if (!o.store.machine(name)) return send(res, 404, { ok: false, reason: "máquina inexistente" });
        const r = await o.bus.send(name, { type: "list-dirs", path: (url.searchParams.get("path") ?? "").slice(0, 4096) }, 10_000);
        return send(res, 200, r.ok ? { ok: true, ...(r.data as object) } : r);
      }
      if (req.method === "GET" && url.pathname === "/api/activity") {
        const days = Number(url.searchParams.get("days") ?? 30), tz = url.searchParams.get("tz") || "UTC";
        if (!Number.isInteger(days) || days < 1 || days > 90) return send(res, 400, { error: "días" });
        try { new Intl.DateTimeFormat("en", { timeZone: tz }); } catch { return send(res, 400, { error: "zona horaria" }); }
        const ws = url.searchParams.get("workspace");
        const list = o.store.sessions().filter((r) => r.engaged && (!ws || r.workspace === ws)).map((r) => ({
          project: r.project, machine: r.machine, createdAt: r.createdAt, finishedAt: r.finishedAt, summary: transcripts.summary(r.machine, r.sessionId), usage: transcripts.usage(r.machine, r.sessionId),
        }));
        const saved = o.store.projectColors();
        const colors = Object.fromEntries([...new Set(list.map((x) => x.project))].map((p) => [p, PALETTE.includes(saved[p]) ? saved[p] : defaultColor(p)]));
        return send(res, 200, { ...activity(list, { days, tz, now: now(), project: url.searchParams.getAll("project").filter(Boolean), machine: url.searchParams.getAll("machine").filter(Boolean) }), colors });
      }
      if (req.method === "GET" && url.pathname === "/api/history") {
        const days = Number(url.searchParams.get("days") ?? 30), tz = url.searchParams.get("tz") || "UTC";
        if (!Number.isInteger(days) || days < 1 || days > 90) return send(res, 400, { error: "días" });
        try { new Intl.DateTimeFormat("en", { timeZone: tz }); } catch { return send(res, 400, { error: "zona horaria" }); }
        const ws = url.searchParams.get("workspace");
        const list = o.store.sessions().filter((r) => r.engaged && (!ws || r.workspace === ws)).map((r) => ({
          machine: r.machine, sessionId: r.sessionId, project: r.project, title: r.appTitle ?? r.title, finishedAt: r.finishedAt, summary: transcripts.summary(r.machine, r.sessionId),
        }));
        return send(res, 200, history(list, o.store.drafts().filter((d) => !ws || o.store.draftWorkspace(d) === ws), { days, tz, now: now(), project: url.searchParams.getAll("project").filter(Boolean), machine: url.searchParams.getAll("machine").filter(Boolean) }));
      }
      const tm = url.pathname.match(/^\/api\/sessions\/([^/]+)\/([^/]+)\/(transcript|media\/([^/]+))$/);
      if (req.method === "GET" && tm) {
        const [mach, sid] = [decodeURIComponent(tm[1]), decodeURIComponent(tm[2])];
        if (!MACHINE.test(mach) || !SID.test(sid)) return send(res, 404);
        if (tm[3] === "transcript") {
          const after = Math.max(0, Number(url.searchParams.get("after") ?? 0) || 0);
          return send(res, 200, transcripts.read(mach, sid, after, 2000));
        }
        const img = transcripts.media(mach, sid, decodeURIComponent(tm[4]));
        if (!img) return send(res, 404);
        res.writeHead(200, { "content-type": img.mime, "cache-control": "private, max-age=86400", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'" });
        return res.end(img.data);
      }
      if (req.method !== "POST") return send(res, 404);
      if (!String(req.headers["content-type"] ?? "").startsWith("application/json")) return send(res, 415);
      const origin = req.headers.origin;
      if (origin) { try { if (new URL(origin).host !== host) return send(res, 403, { error: "origen" }); } catch { return send(res, 403); } }
      const isFile = /\/files$/.test(url.pathname);
      const body = await json(req, isFile ? Math.ceil(FILE_MAX * 4 / 3) + 10_000 : 100_000);
      if (body === undefined) return isFile ? send(res, 413, { ok: false, reason: "el archivo pasa de 10 MB" }) : send(res, 400);

      if (url.pathname === "/api/roadmap") return roadmapPost(res, body, `board:${user}`);
      const pc = url.pathname.match(/^\/api\/projects\/([^/]+)\/color$/);
      if (pc) {
        const name = decodeURIComponent(pc[1]);
        if (!PALETTE.includes(body.color) || !name || name.length > 200) return send(res, 400);
        o.store.setProjectColor(name, body.color);
        return send(res, 200, { ok: true });
      }
      const pm = url.pathname.match(/^\/api\/sessions\/([^/]+)\/([^/]+)\/priority$/);
      if (pm) {
        const p = body.priority ?? null;
        if (p !== null && !PRIORITIES.includes(p)) return send(res, 400, { ok: false, reason: "prioridad inválida" });
        const ok = o.store.setPriority(decodeURIComponent(pm[1]), decodeURIComponent(pm[2]), p);
        return ok ? send(res, 200, { ok: true }) : send(res, 404, { ok: false, reason: "sesión inexistente" });
      }
      const co = url.pathname.match(/^\/api\/sessions\/([^/]+)\/([^/]+)\/coordinator$/);
      if (co) {
        const ok = o.store.setCoordinator(decodeURIComponent(co[1]), decodeURIComponent(co[2]), body.on === true);
        return ok ? send(res, 200, { ok: true }) : send(res, 404, { ok: false, reason: "sesión inexistente" });
      }
      const ms = url.pathname.match(/^\/api\/sessions\/([^/]+)\/([^/]+)\/manual$/);
      if (ms) {
        const [machine, sessionId] = [decodeURIComponent(ms[1]), decodeURIComponent(ms[2])];
        const state = body.state ?? null;
        if (state !== null && !MANUAL_STATES.includes(state)) return send(res, 400, { ok: false, reason: "estado inválido" });
        const ok = o.store.setManual(machine, sessionId, state, typeof body.note === "string" ? body.note : "", now());
        return ok ? send(res, 200, { ok: true }) : send(res, 404, { ok: false, reason: "sesión inexistente" });
      }
      // Carpetas de la barra lateral.
      if (url.pathname === "/api/folders") {
        try { return send(res, 200, { ok: true, folder: o.store.createFolder(String(body.workspace ?? ""), String(body.name ?? "")) }); }
        catch (e) { return send(res, 400, { ok: false, reason: (e as Error).message }); }
      }
      const fr = url.pathname.match(/^\/api\/folders\/([A-Za-z0-9]{1,40})(\/delete)?$/);
      if (fr) {
        const ok = fr[2] ? o.store.deleteFolder(fr[1]) : o.store.renameFolder(fr[1], String(body.name ?? ""));
        return ok ? send(res, 200, { ok: true }) : send(res, 400, { ok: false, reason: "carpeta o nombre inválido" });
      }
      // Workspaces: un nivel arriba de los proyectos.
      if (url.pathname === "/api/workspaces") {
        try { return send(res, 200, { ok: true, workspace: o.store.createWorkspace(String(body.name ?? "")) }); }
        catch (e) { return send(res, 400, { ok: false, reason: (e as Error).message }); }
      }
      const wr = url.pathname.match(/^\/api\/workspaces\/([A-Za-z0-9]{1,40})$/);
      if (wr) return o.store.renameWorkspace(wr[1], String(body.name ?? "")) ? send(res, 200, { ok: true }) : send(res, 400, { ok: false, reason: "workspace o nombre inválido" });
      if (url.pathname === "/api/accounts/workspace") {
        if (!MACHINE.test(String(body.machine)) || !/^\.claude[\w.-]*$/.test(String(body.account))) return send(res, 400, { ok: false, reason: "cuenta inválida" });
        try { o.store.setAccountWorkspace(String(body.machine), String(body.account), String(body.workspace)); return send(res, 200, { ok: true }); }
        catch (e) { return send(res, 400, { ok: false, reason: (e as Error).message }); }
      }
      const pw = url.pathname.match(/^\/api\/projects\/([^/]+)\/workspace$/);
      if (pw) {
        try { o.store.setProjectWorkspace(decodeURIComponent(pw[1]).slice(0, 100), body.workspace === null ? null : String(body.workspace)); return send(res, 200, { ok: true }); }
        catch (e) { return send(res, 400, { ok: false, reason: (e as Error).message }); }
      }
      const sw = url.pathname.match(/^\/api\/schedules\/([^/]+)\/([^/]+)\/workspace$/);
      if (sw) {
        try { o.store.setScheduleWorkspace(decodeURIComponent(sw[1]).slice(0, 40), decodeURIComponent(sw[2]).slice(0, 100), body.workspace === null ? null : String(body.workspace)); return send(res, 200, { ok: true }); }
        catch (e) { return send(res, 400, { ok: false, reason: (e as Error).message }); }
      }
      // Borradores: ideas anotadas sin arrancar la sesión.
      if (url.pathname === "/api/drafts") {
        try {
          const d = o.store.saveDraft({ id: typeof body.id === "string" ? body.id : undefined, title: body.title, prompt: body.prompt, machine: body.machine, cwd: body.cwd,
            workspace: typeof body.workspace === "string" ? body.workspace : undefined,
            model: MODELS.includes(String(body.model ?? "")) ? String(body.model ?? "") : "", permissionMode: PERMISSION_MODES.includes(String(body.permissionMode)) ? String(body.permissionMode) : "",
            parent: body.parent && typeof body.parent === "object" ? { machine: String(body.parent.machine), sessionId: String(body.parent.sessionId) } : undefined }, now());
          return send(res, 200, { ok: true, draft: d });
        } catch (e) { return send(res, 400, { ok: false, reason: (e as Error).message }); }
      }
      const dr = url.pathname.match(/^\/api\/drafts\/([A-Za-z0-9]{1,40})\/(send|delete)$/);
      if (dr) {
        const d = o.store.drafts().find((x) => x.id === dr[1]);
        if (!d) return send(res, 404, { ok: false, reason: "ese borrador no existe" });
        if (dr[2] === "delete") { o.store.deleteDraft(d.id); return send(res, 200, { ok: true }); }
        if (d.sentAt) return send(res, 409, { ok: false, reason: "ya se mandó" });
        if (body.via === "coordinator") {
          if (!d.parent) return send(res, 400, { ok: false, reason: "no tiene coordinadora" });
          const text = d.title ? `${d.title}\n\n${d.prompt}` : d.prompt;
          const r = await o.bus.send(d.parent.machine, { type: "message", sessionId: d.parent.sessionId, text }, 10_000);
          log(`borrador ${d.id} a la coordinadora ${d.parent.sessionId.slice(0, 8)}: ${r.ok ? "entregado" : (r as any).reason}`);
          if (r.ok) o.store.markDraftSent(d.id, { machine: d.parent.machine, sessionId: d.parent.sessionId, via: "coordinator" }, now());
          return send(res, 200, r);
        }
        if (body.via !== "new") return send(res, 400, { ok: false, reason: "falta cómo mandarlo" });
        if (!o.store.machine(d.machine)) return send(res, 404, { ok: false, reason: "máquina inexistente" });
        const sessionId = randomUUID();
        const r = await o.bus.send(d.machine, { type: "create-session", sessionId, cwd: d.cwd, prompt: d.prompt, permissionMode: d.permissionMode || "default", model: d.model, name: d.title }, 20_000);
        log(`borrador ${d.id} como sesión nueva en ${d.machine} (${sessionId.slice(0, 8)}): ${r.ok ? "ok" : (r as any).reason}`);
        if (r.ok) o.store.markDraftSent(d.id, { machine: d.machine, sessionId, via: "new" }, now());
        return send(res, 200, r.ok ? { ok: true, sessionId } : r);
      }
      const ns = url.pathname.match(/^\/api\/machines\/([^/]+)\/sessions$/);
      if (ns) {
        const name = decodeURIComponent(ns[1]);
        if (!o.store.machine(name)) return send(res, 404, { ok: false, reason: "máquina inexistente" });
        const req2 = {
          cwd: typeof body.cwd === "string" ? body.cwd.trim() : "", prompt: typeof body.prompt === "string" ? body.prompt.trim() : "",
          permissionMode: String(body.permissionMode ?? "default"), model: String(body.model ?? ""), name: typeof body.name === "string" ? body.name.trim().slice(0, 100) : "",
        };
        if (!req2.cwd.startsWith("/") || !req2.prompt || req2.prompt.length > PROMPT_MAX || !PERMISSION_MODES.includes(req2.permissionMode) || !MODELS.includes(req2.model)) return send(res, 400, { ok: false, reason: "datos inválidos" });
        const sessionId = randomUUID();
        const r = await o.bus.send(name, { type: "create-session", sessionId, ...req2 }, 20_000);
        log(`nueva sesión en ${name} (${sessionId.slice(0, 8)}): ${r.ok ? "ok" : (r as any).reason}`);
        return send(res, 200, r.ok ? { ok: true, sessionId } : r);
      }
      const mm = url.pathname.match(/^\/api\/machines\/([^/]+)\/mode$/);
      if (mm) {
        const name = decodeURIComponent(mm[1]);
        if (body.mode !== "present" && body.mode !== "away") return send(res, 400);
        if (!o.store.machine(name)) return send(res, 404, { ok: false, reason: "máquina inexistente" });
        const r = await o.bus.send(name, { type: "set-mode", mode: body.mode });
        if (r.ok) o.store.setMode(name, body.mode);
        return send(res, 200, r);
      }

      const sm = url.pathname.match(/^\/api\/sessions\/([^/]+)\/([^/]+)\/(message|archive|unarchive|decide|answer|files|meta|delete|fork|child|cancel-queued|message-socket|term-screen|term-input)$/);
      if (!sm) return send(res, 404);
      const [machine, sessionId, action] = [decodeURIComponent(sm[1]), decodeURIComponent(sm[2]), sm[3]];
      const s = o.store.get(machine, sessionId);
      if (!s) return send(res, 404, { ok: false, reason: "sesión inexistente" });

      if (action === "archive") { o.store.archive(machine, sessionId, now()); return send(res, 200, { ok: true }); }
      if (action === "meta") {
        const p: Record<string, unknown> = {};
        if (typeof body.pinned === "boolean") p.pinned = body.pinned;
        if (typeof body.unread === "boolean") p.unread = body.unread;
        if (typeof body.title === "string") p.title = body.title;
        if (typeof body.project === "string") p.project = body.project;
        if (typeof body.parent === "string" || body.parent === null) p.parent = body.parent;
        if (typeof body.folder === "string" || body.folder === null) p.folder = body.folder;
        try { o.store.setMeta(machine, sessionId, p); } catch (e) { return send(res, 400, { ok: false, reason: (e as Error).message }); }
        return send(res, 200, { ok: true });
      }
      if (action === "delete") {
        o.store.deleteSession(machine, sessionId, now());
        transcripts.remove(machine, sessionId);
        log(`sesión ${machine}/${sessionId.slice(0, 8)} eliminada desde el tablero`);
        return send(res, 200, { ok: true });
      }
      if (action === "child") {
        // Una sesión nueva en la misma carpeta de trabajo, que nace colgada de esta.
        const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
        const model = String(body.model ?? ""), permissionMode = String(body.permissionMode ?? "default");
        if (!prompt || prompt.length > PROMPT_MAX || !MODELS.includes(model) || !PERMISSION_MODES.includes(permissionMode)) return send(res, 400, { ok: false, reason: "datos inválidos" });
        const newId = randomUUID();
        const name = typeof body.name === "string" ? body.name.trim().slice(0, 100) : "";
        const r = await o.bus.send(machine, { type: "create-session", sessionId: newId, parent: sessionId, cwd: s.cwd, prompt, model, permissionMode, name }, 20_000);
        log(`sesión hija de ${machine}/${sessionId.slice(0, 8)}: ${r.ok ? newId.slice(0, 8) : (r as any).reason}`);
        return send(res, 200, r.ok ? { ok: true, sessionId: newId } : r);
      }
      if (action === "fork") {
        // Una copia de la conversación con otro id, en la misma carpeta (claude --resume … --fork-session).
        const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
        const model = String(body.model ?? ""), permissionMode = String(body.permissionMode ?? "default");
        if (!prompt || prompt.length > PROMPT_MAX || !MODELS.includes(model) || !PERMISSION_MODES.includes(permissionMode) || s.agent !== "claude") return send(res, 400, { ok: false, reason: "datos inválidos" });
        const newId = randomUUID();
        const name = `${s.appTitle ?? s.title} (copia)`.slice(0, 100);
        const r = await o.bus.send(machine, { type: "create-session", sessionId: newId, forkFrom: sessionId, cwd: s.cwd, prompt, model, permissionMode, name }, 20_000);
        log(`bifurcación de ${machine}/${sessionId.slice(0, 8)} como ${newId.slice(0, 8)}: ${r.ok ? "ok" : (r as any).reason}`);
        return send(res, 200, r.ok ? { ok: true, sessionId: newId } : r);
      }
      if (action === "term-screen") return send(res, 200, await o.bus.send(machine, { type: "term-screen", sessionId }, 5_000));
      if (action === "term-input") {
        // La terminal del tablero: una tecla de la lista o un texto; el agente valida los dos.
        const key = typeof body.key === "string" && body.key.length <= 20 ? body.key : undefined;
        const text = typeof body.text === "string" && body.text.length <= 2000 ? body.text : undefined;
        if (!key && !text) return send(res, 400, { ok: false, reason: "falta qué tipear" });
        return send(res, 200, await o.bus.send(machine, { type: "term-input", sessionId, ...(key ? { key } : { text }) }, 5_000));
      }
      if (action === "cancel-queued" || action === "message-socket") {
        // Un mensaje que espera en la cola del agente para pegarse por tmux: sacarlo, o mandarlo por el socket.
        const queuedId = typeof body.id === "string" && body.id.length <= 100 ? body.id : "";
        if (!queuedId) return send(res, 400, { ok: false, reason: "falta el mensaje" });
        const r = await o.bus.send(machine, { type: action, sessionId, queuedId }, 10_000);
        log(`${action} en ${machine}/${sessionId.slice(0, 8)}: ${r.ok ? "ok" : (r as any).reason}`);
        return send(res, 200, r);
      }
      if (action === "unarchive") { o.store.unarchive(machine, sessionId); return send(res, 200, { ok: true }); }
      if (action === "files") {
        if (typeof body.name !== "string" || typeof body.data !== "string") return send(res, 400);
        const data = Buffer.from(body.data, "base64");
        if (data.length > FILE_MAX) return send(res, 413, { ok: false, reason: "el archivo pasa de 10 MB" });
        sweep();
        const id = randomUUID();
        uploads.set(id, { machine, name: body.name.slice(0, 200), data, expires: Date.now() + FILE_TTL_MS });
        return send(res, 200, { ok: true, id });
      }
      if (action === "message") {
        const text = typeof body.text === "string" ? body.text.trim() : "";
        const ids: unknown[] = Array.isArray(body.attachments) ? body.attachments.slice(0, 5) : [];
        if ((!text && !ids.length) || text.length > MAX_TEXT) return send(res, 400, { ok: false, reason: "mensaje vacío o demasiado largo" });
        sweep();
        const attachments: { id: string; name: string }[] = [];
        for (const id of ids) {
          const u = typeof id === "string" ? uploads.get(id) : undefined;
          if (!u || u.machine !== machine) return send(res, 200, { ok: false, reason: "adjunto vencido o inexistente" });
          attachments.push({ id: id as string, name: u.name });
        }
        const r = await o.bus.send(machine, { type: "message", sessionId, text, ...(attachments.length ? { attachments } : {}) }, attachments.length ? 60_000 : 10_000);
        log(`mensaje a ${machine}/${sessionId.slice(0, 8)}: ${r.ok ? "entregado" : (r as any).reason}`);
        return send(res, 200, r);
      }
      // decide / answer: solo sobre el pedido abierto de ahora; el segundo intento llega tarde.
      const p = s.pending;
      if (!p || !p.actionable || p.requestId !== body.requestId) return send(res, 409, { ok: false, reason: "ya respondido" });
      let r: CommandResult;
      if (action === "decide") {
        if (p.kind !== "permission" || (body.behavior !== "allow" && body.behavior !== "deny")) return send(res, 400);
        o.store.clearPending(machine, sessionId);
        r = await o.bus.send(machine, { type: "decision", sessionId, requestId: p.requestId,
          decision: body.behavior === "deny" ? { kind: "permission", behavior: "deny", message: "Rechazado desde el tablero" } : { kind: "permission", behavior: "allow" } });
      } else {
        if (p.kind !== "question" || !body.chosen || typeof body.chosen !== "object") return send(res, 400);
        if (!Object.values(body.chosen).every((v) => Array.isArray(v) && v.every((x) => typeof x === "string"))) return send(res, 400);
        const answers = answersFor(p.questions ?? [], body.chosen);
        if (!Object.keys(answers).length) return send(res, 400, { ok: false, reason: "sin respuestas" });
        o.store.clearPending(machine, sessionId);
        r = await o.bus.send(machine, { type: "decision", sessionId, requestId: p.requestId, decision: { kind: "question", answers } });
      }
      // Si no llegó, el pedido vuelve al tablero para poder contestarlo de nuevo.
      if (!r.ok && !o.store.get(machine, sessionId)?.pending) o.store.setPending(machine, sessionId, p);
      log(`${action} en ${machine}/${sessionId.slice(0, 8)}: ${r.ok ? "ok" : (r as any).reason}`);
      return send(res, 200, r);
    } catch (err) {
      log(`error: ${(err as Error).message}`);
      return send(res, 500);
    }
  });

  await new Promise<void>((ok) => srv.listen(port, "127.0.0.1", ok));
  const address = srv.address() as { address: string; port: number };
  port = address.port;
  return { address, close: () => new Promise<void>((ok) => { o.bus.close(); srv.close(() => ok()); srv.closeAllConnections(); }) };
}

/** Defensa: aunque un agente mande socket o token, el centro no los guarda. */
function clean(s: any): PublicSession {
  const { socket: _s, token: _t, archived: _a, machine: _m, transcriptPath: _p, ...rest } = s ?? {};
  return { ...rest, canMessage: !!rest.canMessage };
}

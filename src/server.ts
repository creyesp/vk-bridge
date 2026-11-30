import http from "node:http";
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { State } from "./state.ts";
import { handleEvent, type HandlerDeps } from "./handler.ts";
import { resolveProjectName, realGit } from "./project.ts";
import { deliverMessage, type DeliverFn } from "./deliver.ts";
import { boardView, canMessage } from "./board-view.ts";
import type { HookEvent } from "./types.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const MAX_TEXT = 20_000;

export type ServerOpts = {
  port?: number; host?: string; dir: string; state: State; deps: HandlerDeps; deliver: DeliverFn;
  now?: () => Date; log?: (msg: string) => void;
};

function readBody(req: http.IncomingMessage, limit = 1_000_000): Promise<string | null> {
  return new Promise((ok) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (c: Buffer) => { size += c.length; if (size > limit) { ok(null); req.destroy(); } else chunks.push(c); });
    req.on("end", () => ok(Buffer.concat(chunks).toString("utf8")));
    req.on("error", () => ok(null));
  });
}

/** Tablero, API y receptor de eventos de hooks. Solo 127.0.0.1. */
export async function startServer(o: ServerOpts) {
  const log = o.log ?? (() => {});
  const now = o.now ?? (() => new Date());
  let port = o.port ?? 13302;
  const send = (res: http.ServerResponse, code: number, body?: unknown, type = "application/json") => {
    res.writeHead(code, { "content-type": type, "cache-control": "no-store" });
    res.end(body === undefined ? undefined : type === "application/json" ? JSON.stringify(body) : (body as string));
  };

  const srv = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const okHosts = [`127.0.0.1:${port}`, `localhost:${port}`];
    if (!okHosts.includes(String(req.headers.host))) return send(res, 403, { error: "host" });
    const origin = req.headers.origin;

    if (req.method === "GET" && url.pathname === "/health") return send(res, 200, { ok: true });
    if (req.method === "GET" && url.pathname === "/") {
      return send(res, 200, readFileSync(join(HERE, "board.html"), "utf8"), "text/html; charset=utf-8");
    }
    if (req.method === "GET" && url.pathname === "/api/board") {
      return send(res, 200, boardView(o.state.all(), now(), {
        project: url.searchParams.get("project") || undefined, agent: url.searchParams.get("agent") || undefined,
      }));
    }

    if (req.method !== "POST") return send(res, 404);
    if (!String(req.headers["content-type"] ?? "").startsWith("application/json")) return send(res, 415);

    if (url.pathname === "/events") {
      // Solo los hooks locales: un navegador siempre manda Origin.
      if (origin) return send(res, 403);
      const raw = await readBody(req);
      let ev: HookEvent;
      try { ev = JSON.parse(raw ?? ""); } catch { return send(res, 400); }
      if (!ev || typeof ev.session_id !== "string" || typeof ev.hook_event_name !== "string" || typeof ev.cwd !== "string") return send(res, 400);
      ev.env ??= {};
      send(res, 202);
      try { handleEvent(ev, o.deps); log(`${ev.agent} ${ev.hook_event_name} ${ev.session_id.slice(0, 8)}`); }
      catch (err) { log(`evento con error (${ev.hook_event_name}): ${(err as Error).message}`); }
      return;
    }

    if (origin && !okHosts.map((h) => `http://${h}`).includes(origin)) return send(res, 403);
    const m = url.pathname.match(/^\/api\/sessions\/([^/]+)\/(message|archive)$/);
    if (!m) return send(res, 404);
    const rec = o.state.get(decodeURIComponent(m[1]));
    if (!rec) return send(res, 404, { ok: false, reason: "sesión inexistente" });

    if (m[2] === "archive") {
      rec.archived = true;
      o.state.save();
      return send(res, 200, { ok: true });
    }
    let body: { text?: unknown };
    try { body = JSON.parse((await readBody(req, 100_000)) ?? ""); } catch { return send(res, 400); }
    const text = typeof body.text === "string" ? body.text.trim() : "";
    if (!text || text.length > MAX_TEXT) return send(res, 400, { ok: false, reason: "mensaje vacío o demasiado largo" });
    if (!canMessage(rec)) return send(res, 409, { ok: false, reason: "la sesión no acepta mensajes" });
    const r = await o.deliver(rec.socket!, rec.token ?? "", text);
    // El socket ya no existe: la sesión murió sin SessionEnd.
    if (!r.ok && r.reason === "sesión cerrada") { rec.ended = true; rec.endedAt = now().toISOString(); }
    rec.messages = [...rec.messages, { at: now().toISOString(), text, ok: r.ok, reason: r.ok ? undefined : r.reason }].slice(-5);
    o.state.save();
    log(`mensaje a ${rec.sessionId.slice(0, 8)}: ${r.ok ? "entregado" : r.reason}`);
    return send(res, 200, r);
  });

  await new Promise<void>((ok) => srv.listen(o.port ?? 13302, o.host ?? "127.0.0.1", ok));
  const address = srv.address() as { address: string; port: number };
  port = address.port;
  return { address, close: () => new Promise<void>((ok) => { srv.close(() => ok()); srv.closeAllConnections(); }) };
}

/** Arranque real: node src/server.ts */
async function main() {
  const dir = join(HERE, "..");
  mkdirSync(join(dir, "logs"), { recursive: true });
  const log = (m: string) => appendFileSync(join(dir, "logs", "bridge.log"), `${new Date().toISOString()} ${m}\n`);
  const state = State.load(join(dir, "state.json"), { resolveProjectName: (cwd) => resolveProjectName(cwd) });
  const deps: HandlerDeps = {
    state, resolveProjectName: (cwd) => resolveProjectName(cwd),
    branchOf: (cwd) => realGit(["rev-parse", "--abbrev-ref", "HEAD"], cwd) ?? undefined,
  };
  const s = await startServer({ dir, state, deps, deliver: deliverMessage, log });
  log(`vk-bridge escuchando en http://${s.address.address}:${s.address.port}`);
  const stop = async () => { await s.close(); process.exit(0); };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) void main();

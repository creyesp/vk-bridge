import { appendFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { State } from "../state.ts";
import { resolveProjectName, realGit } from "../project.ts";
import { deliverMessage } from "../deliver.ts";
import { publicOf } from "../public-session.ts";
import type { HandlerDeps } from "../handler.ts";
import { PendingRegistry } from "./pending.ts";
import { startAgentServer, deliverToSession } from "./server.ts";
import { VerifiedMessages, ttlFromEnv } from "./verified.ts";
import { HubLink, type HubCommand, type CommandResult } from "./link.ts";
import { TranscriptFeed } from "./transcript-feed.ts";
import { UsageFeed } from "./usage-feed.ts";
import { readLocalSchedules } from "./schedules.ts";
import { saveAttachment, withAttachments } from "./attachments.ts";
import { launchArgs, findBin, cleanEnv } from "./launch.ts";
import { MessageQueue, queueCommand } from "./queue.ts";
import { realRun, tmuxAlive } from "./tmux.ts";
import { termCommand } from "./terminal.ts";
import { resumeSession } from "./resume.ts";
import { listDirs } from "./dirs.ts";
import { detectSessions } from "./detect.ts";
import { importPast, markScheduled, fixProjects } from "./import-past.ts";
import { LoopTracker } from "./loops.ts";
const loops = new LoopTracker();
import { execFile } from "node:child_process";
import { handleEvent, socketOwnedByMe } from "../handler.ts";
import { loadAgentConfig, saveAgentConfig, readAgentToken, agentPort } from "./config.ts";

/** Arranque del agente de esta máquina: node src/agent/main.ts */
const dir = process.env.VK_BRIDGE_AGENT_DIR ?? join(dirname(fileURLToPath(import.meta.url)), "../..");
mkdirSync(join(dir, "logs"), { recursive: true });
const log = (m: string) => appendFileSync(join(dir, "logs", "agent.log"), `${new Date().toISOString()} ${m}\n`);
let config = loadAgentConfig(dir);
const state = State.load(join(dir, "state.json"), { resolveProjectName: (cwd) => resolveProjectName(cwd) });
const deps: HandlerDeps = {
  state, resolveProjectName: (cwd) => resolveProjectName(cwd),
  branchOf: (cwd) => realGit(["rev-parse", "--abbrev-ref", "HEAD"], cwd) ?? undefined,
  socketOk: socketOwnedByMe,
};
const pending = new PendingRegistry();
// Mensajes a sesiones lanzadas por vk: se pegan en su tmux cuando la sesión está libre (spec 2026-12-07).
const tmuxBin = findBin(["/opt/homebrew/bin/tmux", "/usr/local/bin/tmux", "/usr/bin/tmux"]);
const queue = new MessageQueue({
  state, pending, run: realRun, now: () => new Date(), tmuxBin,
  onChange: (sid) => { const r = state.get(sid); if (r) link?.push(publicOf({ ...r, pending: pending.current(sid), pendingCount: pending.count(sid) }, existsSync)); },
});
const verified = VerifiedMessages.load(join(dir, "verified-messages.json"), ttlFromEnv(process.env));
const sessionsNow = () => state.all().map((r) => publicOf({ ...r, pending: pending.current(r.sessionId), pendingCount: pending.count(r.sessionId) }, existsSync));

const inbox = process.env.VK_BRIDGE_INBOX ?? join(homedir(), ".vk-bridge", "inbox");
const FILE_MAX = 10 * 1024 * 1024;

/** Con qué se lanzan las sesiones en tmux: los binarios, el agente para los hooks y, bajo systemd, un scope propio. */
const launchBins = () => {
  const port = agentPort(dir, process.env);
  return {
    tmux: findBin(["/opt/homebrew/bin/tmux", "/usr/local/bin/tmux", "/usr/bin/tmux"]),
    claude: findBin([join(homedir(), ".local", "bin", "claude"), "/opt/homebrew/bin/claude", "/usr/local/bin/claude", "/usr/bin/claude"]),
    agentUrl: `http://127.0.0.1:${port}`,
    // Solo bajo systemd (INVOCATION_ID lo pone systemd): fuera de un servicio no hace falta.
    scope: process.platform === "linux" && process.env.INVOCATION_ID ? findBin(["/usr/bin/systemd-run", "/bin/systemd-run"]) : undefined,
  };
};
const launchTmux = (bins: { claude?: string }, file: string, args: string[]) => {
  const env = cleanEnv(process.env, [dirname(bins.claude!), "/opt/homebrew/bin", "/usr/local/bin"]);
  return new Promise<string | null>((ok) => execFile(file, args, { env, timeout: 10_000 }, (e, _o, se) => ok(e ? (String(se).trim() || e.message).slice(0, 300) : null)));
};
const resume = (sessionId: string, text: string) => {
  const bins = launchBins();
  return resumeSession(state, sessionId, text, {
    home: homedir(), now: () => new Date(), bins,
    ps: () => new Promise((ok, fail) => execFile("ps", ["-A", "-ww", "-o", "pid=", "-o", "args="], { maxBuffer: 16 * 1024 * 1024 }, (e, out) => e ? fail(e) : ok(String(out ?? "")))),
    launch: (file, args) => launchTmux(bins, file, args),
    alive: (t) => bins.tmux ? tmuxAlive(realRun, bins.tmux, t) : Promise.resolve(false),
  }).then((r) => { const rec = state.get(sessionId); if (rec) link?.push(publicOf({ ...rec, pending: pending.current(sessionId), pendingCount: pending.count(sessionId) }, existsSync)); return r; });
};

const handle = async (c: HubCommand): Promise<CommandResult> => {
  if (c.type === "message") {
    const paths: string[] = [];
    for (const a of c.attachments ?? []) {
      const r = await link!.request("GET", `/agent/files/${encodeURIComponent(a.id)}`);
      if (!r.ok) return { ok: false, reason: "no se pudo bajar el adjunto" };
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length > FILE_MAX) return { ok: false, reason: "el archivo pasa de 10 MB" };
      paths.push(saveAttachment(inbox, c.sessionId, a.name, buf));
    }
    if (paths.length) log(`${paths.length} adjunto(s) para ${c.sessionId.slice(0, 8)}`);
    const r = await deliverToSession(state, c.sessionId, withAttachments(c.text, paths), deliverMessage, () => new Date(), verified, queue, resume);
    // En cola cuenta como entregado; el centro lo ve como data, para no tocar el tipo de resultado del bus.
    return r.ok && r.queued ? { ok: true, data: { queued: true } } : r.ok ? { ok: true } : r;
  }
  if (c.type === "list-dirs") {
    const r = listDirs(String(c.path ?? ""), homedir());
    return r.ok ? { ok: true, data: r } : r;
  }
  if (c.type === "create-session") {
    const bins = launchBins();
    const a = launchArgs(c, homedir(), bins);
    if (!a.ok) return a;
    const err = await launchTmux(bins, a.file, a.args);
    if (err) { log(`no se pudo crear la sesión: ${err}`); return { ok: false, reason: `tmux: ${err}` }; }
    // Registro previo: queda oculto hasta el primer prompt y ya sabe cómo retomarse.
    handleEvent({ agent: "claude", hook_event_name: "SessionStart", session_id: c.sessionId, cwd: c.cwd, env: { entrypoint: "cli" } }, deps);
    const rec = state.get(c.sessionId);
    // Una hija creada desde el tablero nace con su madre (no hay «derived-from» en su conversación).
    if (rec) { rec.tmux = a.tmux; if (c.parent && /^[A-Za-z0-9_-]{1,100}$/.test(c.parent)) rec.parentSessionId = c.parent; state.save(); }
    log(`sesión nueva ${c.sessionId.slice(0, 8)} en tmux ${a.tmux}`);
    return { ok: true };
  }
  if (c.type === "term-screen" || c.type === "term-input") return termCommand(c, { state, run: realRun, tmuxBin: tmuxBin ?? "tmux" });
  if (c.type === "cancel-queued" || c.type === "message-socket")
    return queueCommand({ type: c.type, sessionId: c.sessionId, id: c.queuedId }, queue,
      (sid, text) => deliverToSession(state, sid, text, deliverMessage, () => new Date(), verified));
  if (c.type === "decision") return pending.resolve(c.requestId, c.decision) === "ok" ? { ok: true } : { ok: false, reason: "el pedido ya no está" };
  if (c.type === "set-mode") { config = { ...config, mode: c.mode }; saveAgentConfig(dir, config); log(`modo: ${c.mode}`); return { ok: true }; }
  return { ok: false, reason: "pedido desconocido" };
};

// Raíces de configuración de Claude Code de esta persona (~/.claude, ~/.claude-personal, CLAUDE_CONFIG_DIR).
const roots = [...new Set([
  ...(process.env.CLAUDE_CONFIG_DIR ? [process.env.CLAUDE_CONFIG_DIR] : []),
  ...readdirSync(homedir()).filter((d) => /^\.claude[\w-]*$/.test(d)).map((d) => join(homedir(), d)),
])];

const token = readAgentToken(dir);
let feed: TranscriptFeed | undefined;
let usage: UsageFeed | undefined;
const link = config.hubUrl && token
  ? new HubLink({ hubUrl: config.hubUrl, token, machine: config.machine, snapshot: () => ({ mode: config.mode, sessions: sessionsNow() }), handle, log,
      onConnect: async () => { await feed?.connected(); usage?.resend(); sendSchedules(true); void feed?.sync(); },
      onDisconnect: () => feed?.disconnected() })
  : undefined;
if (link) {
  feed = new TranscriptFeed({
    state, roots, log, secrets: () => (token ? [token] : []),
    onMeta: (sid) => { const r = state.get(sid); if (r) link.push(publicOf({ ...r, pending: pending.current(sid), pendingCount: pending.count(sid) }, existsSync)); },
    cursors: async () => { const r = await link.request("GET", "/agent/transcript-cursors"); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); },
    post: async (b) => {
      const r = await link.request("POST", "/agent/transcript", b);
      const j: any = await r.json().catch(() => ({}));
      return { status: r.status, bytes: Number(j.bytes) || 0 };
    },
  });
  usage = new UsageFeed({ state, log, post: async (b) => (await link.request("POST", "/agent/usage", b)).status });
  setInterval(() => {
    // Si al conectar no se pudieron pedir los cursores, se reintenta acá.
    if (link.isConnected() && !feed!.ready()) void feed!.connected().catch((e) => log(`conversación: ${(e as Error).message}`));
    void feed!.sync().then(() => { if (link.isConnected()) return usage!.sync(); });
  }, 3000).unref();
}
let soon: NodeJS.Timeout | undefined;
const syncSoon = () => { if (soon) clearTimeout(soon); soon = setTimeout(() => void feed?.sync(), 400); };

const s = await startAgentServer({
  port: agentPort(dir, process.env), state, deps, pending, verified, queue,
  getMode: () => config.mode, waitAwayMs: Number(process.env.VK_BRIDGE_WAIT_AWAY ?? 540) * 1000,
  onChange: (x) => { link?.push(x); syncSoon(); }, hubConnected: () => !!link?.isConnected(), log,
});
log(`agente «${config.machine}» escuchando en http://${s.address.address}:${s.address.port}${link ? ` · centro ${config.hubUrl}` : " · sin centro (falta agent join)"}`);
link?.start();
setInterval(() => void queue.drainAll(), 30_000).unref();
// Sesiones de Claude que corren sin hooks (arrancaron antes de que se instalara el plugin): se ven igual en el tablero.
const scan = () => {
  execFile("ps", ["-A", "-ww", "-o", "pid=", "-o", "args="], { maxBuffer: 16 * 1024 * 1024 }, (err, out) => {
    if (err) return;
    try {
      const changed = detectSessions({ state, roots, ps: () => out, now: () => new Date(), resolveProjectName: deps.resolveProjectName, branchOf: deps.branchOf });
      // Loop o cron prendido: solo en las sesiones abiertas.
      for (const r of state.all()) {
        if (r.agent !== "claude" || !r.transcriptPath) continue;
        const loop = !r.ended && loops.update(r.sessionId, r.transcriptPath);
        if (!!r.loop !== loop) { if (loop) r.loop = true; else delete r.loop; changed.push(r.sessionId); }
      }
      if (!changed.length) return;
      state.save();
      for (const sid of changed) { const r = state.get(sid); if (r) link?.push(publicOf({ ...r, pending: pending.current(sid), pendingCount: pending.count(sid) }, existsSync)); }
      syncSoon();
    } catch (e) { log(`detección: ${(e as Error).message}`); }
  });
};
scan();
setInterval(scan, 15_000).unref();
// Las sesiones que ya estaban en la máquina (antes de vk-bridge, o cerradas sin avisar): al arrancar y cada 10 minutos.
const importOld = () => {
  try {
    const added = [...importPast({ state, roots, resolveProjectName: deps.resolveProjectName }), ...markScheduled(state), ...fixProjects(state, deps.resolveProjectName)];
    if (!added.length) return;
    state.save();
    log(`sesiones previas o programadas puestas al día: ${added.length}`);
    void link?.resnapshot().then(() => syncSoon());
  } catch (e) { log(`sesiones previas: ${(e as Error).message}`); }
};
setTimeout(importOld, 5_000).unref();
setInterval(importOld, 10 * 60_000).unref();
// Las tareas programadas locales de la app (sin prompt ni carpetas): al conectar y cada minuto si cambiaron.
let sentSchedules = "";
function sendSchedules(force = false): void {
  if (!link?.isConnected()) return;
  let tasks;
  try { tasks = readLocalSchedules(homedir()); } catch (e) { return log(`tareas programadas: ${(e as Error).message}`); }
  const j = JSON.stringify(tasks);
  if (!force && j === sentSchedules) return;
  void link.request("POST", "/agent/schedules", { tasks }).then((r) => { if (r.ok) sentSchedules = j; }).catch(() => {});
}
setInterval(() => sendSchedules(), 60_000).unref();
const stop = async () => { link?.stop(); await s.close(); process.exit(0); };
process.on("SIGTERM", stop);
process.on("SIGINT", stop);

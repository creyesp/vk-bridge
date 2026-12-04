import { appendFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { HubStore } from "./store.ts";
import { TranscriptStore } from "./transcripts.ts";
import { CommandBus } from "./commands.ts";
import { startHubServer } from "./server.ts";
import { RoadmapStore } from "./roadmap-store.ts";

/** Arranque del centro: node src/hub/main.ts (detrás de «tailscale serve»). */
const dir = process.env.VK_BRIDGE_HUB_DIR ?? join(dirname(fileURLToPath(import.meta.url)), "../..");
mkdirSync(join(dir, "logs"), { recursive: true });
const log = (m: string) => appendFileSync(join(dir, "logs", "hub.log"), `${new Date().toISOString()} ${m}\n`);
const allowedUsers = (process.env.VK_BRIDGE_ALLOWED_USERS ?? "").split(",").map((u) => u.trim()).filter(Boolean);
const store = HubStore.load(join(dir, "hub-state.json"));
const roadmap = RoadmapStore.load(join(dir, "hub-roadmap.json"), log);
const bus = new CommandBus();
const allowedHosts = (process.env.VK_BRIDGE_HUB_HOSTS ?? "").split(",").map((h) => h.trim()).filter(Boolean);
const s = await startHubServer({ port: Number(process.env.VK_BRIDGE_HUB_PORT ?? 13303), store, bus, allowedUsers, allowedHosts, log, roadmap, transcripts: new TranscriptStore(dir) });
log(`centro escuchando en http://${s.address.address}:${s.address.port} · usuarios permitidos: ${allowedUsers.length || "ninguno (nadie ve el tablero)"}`);
const stop = async () => { await s.close(); process.exit(0); };
process.on("SIGTERM", stop);
process.on("SIGINT", stop);

import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { HubStore } from "./store.ts";

/** Gestión de máquinas del centro: node src/hub/cli.ts add-machine|revoke-machine <nombre> | list */
const dir = process.env.VK_BRIDGE_HUB_DIR ?? join(dirname(fileURLToPath(import.meta.url)), "../..");
const store = HubStore.load(join(dir, "hub-state.json"));
const [cmd, name] = process.argv.slice(2);

try {
  if (cmd === "add-machine" && name) {
    const token = store.addMachine(name);
    const url = process.env.VK_BRIDGE_HUB_URL || "<url-del-centro>";
    console.log([
      `Máquina «${name}» agregada. Su token:`, "", `  ${token}`, "",
      "Guardalo ahora: no se vuelve a mostrar. En la máquina nueva (con Tailscale, Node 24, jq y curl):", "",
      "  git clone https://github.com/creyesp/vk-bridge.git ~/Tools/vk-bridge",
      `  ~/Tools/vk-bridge/bin/vk-bridge setup ${url} ${name}`, "",
      "«setup» pide este token sin mostrarlo, deja el agente como servicio e instala los hooks. Al final, «vk-bridge doctor» revisa que todo esté bien.",
    ].join("\n"));
  } else if (cmd === "revoke-machine" && name) {
    if (!store.revokeMachine(name)) { console.error(`No hay una máquina activa llamada «${name}».`); process.exit(1); }
    console.log(`Máquina «${name}» revocada. Su token ya no sirve.`);
  } else if (cmd === "list") {
    for (const m of store.machines()) console.log(`${m.name}\t${m.revoked ? "revocada" : "activa"}\t${m.mode === "away" ? "Fuera" : "Presente"}\t${m.lastSeen ?? "-"}`);
  } else {
    console.log("uso: vk-bridge hub add-machine <nombre> | revoke-machine <nombre> | list");
    process.exit(2);
  }
} catch (err) {
  console.error((err as Error).message);
  process.exit(1);
}

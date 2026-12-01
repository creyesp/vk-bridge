// Ayudas puras para dibujar la conversación de una sesión (las testea node --test).

const LABELS = {
  Bash: "Ejecutó", Read: "Leyó", Edit: "Editó", MultiEdit: "Editó", Write: "Escribió", NotebookEdit: "Editó",
  Grep: "Buscó", Glob: "Buscó", WebFetch: "Leyó la web", WebSearch: "Buscó en la web", Agent: "Subagente", Task: "Subagente",
  TodoWrite: "Plan", Skill: "Skill", AskUserQuestion: "Preguntó", ToolSearch: "Cargó herramientas",
};

export function toolLabel(name) {
  if (LABELS[name]) return LABELS[name];
  const m = /^mcp__.+?__(.+)$/.exec(name);
  return m ? m[1] : name;
}

export function duration(ms) {
  const s = Math.max(1, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ${s % 60} s`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

/** El resumen de un bloque de pasos plegado: «3 acciones · Ejecutó, Leyó». */
export function stepsSummary(items) {
  const tools = items.filter((x) => x.kind === "tool");
  if (!tools.length) return items.length ? "Pensó" : "Pensando";
  const names = [];
  for (const t of tools) { const l = toolLabel(t.name); if (!names.includes(l)) names.push(l); }
  return `${tools.length} ${tools.length === 1 ? "acción" : "acciones"} · ${names.slice(0, 4).join(", ")}`;
}

/** Las líneas «Adjunto: <ruta>» que agrega el agente se muestran como archivos, con el nombre sin la fecha. */
export function splitAttachments(text) {
  const files = [];
  const rest = String(text ?? "").split("\n").filter((l) => {
    const m = /^Adjunto: (.+)$/.exec(l);
    if (!m) return true;
    const base = m[1].split("/").pop() ?? m[1];
    files.push({ path: m[1], name: base.replace(/^\d{8}T\d{6}(-\d+)?-/, "") });
    return false;
  });
  return { text: rest.join("\n").trim(), files };
}

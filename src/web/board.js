// Decisiones del tablero que no dependen del DOM (las testea node --test).

/** Qué estado manual pone soltar una tarjeta en una columna; null si no cambia nada. «Trabajando» lo decide la sesión. */
export function dropAction(card, to) {
  if (to === card.col || to === "working") return null;
  if (to === "waiting" || to === "done") return card.manual?.state === to ? null : { state: to };
  if (to === "yours") return card.manual ? { state: null } : null;
  return null;
}

/** En «Te toca»: si espera una acción tuya (un permiso o una pregunta) o si terminó de responder. */
export function yoursKind(card) {
  return card.pending ? "action" : "replied";
}

/** Prioridades en orden, con su texto. Sin prioridad va al final. */
export const PRIORITY_LABELS = { high: "Alta", medium: "Media", low: "Baja" };
const RANK = { high: 0, medium: 1, low: 2 };
const rank = (c) => RANK[c.priority] ?? 3;
const recent = (a, b) => String(b.updatedAt ?? "").localeCompare(String(a.updatedAt ?? ""));

/** Los órdenes que ofrece el tablero dentro de cada columna. */
export const SORTS = { priority: "Prioridad", recent: "Más reciente", oldest: "Más vieja", project: "Proyecto" };

/** Una copia ordenada: por prioridad, por fecha o por proyecto; el desempate es siempre lo más reciente arriba. */
export function sortCards(cards, by) {
  const cmp = {
    priority: (a, b) => rank(a) - rank(b) || recent(a, b),
    recent,
    oldest: (a, b) => -recent(a, b),
    project: (a, b) => String(a.project).localeCompare(String(b.project)) || rank(a) - rank(b) || recent(a, b),
  }[by] ?? recent;
  return [...cards].sort(cmp);
}

/**
 * La vista «Coordinadoras»: cada sesión marcada como coordinadora con todas sus descendientes
 * (hijas, nietas…) de la misma máquina, repartidas por columna y en el orden elegido.
 */
export function coordinatorGroups(all, by) {
  const kidsOf = (p) => all.filter((x) => x.machine === p.machine && x.parentSessionId === p.sessionId);
  return sortCards(all.filter((c) => c.coordinator), by).map((coord) => {
    const seen = new Set([coord.sessionId]), out = [];
    const walk = (p) => { for (const k of kidsOf(p)) if (!seen.has(k.sessionId)) { seen.add(k.sessionId); out.push(k); walk(k); } };
    walk(coord);
    const byCol = { working: [], yours: [], waiting: [], done: [] };
    for (const k of sortCards(out, by)) (byCol[k.col] ?? byCol.working).push(k);
    return { coord, total: out.length, byCol };
  });
}

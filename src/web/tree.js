// Arma la barra lateral: proyectos con sus sesiones, y cada sesión hija debajo de la que la lanzó.
// Una hija va en el proyecto de su madre (como en la app). Si la madre no está en el tablero, va suelta.

const key = (machine, id) => `${machine}/${id}`;

/** @returns {Array<{project: string, items: Array<{card: object, depth: number}>}>} */
export function sessionTree(cards, compare) {
  const byKey = new Map(cards.map((c) => [key(c.machine, c.sessionId), c]));
  const parentOf = (c) => (c.parentSessionId ? byKey.get(key(c.machine, c.parentSessionId)) : undefined);
  // La raíz de una cadena de madres. Si la cadena es un ciclo, la raíz es la de menor clave del ciclo.
  const rootOf = (c) => {
    const seen = [c];
    for (let p = parentOf(c); p; p = parentOf(p)) {
      if (seen.includes(p)) return seen.slice(seen.indexOf(p)).sort((a, b) => key(a.machine, a.sessionId).localeCompare(key(b.machine, b.sessionId)))[0];
      seen.push(p);
    }
    return seen[seen.length - 1];
  };
  const children = new Map();
  const roots = [];
  for (const c of cards) {
    const p = parentOf(c);
    // En un ciclo, la que es su propia raíz queda arriba.
    if (p && rootOf(c) !== c) { const k = key(p.machine, p.sessionId); if (!children.has(k)) children.set(k, []); children.get(k).push(c); }
    else roots.push(c);
  }
  const groups = new Map();
  for (const r of roots.sort(compare)) {
    if (!groups.has(r.project)) groups.set(r.project, []);
    const items = groups.get(r.project);
    const walk = (c, depth, seen) => {
      items.push({ card: c, depth });
      for (const h of (children.get(key(c.machine, c.sessionId)) ?? []).sort(compare)) if (!seen.has(h)) { seen.add(h); walk(h, depth + 1, seen); }
    };
    walk(r, 0, new Set([r]));
  }
  return [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([project, items]) => ({ project, items }));
}

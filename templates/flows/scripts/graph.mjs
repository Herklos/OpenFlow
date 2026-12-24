/** Orders `nodes` so that each comes after what it depends on. Throws on an unknown name or a cycle. */
export function order(nodes, idOf, depsOf) {
  const byId = new Map()
  for (const node of nodes) {
    if (byId.has(idOf(node))) throw new Error(`"${idOf(node)}" appears twice`)
    byId.set(idOf(node), node)
  }
  const done = new Set()
  const open = new Set()
  const out = []
  const visit = (id, from) => {
    if (done.has(id)) return
    const node = byId.get(id)
    if (!node) throw new Error(`"${from}" depends on "${id}", which does not exist`)
    if (open.has(id)) throw new Error(`dependency cycle through "${id}"`)
    open.add(id)
    for (const dep of depsOf(node)) visit(dep, id)
    open.delete(id)
    done.add(id)
    out.push(node)
  }
  for (const id of byId.keys()) visit(id, id)
  return out
}

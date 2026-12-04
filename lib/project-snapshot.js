// Snapshots share unchanged branches and keep embedded media as string values.
function snapshot(value, previous) {
  if (value === previous || value === null || typeof value !== 'object') return value
  const array = Array.isArray(value)
  const prior = previous && typeof previous === 'object' && Array.isArray(previous) === array
    ? previous
    : null
  const entries = Object.entries(value)
  let unchanged = prior !== null && Object.keys(prior).length === entries.length
  for (const entry of entries) {
    const [key, child] = entry
    entry[1] = snapshot(child, prior && Object.hasOwn(prior, key) ? prior[key] : undefined)
    if (unchanged && (!Object.hasOwn(prior, key) || entry[1] !== prior[key])) unchanged = false
  }
  if (unchanged) return prior
  return array ? entries.map(([, child]) => child) : Object.fromEntries(entries)
}

export function projectSnapshot(spec, previous) {
  const { layers, canvas, ...canonical } = spec
  return snapshot(canonical, previous)
}

export function restoreProjectSnapshot(state, metadata) {
  const restored = snapshot(state)
  const { canvas, layers } = restored.pages[0]
  return { ...restored, canvas, layers, metadata }
}

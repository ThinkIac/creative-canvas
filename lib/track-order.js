export function reorderTracks(layers, visibleIds, id, targetId) {
  if (id === targetId) return layers
  const visible = new Set(visibleIds)
  const ordered = layers.filter(layer => visible.has(layer.id))
  const from = ordered.findIndex(layer => layer.id === id)
  const to = ordered.findIndex(layer => layer.id === targetId)
  if (from < 0 || to < 0) return layers
  const [layer] = ordered.splice(from, 1)
  ordered.splice(to, 0, layer)
  let index = 0
  return layers.map(item => visible.has(item.id) ? ordered[index++] : item)
}

// Opaque, JSON-only per-layer extension data. The Canvas never executes it.
// Size limits bound imported documents and keep normal project operations cheap.
export function normalizeLayerExtensions(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const entries = []
  for (const [key, data] of Object.entries(value).slice(0, 16)) {
    if (!/^[a-z0-9][a-z0-9._-]{0,79}$/i.test(key)) continue
    try {
      const json = JSON.stringify(data)
      if (!json || json.length > 100000) continue
      const clean = JSON.parse(json)
      if (!clean || typeof clean !== 'object' || Array.isArray(clean)) continue
      entries.push([key, clean])
    } catch { /* Ignore invalid extension data. */ }
  }
  return entries.length ? Object.fromEntries(entries) : undefined
}

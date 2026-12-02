import { readdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const CREATIVE_CANVAS_SOURCE_PROTOCOL = 'thinkiac.creative-canvas.sources/v1'
const PACKAGES = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const text = (value, max = 180) => String(value || '').replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, max)
const id = value => text(value, 80).replace(/[^a-z0-9._-]/gi, '')
const endpoint = value => {
  const path = String(value || '').trim()
  return /^\/[a-z0-9/_-]+$/i.test(path) ? path : ''
}

export function normalizeCreativeSources(declaration = {}) {
  if (declaration.protocol !== CREATIVE_CANVAS_SOURCE_PROTOCOL || declaration.version !== '1.0' || !Array.isArray(declaration.sources)) return []
  const seen = new Set()
  return declaration.sources.slice(0, 32).flatMap(item => {
    const sourceId = id(item?.id), packageName = id(item?.package), kind = id(item?.kind)
    const searchEndpoint = endpoint(item?.searchEndpoint), importEndpoint = endpoint(item?.importEndpoint)
    if (!sourceId || !packageName || kind !== 'audio' || !searchEndpoint || !importEndpoint) return []
    const key = `${packageName}:${sourceId}`
    if (seen.has(key)) return []
    seen.add(key)
    return [{ id: sourceId, package: packageName, kind, label: text(item.label || sourceId, 80), description: text(item.description, 180), searchEndpoint, importEndpoint, order: Number.isFinite(Number(item.order)) ? Number(item.order) : 100 }]
  }).sort((a, b) => a.order - b.order || a.label.localeCompare(b.label, 'pt-BR'))
}

export async function creativeCanvasSources() {
  let entries = []
  try { entries = await readdir(PACKAGES, { withFileTypes: true }) } catch { return [] }
  const sources = []
  for (const entry of entries.filter(item => item.isDirectory()).slice(0, 200)) {
    try {
      const manifest = JSON.parse(await readFile(join(PACKAGES, entry.name, 'package.json'), 'utf8'))
      sources.push(...normalizeCreativeSources(manifest?.manifest?.creativeCanvasSources))
    } catch { /* Packages without a valid source declaration are ignored. */ }
  }
  return sources.slice(0, 32)
}

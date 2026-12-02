import lucide from '@iconify-json/lucide/icons.json' with { type: 'json' }
import simpleIcons from '@iconify-json/simple-icons/icons.json' with { type: 'json' }

const collections = { lucide, 'simple-icons': simpleIcons }
const FALLBACK_ICON = 'lucide:shapes'

export function searchIcons(query = '', limit = 60) {
  const needle = String(query).toLowerCase().trim()
  const found = []
  for (const [prefix, collection] of Object.entries(collections)) {
    for (const name of Object.keys(collection.icons)) {
      if (!needle || name.includes(needle)) found.push({ id: `${prefix}:${name}`, name, prefix })
      if (found.length >= Math.min(120, Number(limit) || 60)) return found
    }
  }
  return found
}

export function getIcon(id) {
  const [prefix, name] = String(id).split(':')
  const collection = collections[prefix]
  const icon = collection?.icons?.[name]
  if (!icon) return null
  const width = icon.width || collection.width || 24
  const height = icon.height || collection.height || 24
  // `body` is useful to the server renderer; `svg` is consumed by Fabric in
  // the browser.  Keep both contracts so an icon never becomes a blank box.
  return { body: icon.body, width, height, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">${icon.body}</svg>` }
}

export function resolveIconId(id, fallback = FALLBACK_ICON) {
  return getIcon(id) ? id : fallback
}

export { FALLBACK_ICON }

export function catalogSummary() {
  return Object.entries(collections).map(([prefix, collection]) => ({ prefix, count: Object.keys(collection.icons).length }))
}

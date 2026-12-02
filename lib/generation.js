import { FALLBACK_ICON, resolveIconId, searchIcons } from './catalog.js'
import { normalizeSpec } from './protocol.js'
import { applyBrandKit } from './brand-kit.js'

function hashSeed(value) {
  let hash = 2166136261
  for (const char of String(value || 'thinkiac')) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619)
  return hash >>> 0
}

function randomFrom(seed) {
  let state = hashSeed(seed)
  return () => ((state = Math.imul(state ^ state >>> 15, 1 | state), state ^= state + Math.imul(state ^ state >>> 7, 61 | state), ((state ^ state >>> 14) >>> 0) / 4294967296))
}

export function normalizeGeneratedSpec(input) {
  let spec = normalizeSpec(input)
  if (spec.metadata.brandKit?.strict) spec = applyBrandKit(spec, spec.metadata.brandKit)
  const replacements = []
  for (const layer of spec.layers) {
    if (layer.type !== 'iconify') continue
    const resolved = resolveIconId(layer.icon)
    if (resolved !== layer.icon) replacements.push({ requested: layer.icon, used: resolved })
    layer.icon = resolved
  }
  if (!spec.layers.length) spec.layers.push(normalizeSpec({ layers: [{ type: 'iconify', icon: FALLBACK_ICON }] }).layers[0])
  return { spec, replacements }
}

export function createVariations(seed = 'thinkiac', count = 6, iconQuery = '') {
  const palettes = [['#2563eb','#ffffff'],['#7c3aed','#ffffff'],['#059669','#ffffff'],['#d97706','#111111'],['#f5f5f5','#111111'],['#111111','#f5f5f5']]
  const shapes = ['rounded-square', 'circle', 'hexagon', 'badge', 'square']
  const candidates = searchIcons(iconQuery, 120)
  const pool = candidates.length ? candidates : searchIcons('', 120)
  return Array.from({ length: Math.max(1, Math.min(12, Number(count) || 6)) }, (_, index) => {
    const random = randomFrom(`${seed}:${index}`), palette = palettes[Math.floor(random() * palettes.length)]
    return {
      seed: `${seed}:${index + 1}`, background: palette[0], foreground: palette[1],
      shape: shapes[Math.floor(random() * shapes.length)], icon: pool[Math.floor(random() * pool.length)]?.id || FALLBACK_ICON,
      scale: .42 + random() * .18, rotation: Math.round((random() - .5) * 24), x: .46 + random() * .08, y: .46 + random() * .08,
    }
  })
}

export function applyVariation(input, variation) {
  const spec = normalizeSpec(input)
  spec.metadata.seed = variation.seed
  spec.canvas.background.type = 'solid'; spec.canvas.background.color = variation.background; spec.canvas.shape = variation.shape
  let iconLayer = spec.layers.find(layer => layer.type === 'iconify')
  if (!iconLayer) { iconLayer = normalizeSpec({ layers: [{ type: 'iconify' }] }).layers[0]; spec.layers.unshift(iconLayer) }
  Object.assign(iconLayer, { icon: variation.icon, color: variation.foreground, scale: variation.scale, rotation: variation.rotation, x: variation.x, y: variation.y })
  return spec
}

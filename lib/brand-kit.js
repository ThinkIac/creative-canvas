const HEX = /^#[0-9a-f]{6}$/i
const FONTS = new Set(['Ubuntu', 'Ubuntu Mono', 'system-ui'])

const text = (value, max = 80) => String(value || '').replace(/[<>\u0000-\u001f]/g, '').slice(0, max)
const color = (value, fallback) => HEX.test(String(value || '')) ? String(value).toLowerCase() : fallback
const image = value => /^(?:data:image\/(?:png|jpeg|webp|svg\+xml);base64,)/i.test(value || '') ? value : ''

export function normalizeBrandKit(input = {}) {
  const colors = Array.isArray(input.colors) ? input.colors : []
  const styles = input.textStyles || {}
  return {
    name: text(input.name || 'My brand'),
    strict: input.strict === true,
    colors: colors.slice(0, 8).map((item, index) => ({
      id: text(item?.id || `color-${index + 1}`, 40),
      name: text(item?.name || `Color ${index + 1}`, 40),
      value: color(item?.value, '#111111'),
    })),
    fonts: {
      heading: FONTS.has(input.fonts?.heading) ? input.fonts.heading : 'Ubuntu',
      body: FONTS.has(input.fonts?.body) ? input.fonts.body : 'Ubuntu',
    },
    textStyles: {
      title: { font: FONTS.has(styles.title?.font) ? styles.title.font : 'Ubuntu', weight: [300,400,500,700].includes(Number(styles.title?.weight)) ? Number(styles.title.weight) : 700 },
      subtitle: { font: FONTS.has(styles.subtitle?.font) ? styles.subtitle.font : 'Ubuntu', weight: [300,400,500,700].includes(Number(styles.subtitle?.weight)) ? Number(styles.subtitle.weight) : 500 },
      body: { font: FONTS.has(styles.body?.font) ? styles.body.font : 'Ubuntu', weight: [300,400,500,700].includes(Number(styles.body?.weight)) ? Number(styles.body.weight) : 400 },
    },
    logos: {
      primary: image(input.logos?.primary),
      light: image(input.logos?.light),
      symbol: image(input.logos?.symbol),
    },
  }
}

export function defaultBrandKit() {
  return normalizeBrandKit({ colors: [
    { id: 'primary', name: 'Primary', value: '#111111' },
    { id: 'ink', name: 'Text', value: '#4a4a4a' },
    { id: 'paper', name: 'Background', value: '#ffffff' },
  ] })
}

export function applyBrandKit(spec, kitInput) {
  const kit = normalizeBrandKit(kitInput)
  const palette = kit.colors.map(item => item.value)
  if (!palette.length) return spec
  const copy = structuredClone(spec)
  copy.canvas.background = { ...copy.canvas.background, type: 'solid', color: palette.at(-1) }
  copy.pages[0].canvas = copy.canvas
  copy.layers = copy.layers.map(layer => {
    if (layer.type === 'text') return { ...layer, color: palette[1] || palette[0], font: kit.fonts.body }
    if (['shape', 'iconify'].includes(layer.type)) return { ...layer, color: palette[0] }
    return layer
  })
  copy.pages[0].layers = copy.layers
  copy.metadata.brandKit = kit
  return copy
}

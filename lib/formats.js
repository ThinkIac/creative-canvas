// Public, data-only format contract. Packages advertise formats through their
// own `api/info` response; Creative Canvas only uses the declaration to show a
// safe entry point and never executes code supplied by a package.
export const CREATIVE_CANVAS_FORMAT_PROTOCOL = 'thinkiac.creative-canvas.formats/v1'

const text = (value, max = 160) => String(value || '').replace(/[<>\u0000-\u001f]/g, '').trim().slice(0, max)
const identifier = value => text(value, 80).replace(/[^a-z0-9._-]/gi, '')
const uiField = (value = {}) => {
  const type = ['string', 'number', 'boolean'].includes(value.type) ? value.type : 'string'
  const widget = ['textarea', 'select'].includes(value.widget) ? value.widget : undefined
  const enumSource = value.enumSource && /^\/[a-z0-9/_-]+$/i.test(value.enumSource.url || '') && /^[a-z0-9_.-]+$/i.test(value.enumSource.path || '')
    ? { url: value.enumSource.url, path: value.enumSource.path, value: identifier(value.enumSource.value), label: identifier(value.enumSource.label) }
    : undefined
  const choices = Array.isArray(value.enum) ? value.enum.slice(0, 100).map(item => typeof item === 'object' ? { value: text(item.value, 160), label: text(item.label || item.value, 160) } : text(item, 160)).filter(Boolean) : undefined
  return { type, title: text(value.title || '', 100), ...(widget ? { widget } : {}), ...(Number.isFinite(Number(value.minimum)) ? { minimum: Number(value.minimum) } : {}), ...(Number.isFinite(Number(value.maximum)) ? { maximum: Number(value.maximum) } : {}), ...(Number.isFinite(Number(value.step)) ? { step: Number(value.step) } : {}), ...(Number.isFinite(Number(value.maxLength)) ? { maxLength: Math.max(1, Math.min(4000, Number(value.maxLength))) } : {}), ...(value.required === true ? { required: true } : {}), ...(value.optional === true ? { optional: true } : {}), ...(value.default !== undefined && ['string', 'number', 'boolean'].includes(typeof value.default) ? { default: value.default } : {}), ...(choices ? { enum: choices } : {}), ...(enumSource ? { enumSource } : {}) }
}
export function normalizeCreativeUiSchema(value) {
  if (!value || value.type !== 'object' || !value.properties || typeof value.properties !== 'object') return undefined
  const properties = Object.fromEntries(Object.entries(value.properties).slice(0, 20).map(([key, field]) => [identifier(key), uiField(field)]).filter(([key]) => key))
  return Object.keys(properties).length ? { type: 'object', properties } : undefined
}

export function normalizeCreativeFormat(format = {}) {
  const id = identifier(format.id)
  const packageName = identifier(format.package)
  const kind = identifier(format.kind)
  if (!id || !packageName || !kind) throw new Error('Formato externo requer id, package e kind')
  const endpoint = String(format.endpoint || '').trim()
  if (endpoint && !/^\/[a-z0-9/_-]+$/i.test(endpoint)) throw new Error('Endpoint de formato inválido')
  const uiSchema = normalizeCreativeUiSchema(format.uiSchema)
  return {
    id,
    package: packageName,
    kind,
    label: text(format.label || id, 80),
    description: text(format.description || '', 180),
    endpoint,
    order: Number.isFinite(Number(format.order)) ? Number(format.order) : 100,
    capabilities: Array.isArray(format.capabilities) ? [...new Set(format.capabilities.map(item => identifier(item)).filter(Boolean))].slice(0, 20) : [],
    ...(uiSchema ? { uiSchema } : {}),
  }
}

export function normalizeCreativeFormats(declaration = {}) {
  if (declaration.protocol !== CREATIVE_CANVAS_FORMAT_PROTOCOL) return []
  if (declaration.version !== '1.0' || !Array.isArray(declaration.formats)) return []
  const seen = new Set()
  return declaration.formats.flatMap(item => {
    try { return [normalizeCreativeFormat(item)] } catch { return [] }
  }).filter(format => {
    const key = `${format.package}:${format.id}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  }).sort((a, b) => a.order - b.order || a.label.localeCompare(b.label, 'pt-BR'))
}

export function generationEndpoint(format = {}) {
  if (format.endpoint) return format.endpoint
  return format.id === 'motion-video' ? '/canvas-generator/api/motion-project' : '/canvas-generator/api/generate'
}

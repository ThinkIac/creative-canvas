import { util } from 'fabric'

const hex = value => /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(value || '')

function isClosedPath(data) {
  const segments = util.makePathSimpler(util.parsePath(data))
  let start
  let end
  let closed = false
  const closes = () => closed || (end && Math.hypot(end[0] - start[0], end[1] - start[1]) < .001)
  for (const [command, ...points] of segments) {
    if (command === 'M') {
      if (start && !closes()) return false
      start = points
      end = null
      closed = false
    } else if (command === 'Z') {
      closed = true
    } else if (points.length >= 2) {
      closed = false
      end = points.slice(-2)
    }
  }
  return Boolean(start && closes())
}

export function iconPaint(markup, layer) {
  const color = hex(layer.color) ? layer.color : '#ffffff'
  if (layer.icon?.startsWith('lucide:')) {
    const fill = hex(layer.iconFill) ? layer.iconFill : null
    const outline = markup.replace(/currentColor/g, color)
    if (!fill) return outline

    // Open paths are strokes. Filling them would close them with a visible diagonal.
    return outline.replace(/<(path|circle|ellipse|rect|polygon)\b([^<>]*)>/g, (tag, shape, attributes) => {
      if (shape === 'path') {
        const data = attributes.match(/\bd=(["'])([^"']*)\1/)?.[2]
        if (!data || !isClosedPath(data)) return tag
      }
      if (/\bfill=/.test(attributes)) return tag.replace(/\bfill=(["'])none\1/, `fill="${fill}"`)
      return tag.replace(/\s*\/?>$/, end => ` fill="${fill}"${end}`)
    })
  }
  const stroke = hex(layer.iconStroke) ? ` stroke="${layer.iconStroke}" stroke-width="1" stroke-linejoin="round"` : ''
  const painted = markup.replace(/currentColor/g, color)
  const wrap = content => `<g fill="${color}"${stroke}>${content}</g>`
  return painted.startsWith('<svg')
    ? painted.replace(/^(<svg[^>]*>)([\s\S]*)(<\/svg>)$/, (_, begin, body, end) => begin + wrap(body) + end)
    : wrap(painted)
}

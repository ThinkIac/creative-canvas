import { iconPaint } from './icon-paint.js'
import { zoomAtTime, zoomTransform } from './zoom-effect.js'
import { resolveModel3dLayers } from './model3d-render.js'
import { layerAtTime } from './temporal.js'
import sharp from 'sharp'
import { ZipArchive } from 'archiver'
import { PassThrough } from 'node:stream'
import { getIcon } from './catalog.js'
import { normalizeSpec } from './protocol.js'
import { compositionUnavailableSvg, resolveCompositionLayers } from './composition.js'
import { resolveWebSceneLayers } from './scene-render.js'
import { resolveModel3dSceneLayers } from './model3d-scene-render.js'
import { hasSourceCrop, sourceCropGeometry } from './media-crop.js'
import { rectangleSize } from './shape-layout.js'

const esc = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]))
const textLines = (value, maximumCharacters) => String(value || '').split(/\r?\n/).flatMap(line => {
  // SVG does not break an unspaced token.  Generated copy can contain URLs,
  // identifiers or a bad LLM token, so split those tokens before composing
  // lines; otherwise one word can escape the safe frame.
  const words = line.trim().split(/\s+/).filter(Boolean).flatMap(word => {
    if (word.length <= maximumCharacters) return [word]
    return Array.from({ length: Math.ceil(word.length / maximumCharacters) }, (_, index) => word.slice(index * maximumCharacters, (index + 1) * maximumCharacters))
  })
  if (!words.length) return ['']
  const lines = []; let current = ''
  for (const word of words) {
    const next = current ? `${current} ${word}` : word
    if (current && next.length > maximumCharacters) { lines.push(current); current = word } else current = next
  }
  if (current) lines.push(current)
  return lines
})

function textSvg(layer, marker, width, height) {
  // Text produced by generators must never be allowed to spill out of the
  // composition.  SVG does not wrap or clip text by itself, so reserve a
  // consistent 7% safe frame and fit both its measure and height here.
  const safe = Math.min(width, height) * .07
  let fontSize = Number(layer.fontSize) || Math.min(width, height) * (Number(layer.scale) || .22) * .28
  const requestedWidth = width * Math.max(.05, Number(layer.textWidth) || Math.max(.35, (Number(layer.scale) || .22) * 2.2))
  const align = layer.textAlign === 'left' || layer.textAlign === 'justify' ? 'start' : layer.textAlign === 'right' ? 'end' : 'middle'
  const requestedX = (Number(layer.x) || .5) * width
  const x = Math.max(safe, Math.min(width - safe, requestedX))
  const availableWidth = align === 'start' ? width - safe - x : align === 'end' ? x - safe : Math.min(x - safe, width - safe - x) * 2
  const textWidth = Math.max(1, Math.min(requestedWidth, availableWidth))
  let lines = textLines(layer.value, Math.max(1, Math.floor(textWidth / Math.max(1, fontSize * .55))))
  const lineFactor = Math.max(.5, Number(layer.lineHeight) || 1.16)
  // Preserve all words while reducing type when the requested block is taller
  // than the safe frame. Re-wrap after changing size because it may gain lines.
  const maxHeight = Math.max(1, height - safe * 2)
  let blockHeight = lines.length * lineFactor * fontSize
  if (blockHeight > maxHeight) {
    fontSize = Math.max(8, fontSize * maxHeight / blockHeight)
    lines = textLines(layer.value, Math.max(1, Math.floor(textWidth / Math.max(1, fontSize * .55))))
    blockHeight = lines.length * lineFactor * fontSize
  }
  const lineHeight = lineFactor * fontSize
  const requestedY = (Number(layer.y) || .5) * height
  const y = Math.max(safe + blockHeight / 2, Math.min(height - safe - blockHeight / 2, requestedY))
  const firstY = y - ((lines.length - 1) * lineHeight) / 2
  const rotation = Number(layer.rotation) || 0
  const letterSpacing = (Number(layer.letterSpacing) || 0) * fontSize
  return `<text ${marker} x="${x}" y="${firstY}" text-anchor="${align}" dominant-baseline="middle" fill="${esc(layer.color)}" opacity="${layer.opacity}" font-family="${esc(layer.font || 'Ubuntu')}" font-size="${fontSize}" font-weight="${Number(layer.weight) || 700}" letter-spacing="${letterSpacing}" transform="rotate(${rotation} ${x} ${y})">${lines.map((line, index) => `<tspan x="${x}" dy="${index ? lineHeight : 0}">${esc(line)}</tspan>`).join('')}</text>`
}

const shapeElement = (shape, fill, radius = .22, extra = '', width = 1024, height = 1024) => {
  const min = Math.min(width, height), cx = width / 2, cy = height / 2
  if (shape === 'circle') return `<ellipse cx="${cx}" cy="${cy}" rx="${width / 2}" ry="${height / 2}" fill="${fill}" ${extra}/>`
  if (shape === 'hexagon') return `<path d="M${width * .25} 0h${width * .5}L${width} ${cy}l-${width * .25} ${cy}h-${width * .5}L0 ${cy}z" fill="${fill}" ${extra}/>`
  if (shape === 'badge' && width === height) return `<path d="M512 0l118 82 142-4 44 135 119 78-37 137 44 135-114 84-37 138-142 3-117 82-118-82-142-3-37-138-114-84 44-135-37-137 119-78 44-135 142 4z" fill="${fill}" ${extra}/>`
  return `<rect width="${width}" height="${height}" rx="${shape === 'square' ? 0 : radius * min}" fill="${fill}" ${extra}/>`
}

function layerSvg(layer, index, width, height) {
  const marker = `data-layer-index="${index}"`
  const basis = Math.min(width, height), size = layer.scale * basis, x = layer.x * width, y = layer.y * height
  const transform = `translate(${x} ${y}) rotate(${layer.rotation}) translate(${-size / 2} ${-size / 2}) scale(${size / 24})`
  if (layer.type === 'iconify') {
    const icon = getIcon(layer.icon)
    if (!icon) return ''
    const sx = size / icon.width, sy = size / icon.height
    return `<g ${marker} data-source-width="${icon.width}" data-source-height="${icon.height}" opacity="${layer.opacity}" transform="translate(${x} ${y}) rotate(${layer.rotation}) translate(${-size / 2} ${-size / 2}) scale(${sx} ${sy})" color="${layer.color}">${iconPaint(icon.body, layer)}</g>`
  }
  if (layer.type === 'text') return textSvg(layer, marker, width, height)
  if (layer.type === 'shape') {
    const rectangle = rectangleSize(layer, width, height)
    if (rectangle) {
      const stroke = layer.stroke?.width > 0
        ? `stroke="${esc(layer.stroke.color)}" stroke-width="${layer.stroke.width * basis}"` : ''
      // The editor's Corners control applies to both rectangle presets.
      return `<g ${marker} opacity="${layer.opacity}" transform="translate(${x} ${y}) rotate(${layer.rotation}) translate(${-rectangle.width / 2} ${-rectangle.height / 2})">${shapeElement('rounded-square', layer.color, layer.radius, stroke, rectangle.width, rectangle.height)}</g>`
    }
    return `<g ${marker} opacity="${layer.opacity}" transform="translate(${x} ${y}) rotate(${layer.rotation}) translate(${-size / 2} ${-size / 2}) scale(${size / 1024})">${shapeElement(layer.shape, layer.color, layer.radius)}</g>`
  }
  if (layer.type === 'image' && layer.src) {
    const { sourceWidth, sourceHeight } = layer.crop || {}
    if (hasSourceCrop(layer.crop) && sourceWidth > 0 && sourceHeight > 0) {
      const geometry = sourceCropGeometry(layer, width, height, sourceWidth, sourceHeight)
      const { rect, scale } = geometry
      return `<g ${marker} opacity="${layer.opacity}" transform="translate(${x} ${y}) rotate(${layer.rotation})"><svg x="${geometry.x}" y="${geometry.y}" width="${rect.width * scale}" height="${rect.height * scale}" viewBox="${rect.x} ${rect.y} ${rect.width} ${rect.height}" overflow="hidden"><image href="${esc(layer.src)}" width="${sourceWidth}" height="${sourceHeight}"/></svg></g>`
    }
    const imageWidth = layer.width == null ? size : layer.width * width * (layer.scale / .5)
    const imageHeight = layer.height == null ? size : layer.height * height * (layer.scale / .5)
    const aspectMode = layer.fit === 'contain' ? 'xMidYMid meet' : 'xMidYMid slice'
    return `<image ${marker} href="${esc(layer.src)}" x="${x - imageWidth / 2}" y="${y - imageHeight / 2}" width="${imageWidth}" height="${imageHeight}" opacity="${layer.opacity}" transform="rotate(${layer.rotation} ${x} ${y})" preserveAspectRatio="${aspectMode}"/>`
  }
  if (layer.type === 'composition') return layer.compositionSvg || compositionUnavailableSvg(layer, width, height)
  return ''
}

export function renderSvg(input, time = 0, options = {}) {
  const spec = normalizeSpec(input)
  const width = spec.document.width, height = spec.document.height, basis = Math.min(width, height)
  const background = spec.canvas.background
  const gradient = background.type === 'gradient'
    ? `<defs><linearGradient id="tk-background" gradientTransform="rotate(${background.angle} .5 .5)"><stop stop-color="${background.color}"/><stop offset="1" stop-color="${background.color2}"/></linearGradient></defs>`
    : ''
  const bg = background.type === 'transparent' ? 'none' : background.type === 'gradient' ? 'url(#tk-background)' : background.color
  const border = spec.canvas.border.width ? `stroke="${spec.canvas.border.color}" stroke-width="${spec.canvas.border.width * basis}"` : ''
  const pattern = spec.canvas.pattern.type === 'none' ? '' : patternSvg(spec.canvas.pattern, spec.canvas.shape, spec.canvas.radius, width, height)
  // Resolved composition SVG is produced exclusively by the trusted worker.
  // Keep it out of normalizeSpec, which intentionally drops unknown fields.
  const sourceLayers = options.resolvedLayers && Array.isArray(input?.layers) ? input.layers : spec.layers
  const layers = options.resolvedLayers ? sourceLayers : sourceLayers.map(layer => layerAtTime(layer, time, spec.document.duration))
  const camera = zoomAtTime(spec.zoomEffects, options.zoomTime ?? time)
  const viewWidth = width / camera.zoom, viewHeight = height / camera.zoom
  const [zoom, , , , tx, ty] = zoomTransform(camera, width, height)
  const inverse = `matrix(${1 / zoom} 0 0 ${1 / zoom} ${-tx / zoom} ${-ty / zoom})`
  const content = layers.filter(layer => layer.visible !== false).map((layer, index) => {
    const svg = layerSvg(layer, index, width, height)
    return layer.ignoreZoom && zoom !== 1 ? `<g transform="${inverse}">${svg}</g>` : svg
  }).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${camera.x * width - viewWidth / 2} ${camera.y * height - viewHeight / 2} ${viewWidth} ${viewHeight}">${gradient}${shapeElement(spec.canvas.shape, bg, spec.canvas.radius, border, width, height)}${pattern}${content}</svg>`
}

export async function renderCompositionSvg(input, time = 0) {
  const spec = normalizeSpec(input)
  const webLayers = await resolveWebSceneLayers({ ...spec, layers: await resolveCompositionLayers(spec, time) }, time)
  const shared3d = await resolveModel3dSceneLayers({ ...spec, layers: webLayers }, time)
  const layers = await resolveModel3dLayers({ ...spec, layers: shared3d }, time)
  return renderSvg({ ...spec, layers, pages: [{ ...spec.pages[0], layers }] }, time, { resolvedLayers: true })
}

function patternSvg(pattern, shape, radius, width, height) {
  const unit = 64 * pattern.scale, color = pattern.color, opacity = pattern.opacity
  const content = pattern.type === 'dots' ? `<circle cx="${unit / 2}" cy="${unit / 2}" r="${Math.max(2, unit / 14)}" fill="${color}"/>`
    : pattern.type === 'grid' ? `<path d="M ${unit} 0 L 0 0 0 ${unit}" fill="none" stroke="${color}" stroke-width="${Math.max(2, unit / 24)}"/>`
    : `<path d="M-${unit / 2} ${unit}L${unit} -${unit / 2}M0 ${unit * 1.5}L${unit * 1.5} 0" stroke="${color}" stroke-width="${Math.max(3, unit / 10)}"/>`
  return `<defs><pattern id="tk-pattern" width="${unit}" height="${unit}" patternUnits="userSpaceOnUse">${content}</pattern><clipPath id="tk-clip">${shapeElement(shape, '#fff', radius, '', width, height)}</clipPath></defs><rect width="${width}" height="${height}" fill="url(#tk-pattern)" opacity="${opacity}" clip-path="url(#tk-clip)"/>`
}

export async function renderPng(spec, size = 1024) {
  const safeSize = Math.max(16, Math.min(2048, Number(size) || 1024))
  const normalized = normalizeSpec(spec), ratio = normalized.document.height / normalized.document.width
  return sharp(Buffer.from(normalized.layers.some(layer=>layer.type==='model3d') ? await renderCompositionSvg(normalized) : renderSvg(normalized))).resize(safeSize, Math.round(safeSize * ratio)).png().toBuffer()
}

export async function renderWebp(spec, size = 1024) {
  const safeSize = Math.max(16, Math.min(2048, Number(size) || 1024))
  const normalized = normalizeSpec(spec), ratio = normalized.document.height / normalized.document.width
  return sharp(Buffer.from(normalized.layers.some(layer=>layer.type==='model3d') ? await renderCompositionSvg(normalized) : renderSvg(normalized))).resize(safeSize, Math.round(safeSize * ratio)).webp({ quality: 92 }).toBuffer()
}

const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
const luminance = hex => rgb(hex).map(value => value <= .03928 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4).reduce((sum, value, i) => sum + value * [.2126, .7152, .0722][i], 0)
export function contrastReport(input) {
  const spec = normalizeSpec(input), foreground = spec.layers.find(layer => layer.color)?.color || '#ffffff', background = spec.canvas.background.color
  const [high, low] = [luminance(foreground), luminance(background)].sort((a, b) => b - a)
  const ratio = Math.round(((high + .05) / (low + .05)) * 100) / 100
  return { ratio, level: ratio >= 4.5 ? 'good' : ratio >= 3 ? 'fair' : 'low', foreground, background }
}

const PLATFORM_FILES = {
  web: [['favicon-16.png', 16], ['favicon-32.png', 32], ['icon-192.png', 192], ['icon-512.png', 512]],
  android: [['mipmap-mdpi/ic_launcher.png', 48], ['mipmap-hdpi/ic_launcher.png', 72], ['mipmap-xhdpi/ic_launcher.png', 96], ['mipmap-xxhdpi/ic_launcher.png', 144], ['mipmap-xxxhdpi/ic_launcher.png', 192]],
  ios: [['AppIcon-20@2x.png', 40], ['AppIcon-20@3x.png', 60], ['AppIcon-60@2x.png', 120], ['AppIcon-60@3x.png', 180], ['AppStore-1024.png', 1024]],
  macos: [['icon_16x16.png', 16], ['icon_32x32.png', 32], ['icon_128x128.png', 128], ['icon_256x256.png', 256], ['icon_512x512.png', 512], ['icon_512x512@2x.png', 1024]],
  windows: [['Square44x44Logo.png', 44], ['Square150x150Logo.png', 150], ['StoreLogo.png', 50], ['icon-256.png', 256]],
  linux: [['16x16/apps/icon.png', 16], ['32x32/apps/icon.png', 32], ['48x48/apps/icon.png', 48], ['128x128/apps/icon.png', 128], ['256x256/apps/icon.png', 256], ['512x512/apps/icon.png', 512]],
  social: [['profile-400.png', 400], ['profile-800.png', 800], ['marketplace-1024.png', 1024]],
}

export async function exportBundle(input, platforms = Object.keys(PLATFORM_FILES)) {
  const spec = normalizeSpec(input), output = new PassThrough(), chunks = []
  output.on('data', chunk => chunks.push(chunk))
  const completed = new Promise((resolve, reject) => output.on('end', resolve).on('error', reject))
  const archive = new ZipArchive({ zlib: { level: 9 } })
  archive.pipe(output)
  archive.append(JSON.stringify(spec, null, 2), { name: 'creative.creative.json' })
  archive.append(spec.layers.some(layer=>layer.type==='model3d') ? await renderCompositionSvg(spec) : renderSvg(spec), { name: 'source/creative.svg' })
  for (const platform of platforms.filter(item => PLATFORM_FILES[item])) {
    for (const [name, size] of PLATFORM_FILES[platform]) archive.append(await renderPng(spec, size), { name: `${platform}/${name}` })
  }
  if (platforms.includes('android')) {
    const foreground = normalizeSpec({ ...spec, canvas: { ...spec.canvas, shape: 'square', background: { type: 'transparent', color: spec.canvas.background.color }, border: { width: 0, color: spec.canvas.border.color }, pattern: { ...spec.canvas.pattern, type: 'none' } } })
    archive.append(await renderPng(foreground, 432), { name: 'android/mipmap-xxxhdpi/ic_launcher_foreground.png' })
    archive.append(`<resources><color name="ic_launcher_background">${spec.canvas.background.color}</color></resources>`, { name: 'android/values/ic_launcher_background.xml' })
    archive.append(`<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android"><background android:drawable="@color/ic_launcher_background"/><foreground android:drawable="@mipmap/ic_launcher_foreground"/></adaptive-icon>`, { name: 'android/mipmap-anydpi-v26/ic_launcher.xml' })
  }
  archive.append(JSON.stringify({ name: spec.metadata.name, icons: PLATFORM_FILES.web.map(([src, sizes]) => ({ src, sizes: `${sizes}x${sizes}`, type: 'image/png' })) }, null, 2), { name: 'web/manifest.webmanifest' })
  await archive.finalize()
  await completed
  return Buffer.concat(chunks)
}

export { PLATFORM_FILES }

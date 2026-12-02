import { layerToFabricOptions } from './canvas-adapter.js'

// Accept both catalog response versions, including servers still returning body.
export async function createIconObject(fabric, data, layer, width, height) {
  const w = Number(data.width) || 24, h = Number(data.height) || 24
  const svg = data.svg || (data.body && `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">${data.body}</svg>`)
  if (!svg) throw new Error(data.error || 'SVG ausente')
  const loaded = await fabric.loadSVGFromString(svg.replace(/currentColor/g, layer.color))
  const objects = loaded.objects.filter(Boolean)
  if (!objects.length) throw new Error('SVG sem elementos visíveis')
  const group = fabric.util.groupSVGElements(objects, loaded.options)
  const { width: ignoredWidth, height: ignoredHeight, ...options } = layerToFabricOptions(layer, width, height)
  // Preserve the SVG's intrinsic geometry; changing width/height clips paths.
  // Child fills/strokes already contain the resolved color (including fill=none).
  group.set({ ...options, strokeWidth: 0 })
  group.scaleToWidth(layer.scale * Math.min(width, height))
  group.setCoords()
  return group
}

import { videoLayerSize } from './video-layout.js'

export const CROP_OPPOSITE = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' }
export const MAX_CROP = .99

export function normalizeCropEdges(crop = {}) {
  const edge = (value, max = MAX_CROP) => Math.max(0, Math.min(max, Number(value) || 0))
  const left = edge(crop?.left), top = edge(crop?.top)
  return { left, top, right: edge(crop?.right, MAX_CROP - left), bottom: edge(crop?.bottom, MAX_CROP - top) }
}

export function hasSourceCrop(crop) {
  return !!(crop?.left || crop?.right || crop?.top || crop?.bottom || crop?.reference)
}

export function sourceCropRect(crop, width, height) {
  const { left, top, right, bottom } = normalizeCropEdges(crop)
  return { x: width * left, y: height * top, width: width * (1 - left - right), height: height * (1 - top - bottom) }
}

export function croppedImageSize(layer, width, height, crop) {
  const fit = layer.fit === 'contain'
    ? 2 * Math.min((layer.width ?? .5) * width / crop.width, (layer.height ?? .5) * height / crop.height)
    : width / crop.width
  const scale = fit * (layer.scale ?? .5)
  return { width: crop.width * scale, height: crop.height * scale }
}



// A visual crop keeps the source at its current size and position. The reference
// is the crop window used to lay out the source before the first visual edit.
export function sourceCropGeometry(layer, width, height, sourceWidth, sourceHeight) {
  const rect = sourceCropRect(layer.crop, sourceWidth, sourceHeight)
  const reference = layer.crop?.reference
    ? sourceCropRect(layer.crop.reference, sourceWidth, sourceHeight) : rect
  const referenceSize = layer.type === 'video'
    ? videoLayerSize(layer, width, height, reference.width, reference.height)
    : croppedImageSize(layer, width, height, reference)
  const scale = referenceSize.width / reference.width
  return {
    rect, referenceSize, scale,
    x: (rect.x - reference.x - reference.width / 2) * scale,
    y: (rect.y - reference.y - reference.height / 2) * scale,
  }
}

export function adjustCropEdges(crop, horizontal, vertical, dx, dy) {
  const edges = normalizeCropEdges(crop)
  for (const [edge, movement] of [[horizontal, dx], [vertical, dy]]) {
    if (!edge) continue
    const delta = edge === 'left' || edge === 'top' ? movement : -movement
    edges[edge] = Math.max(0, Math.min(MAX_CROP - edges[CROP_OPPOSITE[edge]], edges[edge] + delta))
  }
  return edges
}

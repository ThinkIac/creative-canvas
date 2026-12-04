export function isRectangleLayer(layer) {
  return layer.type === 'shape' && (layer.shape === 'square' || layer.shape === 'rounded-square')
}

// As with image dimensions, width and height are canvas fractions at scale .5.
export function rectangleSize(layer, width, height) {
  if (!isRectangleLayer(layer) || !(layer.width > 0) || !(layer.height > 0)) return null
  const size = (layer.scale ?? .5) * 2
  return { width: layer.width * width * size, height: layer.height * height * size }
}

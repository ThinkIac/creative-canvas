// The same intrinsic video geometry is used by Fabric and the frame exporters.
export function videoLayerSize(layer, width, height, sourceWidth, sourceHeight) {
  const horizontal = width / sourceWidth
  const vertical = height / sourceHeight
  const fit = layer.videoFit === 'cover' ? Math.max(horizontal, vertical)
    : layer.videoFit === 'contain' ? Math.min(horizontal, vertical) : horizontal
  const scale = fit * (layer.scale ?? .5)
  return { width: sourceWidth * scale, height: sourceHeight * scale }
}

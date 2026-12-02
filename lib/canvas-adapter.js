import { videoLayerSize } from './video-layout.js'

const finite = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback
const clamp = (value, min, max) => Math.min(max, Math.max(min, value))

export function layerToFabricOptions(layer, width, height) {
  const size = finite(layer.scale, .25)
  const objectWidth = Math.max(12, width * size)
  const objectHeight = layer.type === 'text' ? Math.max(28, height * size) : Math.max(12, height * size)
  return {
    left: finite(layer.x, .5) * width,
    top: finite(layer.y, .5) * height,
    width: objectWidth,
    height: objectHeight,
    originX: 'center', originY: 'center',
    angle: finite(layer.rotation), opacity: clamp(finite(layer.opacity, 1), 0, 1),
    fill: layer.color || '#ffffff', stroke: layer.stroke?.color || 'transparent',
    strokeWidth: finite(layer.stroke?.width) * Math.min(width, height),
    rx: finite(layer.radius, .22) * Math.min(objectWidth, objectHeight),
    ry: finite(layer.radius, .22) * Math.min(objectWidth, objectHeight),
    // Keep authoring values on the Fabric object.  In particular, a Textbox
    // changes its rendered height while it is being edited; deriving `scale`
    // from that height made text progressively grow after every edit.
    // Keep renderer payloads with the Fabric object.  Composition layers are
    // drawn from a server-produced SVG in the editor, but still need to round
    // trip as compositions rather than becoming a generic Fabric shape.
    data: { extensions: layer.extensions, videoFit: layer.videoFit, assetId: layer.assetId, timing: layer.timing, animation: layer.animation, keyframes: layer.keyframes, volume: layer.volume, muted: layer.muted, id: layer.id, type: layer.type, shape: layer.shape, icon: layer.icon, src: layer.src, renderer: layer.renderer, composition: layer.composition, scene: layer.scene, value: layer.value, scale: size, radius: finite(layer.radius, .22) },
  }
}

export function containedImageScale(layer, width, height, sourceWidth, sourceHeight) {
  return Math.min((layer.width ?? .5) * width / sourceWidth, (layer.height ?? .5) * height / sourceHeight) * 2
}

export function fabricObjectToLayer(object, width, height, documentWidth = width) {
  // A composition preview is a full-canvas SVG image whose own SVG contains
  // the composition transform. Its Fabric geometry is therefore only a
  // temporary editing transform, not the composition's intrinsic geometry.
  if (object.data?.compositionPreview && object.data?.compositionLayer) {
    const base = object.data.compositionLayer
    const scale = Math.max(Math.abs(finite(object.scaleX, 1)), Math.abs(finite(object.scaleY, 1)))
    return {
      ...base,
      ...(base.type === 'model3d' ? {id:object.data.id} : {}),
      x: clamp(finite(base.x, .5) + (finite(object.left, width / 2) - width / 2) / width, 0, 1),
      y: clamp(finite(base.y, .5) + (finite(object.top, height / 2) - height / 2) / height, 0, 1),
      scale: clamp(finite(base.scale, .5) * scale, .04, 1),
      rotation: finite(base.rotation) + finite(object.angle),
      opacity: clamp(finite(base.opacity, 1) * clamp(finite(object.opacity, 1), 0, 1), 0, 1),
    }
  }
  if (object.data?.scenePreview && object.data?.sceneLayer) {
    const base = object.data.sceneLayer
    const scale = Math.max(Math.abs(finite(object.scaleX, 1)), Math.abs(finite(object.scaleY, 1)))
    return { ...base, x: clamp(finite(base.x, .5) + (finite(object.left, width / 2) - width / 2) / width, 0, 1), y: clamp(finite(base.y, .5) + (finite(object.top, height / 2) - height / 2) / height, 0, 1), scale: clamp(finite(base.scale, 1) * scale, .04, 1), rotation: finite(base.rotation) + finite(object.angle), opacity: clamp(finite(base.opacity, 1) * clamp(finite(object.opacity, 1), 0, 1), 0, 1) }
  }
  const renderedWidth = Math.max(1, finite(object.width, 1) * finite(object.scaleX, 1))
  const renderedHeight = Math.max(1, finite(object.height, 1) * finite(object.scaleY, 1))
  const type = object.data?.type || (object.type === 'textbox' ? 'text' : 'shape')
  const videoWidth = type === 'video' && videoLayerSize({ ...object.data, scale: 1 }, width, height, object.width, object.height).width
  return {
    ...object.data,
    id: object.data?.id || crypto.randomUUID(), type,
    timing: object.data?.timing, animation: object.data?.animation, keyframes: object.data?.keyframes, volume: object.data?.volume, muted: object.data?.muted,
    icon: object.data?.icon || '', src: object.data?.src || '',
    value: type === 'text' ? String(object.text || '') : object.data?.value || '',
    shape: object.data?.shape || (object.type === 'circle' ? 'circle' : 'rounded-square'),
    radius: clamp(object.data?.radius ?? finite(object.rx) / Math.min(renderedWidth, renderedHeight), 0, .5),
    color: typeof object.fill === 'string' ? object.fill : '#ffffff',
    font: object.fontFamily || 'Ubuntu', weight: Number(object.fontWeight) || 700,
    ...(type === 'text' ? { textAlign: object.textAlign === 'justify-left' ? 'justify' : object.textAlign || 'center', textWidth: renderedWidth / width, fontSize: finite(object.fontSize, 20) * finite(object.scaleY, 1) * documentWidth / width, lineHeight: finite(object.lineHeight, 1.16) } : {}),
    letterSpacing: finite(object.charSpacing) / 1000,
    stroke: { color: typeof object.stroke === 'string' && object.stroke !== 'transparent' ? object.stroke : '#111111', width: finite(object.strokeWidth) / Math.min(width, height) },
    scale: type === 'text' && Number.isFinite(Number(object.data?.scale))
      ? clamp(object.data.scale, .01, 4)
      : object.data?.fit === 'contain'
        ? clamp(Math.max(Math.abs(object.scaleX), Math.abs(object.scaleY)) / containedImageScale(object.data, width, height, object.width, object.height), .04, 1)
        : clamp(videoWidth ? renderedWidth / videoWidth : Math.max(renderedWidth / width, renderedHeight / height), .01, 4),
    x: clamp(finite(object.left) / width, -2, 3), y: clamp(finite(object.top) / height, -2, 3),
    rotation: finite(object.angle), opacity: clamp(finite(object.opacity, 1), 0, 1),
  }
}

// Shared by the browser and server SVG renderer. Font size is in document pixels.
export function textOptions(layer, width, height, documentWidth = width) {
  return {
    width: layer.textWidth == null ? Math.max(100 * width / documentWidth, width * Math.max(.35, (layer.scale || .22) * 2.2)) : width * layer.textWidth,
    height: undefined,
    fontFamily: layer.font || 'Ubuntu', fontWeight: layer.weight || 700,
    fontSize: layer.fontSize == null ? Math.min(width, height) * (layer.scale || .22) * .28 : layer.fontSize * width / documentWidth,
    textAlign: layer.textAlign === 'justify' ? 'justify-left' : layer.textAlign || 'center', lineHeight: layer.lineHeight || 1.16,
    charSpacing: (layer.letterSpacing || 0) * 1000,
  }
}

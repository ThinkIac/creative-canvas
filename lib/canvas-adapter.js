import { hasSourceCrop, sourceCropGeometry } from './media-crop.js'
import { videoLayerSize } from './video-layout.js'
import { isRectangleLayer, rectangleSize } from './shape-layout.js'

const finite = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback
const clamp = (value, min, max) => Math.min(max, Math.max(min, value))

export function layerToFabricOptions(layer, width, height) {
  const size = finite(layer.scale, .25)
  const rectangle = rectangleSize(layer, width, height)
  const objectWidth = rectangle?.width ?? Math.max(12, width * size)
  const objectHeight = rectangle?.height ?? Math.max(layer.type === 'text' ? 28 : 12, height * size)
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
    data: { ignoreZoom: layer.ignoreZoom, playbackRate: layer.playbackRate, extensions: layer.extensions, videoFit: layer.videoFit, assetId: layer.assetId, timing: layer.timing, animation: layer.animation, keyframes: layer.keyframes, volume: layer.volume, muted: layer.muted, audioFadeIn: layer.audioFadeIn, audioFadeOut: layer.audioFadeOut, crop: layer.crop, detachedFrom: layer.detachedFrom, trackName: layer.trackName, id: layer.id, type: layer.type, shape: layer.shape, icon: layer.icon, src: layer.src, renderer: layer.renderer, composition: layer.composition, scene: layer.scene, value: layer.value, scale: size, radius: finite(layer.radius, .22), ...(rectangle ? { width: layer.width, height: layer.height } : {}) },
  }
}

export function containedImageScale(layer, width, height, sourceWidth, sourceHeight) {
  return Math.min((layer.width ?? .5) * width / sourceWidth, (layer.height ?? .5) * height / sourceHeight) * 2
}

// Keep the source viewport as the persisted transform origin, even if the
// visible pixels occupy an off-center part of that viewport.
export function scenePreviewOffset(bounds, width, height, angle, scaleX, scaleY) {
  const x = ((bounds?.x ?? .5) - .5) * width * scaleX
  const y = ((bounds?.y ?? .5) - .5) * height * scaleY
  const radians = angle * Math.PI / 180
  const cos = Math.cos(radians), sin = Math.sin(radians)
  return { x: x * cos - y * sin, y: x * sin + y * cos }
}

export function fabricObjectToLayer(object, width, height, documentWidth = width) {
  if (object.zoomCompensation) {
    const [zoom, , , , x, y] = object.zoomCompensation
    // Read the authored pose without overwriting the on-canvas transform.
    object = Object.assign(Object.create(object), {
      left: object.left * zoom + x,
      top: object.top * zoom + y,
      scaleX: object.scaleX * zoom,
      scaleY: object.scaleY * zoom,
    })
  }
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
    const bounds = object.data.sceneBounds
    const rotation = finite(object.angle)
    const scaleX = finite(object.scaleX, 1) * finite(object.width, width) / (width * (bounds?.width || 1))
    const scaleY = finite(object.scaleY, 1) * finite(object.height, height) / (height * (bounds?.height || 1))
    const offset = scenePreviewOffset(bounds, width, height, rotation, scaleX, scaleY)
    return {
      ...base,
      x: clamp((finite(object.left, width / 2) - offset.x) / width, -2, 3),
      y: clamp((finite(object.top, height / 2) - offset.y) / height, -2, 3),
      scale: clamp(.5 * Math.max(Math.abs(scaleX), Math.abs(scaleY)), .01, 4),
      rotation,
      opacity: clamp(finite(object.opacity, 1), 0, 1),
    }
  }
  const type = object.data?.type || (object.type === 'textbox' ? 'text' : 'shape')
  const shape = object.data?.shape || (object.type === 'circle' ? 'circle' : 'rounded-square')
  const rectangle = isRectangleLayer({ type, shape })
  const renderedWidth = Math.max(rectangle ? .01 : 1, finite(object.width, 1) * finite(object.scaleX, 1))
  const renderedHeight = Math.max(rectangle ? .01 : 1, finite(object.height, 1) * finite(object.scaleY, 1))
  const reference = rectangle && rectangleSize({ ...object.data, type, shape, scale: 1 }, width, height)
  const poseScale = object.timePose?.scale || 1
  const rectangleScale = rectangle
    ? clamp(Math.max(renderedWidth / (reference?.width || width), renderedHeight / (reference?.height || height)) / poseScale, .04, 1) * poseScale
    : 0
  const videoWidth = type === 'video' && videoLayerSize({ ...object.data, scale: 1 }, width, height, object.width, object.height).width
  const crop = object.data?.crop
  const cropWidth = crop?.reference && crop.sourceWidth && crop.sourceHeight
    ? (() => {
      const geometry = sourceCropGeometry({ ...object.data, scale: 1 }, width, height, crop.sourceWidth, crop.sourceHeight)
      return geometry.rect.width * geometry.scale
    })() : 0
  return {
    ...object.data,
    id: object.data?.id || crypto.randomUUID(), type,
    timing: object.data?.timing, animation: object.data?.animation, keyframes: object.data?.keyframes, volume: object.data?.volume, muted: object.data?.muted,
    icon: object.data?.icon || '', src: object.data?.src || '',
    value: type === 'text' ? String(object.text || '') : object.data?.value || '',
    shape,
    ...(rectangle ? { width: renderedWidth / width / (rectangleScale * 2), height: renderedHeight / height / (rectangleScale * 2) } : {}),
    radius: clamp(object.data?.radius ?? finite(object.rx) / Math.min(renderedWidth, renderedHeight), 0, .5),
    color: type === 'iconify' ? object.data?.color || '#ffffff' : typeof object.fill === 'string' ? object.fill : '#ffffff',
    font: object.fontFamily || 'Ubuntu', weight: Number(object.fontWeight) || 700,
    ...(type === 'text' ? { textAlign: object.textAlign === 'justify-left' ? 'justify' : object.textAlign || 'center', textWidth: renderedWidth / width, fontSize: finite(object.fontSize, 20) * finite(object.scaleY, 1) * documentWidth / width, lineHeight: finite(object.lineHeight, 1.16) } : {}),
    letterSpacing: finite(object.charSpacing) / 1000,
    stroke: { color: typeof object.stroke === 'string' && object.stroke !== 'transparent' ? object.stroke : '#111111', width: finite(object.strokeWidth) / Math.min(width, height) },
    scale: rectangle ? rectangleScale : type === 'text' && Number.isFinite(Number(object.data?.scale))
      ? clamp(object.data.scale, .01, 4)
      : cropWidth ? clamp(renderedWidth / cropWidth, .01, 4)
      : object.data?.fit === 'contain'
        ? clamp(Math.max(Math.abs(object.scaleX), Math.abs(object.scaleY)) / containedImageScale(object.data, width, height, object.width, object.height), .04, 1)
        : clamp(videoWidth ? renderedWidth / videoWidth : hasSourceCrop(object.data?.crop) ? renderedWidth / width : Math.max(renderedWidth / width, renderedHeight / height), .01, 4),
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

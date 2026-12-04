import { normalizeZoomEffects } from './zoom-effect.js'
import { normalizeModel, normalizePose } from './model3d.js'
import { normalizeLayerExtensions } from './layer-extensions.js'
import { normalizeAudioFade } from './time.js'
import { hasSourceCrop, normalizeCropEdges } from './media-crop.js'
import { isRectangleLayer } from './shape-layout.js'
const HEX = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i
const TYPES = new Set(['iconify', 'text', 'image', 'shape', 'video', 'audio', 'composition', 'scene', 'model3d', 'model3d-scene'])
const COMPOSITION_RENDERERS = new Set(['motion-canvas'])
const MOTION_CANVAS_TEMPLATES = new Set(['line-chart', 'bar-chart', 'flow', 'code-highlight'])
const SHAPES = new Set(['square', 'rounded-square', 'circle', 'hexagon', 'badge'])
const PATTERNS = new Set(['none', 'dots', 'grid', 'stripes'])
import { normalizeEase } from './animation.js'
import { normalizeBrandKit } from './brand-kit.js'

export const TEMPLATES = Object.freeze({
  icon: { id: 'icon', name: 'Ícone', description: 'Apps, favicons e perfis', size: [1024, 1024], safeArea: .12, canvasShape: 'rounded-square' },
  post: { id: 'post', name: 'Post quadrado', description: 'Instagram e redes sociais', size: [1080, 1080], safeArea: .08, canvasShape: 'square' },
  portrait: { id: 'portrait', name: 'Post retrato', description: 'Feed vertical 4:5', size: [1080, 1350], safeArea: .08, canvasShape: 'square' },
  story: { id: 'story', name: 'Story / Reels', description: 'Arte vertical 9:16', size: [1080, 1920], safeArea: .08, canvasShape: 'square' },
  thumbnail: { id: 'thumbnail', name: 'Thumbnail', description: 'Capa horizontal 16:9', size: [1280, 720], safeArea: .06, canvasShape: 'square' },
  custom: { id: 'custom', name: 'Tamanho livre', description: 'Defina largura e altura', size: [1080, 1080], safeArea: 0, canvasShape: 'square' },
})

const clamp = (value, min, max, fallback) => Math.min(max, Math.max(min, Number.isFinite(Number(value)) ? Number(value) : fallback))
const color = (value, fallback) => HEX.test(String(value || '')) ? String(value) : fallback
const cleanText = (value, max = 80) => String(value || '').replace(/[<>\u0000-\u001f]/g, '').slice(0, max)
const cleanParams = value => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  try { return JSON.parse(JSON.stringify(value).slice(0, 20000)) } catch { return {} }
}
const cleanScene = value => {
  if (!value || typeof value !== 'object' || Array.isArray(value) || value.protocol !== 'thinkiac.scene') return null
  if(value.engine==='web-html'){const html=value.source?.html;if(value.type!=='html'||typeof html!=='string'||!html.trim()||html.length>1000000)return null;return {protocol:'thinkiac.scene',version:'1.0',engine:'web-html',type:'html',duration:clamp(value.duration,1,600,5),source:{html},description:cleanText(value.description||'',2000)}}
  if(value.engine!=='web-2d')return null
  const type = ['html', 'svg', 'text'].includes(value.type) ? value.type : null
  const duration = Number(value.duration)
  if (!type || !Number.isFinite(duration) || duration < 1 || duration > 120 || !value.source || typeof value.source !== 'object' || Array.isArray(value.source)) return null
  const keys = type === 'html' ? ['html', 'css', 'js'] : [type]
  if (Object.keys(value.source).some(key => !keys.includes(key))) return null
  const source = {}
  for (const key of keys) {
    const content = value.source[key] ?? ''
    if (typeof content !== 'string' || content.length > 100000) return null
    source[key] = content
  }
  if (!source[type].trim()) return null
  return { protocol: 'thinkiac.scene', version: '1.0', engine: 'web-2d', type, duration, source, description: cleanText(value.description || '', 2000) }
}
const cleanModel3dScene = value => {
  if (!value || value.protocol !== 'thinkiac.model3d-scene/v1' || !Array.isArray(value.assets) || value.assets.length < 1 || value.assets.length > 8) return null
  const assets = value.assets.map(item => ({
    id: cleanText(item?.id, 40),
    projectId: cleanText(item?.projectId, 80),
    sourceId: cleanText(item?.sourceId, 80),
    revision: clamp(item?.revision, 1, 100000, 1),
    assetSha256: /^[a-f0-9]{64}$/i.test(item?.assetSha256 || '') ? item.assetSha256.toLowerCase() : '',
    bytes: clamp(item?.bytes, 1, 8000000, 0),
    glbAssetId: /^[a-f0-9-]{36}$/.test(item?.glbAssetId || '') ? item.glbAssetId : '',
    ...(item?.jointMap && typeof item.jointMap === 'object' && !Array.isArray(item.jointMap) ? { jointMap: Object.fromEntries(Object.entries(item.jointMap).filter(([key, node]) => ['head','torso','rightArm','rightForearm','rightHand'].includes(key) && typeof node === 'string').map(([key,node]) => [key, cleanText(node,80)])) } : {}),
    transform: { position: Array.isArray(item?.transform?.position) ? item.transform.position.slice(0,3).map(v=>clamp(v,-10000,10000,0)) : [0,0,0], rotation: Array.isArray(item?.transform?.rotation) ? item.transform.rotation.slice(0,3).map(v=>clamp(v,-36000,36000,0)) : [0,0,0], scale: clamp(item?.transform?.scale, .0001,10000,1) },
  }))
  if (assets.some(item => !item.id || !item.projectId || !item.sourceId || !item.assetSha256 || !item.glbAssetId || item.bytes < 1) || new Set(assets.map(item=>item.id)).size !== assets.length) return null
  const camera = value.camera || {}
  const trajectory = value.trajectory || {}
  const clip = value.clip || {}
  const hasTrajectory = assets.some(item => item.id === trajectory.assetId) && assets.some(item => item.id === trajectory.relativeTo) && Array.isArray(trajectory.keyframes) && trajectory.keyframes.length > 0
  if (trajectory.assetId || trajectory.relativeTo || trajectory.keyframes?.length) { if (!hasTrajectory) return null }
  const points = Array.isArray(trajectory.keyframes) ? trajectory.keyframes.slice(0,120).map(frame=>({ time:clamp(frame?.time,0,600,0), position:Array.isArray(frame?.position)?frame.position.slice(0,3).map(v=>clamp(v,-10000,10000,0)):[0,0,0], rotation:Array.isArray(frame?.rotation)?frame.rotation.slice(0,3).map(v=>clamp(v,-36000,36000,0)):[0,0,0] })).sort((a,b)=>a.time-b.time) : []
  if (hasTrajectory && !points.length) return null
  return { protocol:'thinkiac.model3d-scene/v1', assets, camera:{ position:Array.isArray(camera.position)?camera.position.slice(0,3).map(v=>clamp(v,-10000,10000,0)):[8,5,10], target:Array.isArray(camera.target)?camera.target.slice(0,3).map(v=>clamp(v,-10000,10000,0)):[0,1,0], fov:clamp(camera.fov,10,100,42), up:Array.isArray(camera.up)?camera.up.slice(0,3).map(v=>clamp(v,-1,1,0)):[0,1,0] }, trajectory:hasTrajectory?{assetId:trajectory.assetId,relativeTo:trajectory.relativeTo,keyframes:points}:null, clip:{assetId:assets.some(item=>item.id===clip.assetId)?clip.assetId:'',id:cleanText(clip.id,80),start:clamp(clip.start,0,600,0),duration:clamp(clip.duration,0,600,0)} }
}
function normalizeTranscript(input) {
  if (!input || !Array.isArray(input.words)) return null
  const words = input.words.slice(0, 20000).map((item, index) => ({ id: cleanText(item?.id || `word-${index + 1}`, 80), word: cleanText(item?.word, 120), start: Math.max(0, Number(item?.start) || 0), end: Math.max(0, Number(item?.end) || 0), confidence: Number.isFinite(Number(item?.confidence)) ? Math.max(0, Math.min(1, Number(item.confidence))) : null, layerId: cleanText(item?.layerId || '', 80) })).filter(item => item.word && item.end >= item.start)
  return words.length ? { source: cleanText(input.source || 'whisper', 40), createdAt: cleanText(input.createdAt || '', 40), text: cleanText(input.text || words.map(item => item.word).join(' '), 200000), words } : null
}

function normalizeCanvas(input = {}, template = TEMPLATES.icon) {
  const background = input.background || {}
  return {
    shape: SHAPES.has(input.shape) ? input.shape : template.canvasShape,
    radius: clamp(input.radius, 0, .5, template.id === 'icon' ? .22 : 0),
    safeArea: clamp(input.safeArea, 0, .35, template.safeArea),
    background: {
      type: ['solid', 'gradient', 'transparent'].includes(background.type) ? background.type : 'solid',
      color: color(background.color, '#2563eb'), color2: color(background.color2, '#7c3aed'),
      angle: clamp(background.angle, 0, 360, 135),
    },
    border: { width: clamp(input.border?.width, 0, .12, 0), color: color(input.border?.color, '#ffffff') },
    pattern: { type: PATTERNS.has(input.pattern?.type) ? input.pattern.type : 'none', color: color(input.pattern?.color, '#ffffff'), opacity: clamp(input.pattern?.opacity, 0, .5, .12), scale: clamp(input.pattern?.scale, .25, 2, 1) },
  }
}

function normalizeLayerDimension(layer, value) {
  if (value == null) return null
  return isRectangleLayer(layer) ? clamp(value, .00001, 64, 1) : clamp(value, .01, 2, 1)
}

function normalizeLayers(input) {
  const layers = Array.isArray(input) ? input.slice(0, 100) : []
  return layers.filter(layer => TYPES.has(layer?.type)).map((layer, index) => ({
    id: cleanText(layer.id || `layer-${index + 1}`, 40), type: layer.type,
    ...(layer.trackName ? { trackName: cleanText(layer.trackName, 80).trim() } : {}),
    ...(layer.extensions ? { extensions: normalizeLayerExtensions(layer.extensions) } : {}),
    icon: cleanText(layer.icon || 'lucide:circle', 100),
    ...(layer.type === 'iconify' && HEX.test(layer.iconFill || '') ? {iconFill:layer.iconFill} : {}),
    ...(layer.type === 'iconify' && HEX.test(layer.iconStroke || '') ? {iconStroke:layer.iconStroke} : {}),
    // Composition used to arrive in the timeline as the generic type name.
    // Give legacy and generated Motion layers a meaningful native label.
    value: String(layer.value || (layer.type === 'composition' ? layer.composition?.scene?.description || 'Motion' : '')).replace(/[<>\u0000-\u0009\u000b-\u001f]/g, '').slice(0, 4000),
    src: /^(?:data:(?:image\/(?:png|jpeg|webp|svg\+xml)|video\/(?:mp4|webm|quicktime)|audio\/(?:mpeg|mp3|wav|ogg|webm|mp4));base64,)/i.test(layer.src || '') ? layer.src : '',
    ...(layer.type === 'model3d' ? { model3d: normalizeModel(layer.model3d) } : {}),
    ...(layer.type === 'model3d-scene' ? { model3dScene: cleanModel3dScene(layer.model3dScene) } : {}),
    ...(layer.type === 'image' && layer.fit === 'contain' ? { fit: 'contain' } : {}),
    ...(layer.type === 'video' && ['contain', 'cover'].includes(layer.videoFit) ? { videoFit: layer.videoFit } : {}),
    assetId: cleanText(layer.assetId || '', 80),
    ...(layer.type === 'audio' && layer.detachedFrom ? { detachedFrom: cleanText(layer.detachedFrom, 40) } : {}),
    ...(layer.ignoreZoom === true ? {ignoreZoom:true} : {}),
    playbackRate: clamp(layer.playbackRate, .01, Number.MAX_SAFE_INTEGER, 1),
    timing: { start: clamp(layer.timing?.start, 0, 600, 0), duration: layer.timing?.duration == null ? null : clamp(layer.timing.duration, 0, 600, 0), offset: clamp(layer.timing?.offset, 0, 86400, 0) },
    renderer: COMPOSITION_RENDERERS.has(layer.renderer) ? layer.renderer : '',
    composition: layer.type === 'composition' ? {
      template: MOTION_CANVAS_TEMPLATES.has(layer.composition?.template) ? layer.composition.template : 'flow',
      // Parameters are data only. Source code is intentionally not part of the public document.
      params: cleanParams(layer.composition?.params),
      // Free Motion scenes are a bounded JSON primitive tree. The optional
      // renderer validates it again in its isolated worker before drawing.
      scene: layer.composition?.scene && typeof layer.composition.scene === 'object' && !Array.isArray(layer.composition.scene) ? cleanParams(layer.composition.scene) : null,
    } : null,
    // Generated 2D source stays in the document as data. It is rendered only
    // by the isolated web-scene renderer, never injected into the editor DOM.
    scene: layer.type === 'scene' ? cleanScene(layer.scene) : null,
    volume: clamp(layer.volume, 0, 1, 1), muted: layer.muted === true,
    ...(['audio', 'video'].includes(layer.type) ? {
      ...(layer.audioFadeIn == null ? {} : { audioFadeIn: normalizeAudioFade(layer.audioFadeIn) }),
      ...(layer.audioFadeOut == null ? {} : { audioFadeOut: normalizeAudioFade(layer.audioFadeOut) }),
    } : {}),
    shape: ['circle', 'square', 'rounded-square'].includes(layer.shape) ? layer.shape : 'circle',
    radius: clamp(layer.radius, 0, .5, .22),
    color: color(layer.color, '#ffffff'), secondaryColor: color(layer.secondaryColor, '#111111'),
    font: ['Ubuntu', 'Ubuntu Mono', 'system-ui'].includes(layer.font) ? layer.font : 'Ubuntu',
    weight: [300, 400, 500, 700].includes(Number(layer.weight)) ? Number(layer.weight) : 700,
    textAlign: ['left', 'center', 'right', 'justify'].includes(layer.textAlign) ? layer.textAlign : 'center',
    textWidth: layer.textWidth == null ? null : clamp(layer.textWidth, .01, 2, .8),
    fontSize: layer.fontSize == null ? null : clamp(layer.fontSize, 1, 2048, 64),
    lineHeight: clamp(layer.lineHeight, .5, 3, 1.16),
    letterSpacing: clamp(layer.letterSpacing, -.1, .3, 0),
    stroke: { width: clamp(layer.stroke?.width, 0, .08, 0), color: color(layer.stroke?.color, '#111111') },
    // Image data is deliberately embedded in the document. This keeps a
    // project portable and avoids references to arbitrary local paths.
    crop: {
      x: clamp(layer.crop?.x, 0, 1, .5), y: clamp(layer.crop?.y, 0, 1, .5), zoom: clamp(layer.crop?.zoom, 1, 8, 1),
      ...(['image', 'video'].includes(layer.type) && hasSourceCrop(layer.crop) ? {
        ...normalizeCropEdges(layer.crop),
        sourceWidth: clamp(layer.crop.sourceWidth, 0, 32768, 0),
        sourceHeight: clamp(layer.crop.sourceHeight, 0, 32768, 0),
        ...(layer.crop.reference && typeof layer.crop.reference === 'object' ? { reference: normalizeCropEdges(layer.crop.reference) } : {}),
      } : {}),
    },
    animation: {
      enter: ['none', 'fade', 'slide-up', 'scale', 'rise', 'pop', 'spin'].includes(layer.animation?.enter) ? layer.animation.enter : 'none',
      exit: ['none', 'fade', 'slide-down', 'scale', 'rise', 'pop', 'spin'].includes(layer.animation?.exit) ? layer.animation.exit : 'none',
      enterDuration: clamp(layer.animation?.enterDuration ?? layer.animation?.duration, 0, Number.MAX_SAFE_INTEGER, 0),
      exitDuration: clamp(layer.animation?.exitDuration ?? layer.animation?.duration, 0, Number.MAX_SAFE_INTEGER, 0),
      duration: clamp(layer.animation?.duration, 0, Number.MAX_SAFE_INTEGER, 0),
      ease: normalizeEase(layer.animation?.ease),
      continuous: ['none', 'float', 'pulse', 'swing'].includes(layer.animation?.continuous) ? layer.animation.continuous : 'none',
      period: clamp(layer.animation?.period, Number.EPSILON, Number.MAX_SAFE_INTEGER, 2),
      intensity: clamp(layer.animation?.intensity, 0, 2, 1),
    },
    keyframes: (Array.isArray(layer.keyframes) ? layer.keyframes : []).slice(0, 120).map(frame => ({
      ...(frame?.pose && layer.type === 'model3d' ? { pose: normalizePose(frame.pose) } : {}),
      ease: normalizeEase(frame?.ease), time: clamp(frame?.time, 0, Number.MAX_SAFE_INTEGER, 0), x: clamp(frame?.x, 0, 1, .5), y: clamp(frame?.y, 0, 1, .5),
      scale: clamp(frame?.scale, .04, 1, .5), rotation: clamp(frame?.rotation, -180, 180, 0), opacity: clamp(frame?.opacity, 0, 1, 1),
    })).sort((a,b) => a.time - b.time),
    scale: clamp(layer.scale, .04, 1, .5), x: clamp(layer.x, 0, 1, .5), y: clamp(layer.y, 0, 1, .5),
    width: normalizeLayerDimension(layer, layer.width),
    height: normalizeLayerDimension(layer, layer.height),
    rotation: clamp(layer.rotation, -180, 180, 0), opacity: clamp(layer.opacity, 0, 1, 1),
    ...(typeof layer.visible === 'boolean' ? { visible: layer.visible } : {}),
  }))
}

export function normalizeSpec(input = {}) {
  const legacy = input.protocol === 'thinkiac.icon-spec' || !input.document
  const templateId = input.metadata?.template || (legacy ? 'icon' : 'custom')
  const template = TEMPLATES[templateId] || TEMPLATES.custom
  const sourcePage = input.pages?.[0] || {}
  const width = Math.round(clamp(input.document?.width, 16, 8192, template.size[0]))
  const height = Math.round(clamp(input.document?.height, 16, 8192, template.size[1]))
  const name = cleanText(input.document?.name || input.metadata?.name || (template.id === 'icon' ? 'Untitled icon' : `Untitled ${template.name}`), 80)
  // Keep legacy direct callers working here. parseSpec rejects divergent aliases
  // at persistence/API boundaries; the AI itself only receives pages[0].
  const canvas = normalizeCanvas(input.canvas || sourcePage.canvas, template)
  const layers = normalizeLayers(input.layers || sourcePage.layers)
  const packages = (Array.isArray(input.packages) ? input.packages : []).slice(0, 20).map(item => ({
    name: cleanText(item?.name || '', 120), version: cleanText(item?.version || '*', 40), required: item?.required !== false,
  })).filter(item => item.name)
  const metadata = {
    name, seed: cleanText(input.metadata?.seed || 'thinkiac-1', 80), prompt: cleanText(input.metadata?.prompt || '', 500),
    projectId: cleanText(input.metadata?.projectId || '', 80), template: template.id,
    ...(input.metadata?.brandKit ? { brandKit: normalizeBrandKit(input.metadata.brandKit) } : {}),
    ...(normalizeTranscript(input.metadata?.transcript) ? { transcript: normalizeTranscript(input.metadata.transcript) } : {}),
    ...(input.metadata?.extensions && typeof input.metadata.extensions === 'object' && !Array.isArray(input.metadata.extensions) ? { extensions: input.metadata.extensions } : {}),
    ...(input.protocol === 'thinkiac.icon-spec' ? { migratedFrom: 'thinkiac.icon-spec' } : {}),
  }
  const duration = clamp(input.document?.duration ?? input.timeline?.duration, 0, 600, 0)
  const fps = clamp(input.document?.fps ?? input.timeline?.fps, 1, 60, 30)
  const page = { id: cleanText(sourcePage.id || 'page-1', 40), name: cleanText(sourcePage.name || 'Page 1', 80), canvas, layers }
  const layerIds = new Set(layers.map(layer => layer.id)), groupIds = new Set()
  const groups = (Array.isArray(input.groups) ? input.groups : []).slice(0, 100).map(group => ({ id: cleanText(group?.id, 40), name: cleanText(group?.name, 80) || 'Group', layerIds: [...new Set((Array.isArray(group?.layerIds) ? group.layerIds : []).filter(id => layerIds.has(id)))] })).filter(group => { if (!group.id || groupIds.has(group.id) || !group.layerIds.length) return false; groupIds.add(group.id); return true })
  const usesCompositions = layers.some(layer => layer.type === 'composition')
  return { protocol: 'thinkiac.creative-spec', version: input.version === '2.1' || usesCompositions || packages.length || layers.some(layer=>layer.type==='model3d-scene') ? '2.1' : input.version === '2.0' || duration > 0 ? '2.0' : '1.0', document: { name, width, height, unit: 'px', duration, fps }, packages, assets: (Array.isArray(input.assets) ? input.assets : []).slice(0,100).map(a => ({id:cleanText(a.id,80),type:a.type,name:cleanText(a.name,120)})), pages: [page], metadata, timeline: { duration, fps }, zoomEffects: normalizeZoomEffects(input.zoomEffects, duration), groups, canvas, layers }
}

export function createFromTemplate(templateId = 'icon', options = {}) {
  const template = TEMPLATES[templateId] || TEMPLATES.icon
  const width = template.id === 'custom' ? options.width : template.size[0]
  const height = template.id === 'custom' ? options.height : template.size[1]
  return normalizeSpec({
    protocol: 'thinkiac.creative-spec', version: '1.0',
    document: { name: options.name || `Untitled ${template.name}`, width, height, unit: 'px' },
    pages: [{ id: 'page-1', name: 'Page 1', canvas: { shape: template.canvasShape, safeArea: template.safeArea, background: { type: 'solid', color: options.background || '#2563eb' } }, layers: options.layers || [] }],
    metadata: { template: template.id, name: options.name || `Untitled ${template.name}` },
  })
}

export function defaultSpec() {
  return createFromTemplate('icon', { name: 'Sem título — Ícone', layers: [] })
}

export function validateSpec(input) {
  const errors = []
  if (input?.protocol !== 'thinkiac.creative-spec') errors.push('invalid protocol')
  if (!['1.0', '2.0', '2.1'].includes(input?.version)) errors.push('unsupported version')
  if (!Number.isFinite(input?.document?.width) || !Number.isFinite(input?.document?.height)) errors.push('invalid document size')
  if (!Array.isArray(input?.pages) || !Array.isArray(input?.layers)) errors.push('layers must be an array')
  if (input?.layers?.some(layer => !TYPES.has(layer.type))) errors.push('invalid layer type')
  if (input?.layers?.some(layer => layer.type === 'composition' && !COMPOSITION_RENDERERS.has(layer.renderer))) errors.push('invalid composition renderer')
  return { valid: errors.length === 0, errors }
}

export function parseSpec(value) {
  const parsed = typeof value === 'string' ? JSON.parse(value) : value
  if (!parsed || !['thinkiac.creative-spec', 'thinkiac.icon-spec', undefined].includes(parsed.protocol)) throw new Error('invalid protocol')
  if (parsed.version && !['1.0', '2.0', '2.1'].includes(parsed.version)) throw new Error('unsupported version')
  const rawLayers = parsed.pages?.[0]?.layers || parsed.layers || []
  if (rawLayers.length > 100 || rawLayers.some(l => !TYPES.has(l?.type))) throw new Error('invalid layers')
  if (rawLayers.some(l => l?.type === 'composition' && !COMPOSITION_RENDERERS.has(l?.renderer))) throw new Error('invalid composition renderer')
  const ids = rawLayers.map(l => l.id).filter(Boolean)
  if (new Set(ids).size !== ids.length) throw new Error('duplicate layer ID')
  if (parsed.pages?.[0] && (parsed.layers || parsed.canvas)) {
    const page = parsed.pages[0]
    if (parsed.layers && JSON.stringify(parsed.layers) !== JSON.stringify(page.layers || [])) throw new Error('conflicting top-level and page layers')
    if (parsed.canvas && JSON.stringify(parsed.canvas) !== JSON.stringify(page.canvas || {})) throw new Error('conflicting top-level and page canvas')
  }
  const spec = normalizeSpec(parsed)
  for (const layer of spec.layers) if (['video', 'audio'].includes(layer.type) && !layer.src && !/^[a-f0-9-]{36}$/.test(layer.assetId)) throw new Error('missing media asset')
  const checked = validateSpec(spec)
  if (!checked.valid) throw new Error(checked.errors.join('; '))
  return spec
}

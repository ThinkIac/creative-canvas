import { htmlPreviewAsset, htmlPreviewStatus, prepareHtmlPreview } from './lib/html-preview.js'
import { discoverLayerEditors, LAYER_EDITOR_PROTOCOL } from './lib/layer-editors.js'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { importMedia, readMedia, mediaPath, separateVideoAudio } from './lib/media.js'
import { renderFrame, renderVideo } from './lib/video-render.js'
import sharp from 'sharp'
import { createHash } from 'node:crypto'
import { editLayers } from './lib/edit.js'
import { aiDocumentContext, applyAiOperations, parseAiOperations } from './lib/ai-edit.js'
import { dispatchEvent, getProxy } from 'logos'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { catalogSummary, getIcon, searchIcons } from './lib/catalog.js'
import { TEMPLATES, createFromTemplate, defaultSpec, normalizeSpec, parseSpec } from './lib/protocol.js'
import { applyVariation, createVariations, normalizeGeneratedSpec } from './lib/generation.js'
import { contrastReport, exportBundle, renderCompositionSvg, renderPng, renderSvg, renderWebp } from './lib/render.js'
import { CREATIVE_CANVAS_HEADER_PROTOCOL, builtinHeaderActions } from './lib/header-actions.js'
import { CREATIVE_CANVAS_FORMAT_PROTOCOL } from './lib/formats.js'
import { transcribeLayers } from './lib/transcript.js'
import { compositionRendererStatus } from './lib/composition.js'
import { studioCapabilities } from './lib/studio-capabilities.js'
import { chromiumAvailable, cropScenePreview, renderWebScene } from './lib/scene-render.js'
import { CREATIVE_CANVAS_SOURCE_PROTOCOL, creativeCanvasSources } from './lib/sources.js'
import { storeVerifiedGlb } from './lib/model-glb.js'
import { deleteProjectExport, exportStem, findProjectExport, isExportProjectId, listProjectExports, saveExport } from './lib/export-history.js'

// Mantém este módulo como ponto central de registro das rotas do Canvas.
const AGENT_CONFIG = join(dirname(fileURLToPath(import.meta.url)), '..', 'agent', 'agent.config.json')
function projectSpec(id) {
  if (!id) return null
  const row = projectDb().project[String(id)]
  return row ? parseSpec(row.document) : null
}

function timedLayers(spec, start, duration, prefix) {
  return spec.layers.map((layer, index) => ({
    ...layer,
    id: `${prefix}-${layer.id || index}`,
    timing: (() => {
      const localStart = Math.max(0, Number(layer.timing?.start) || 0)
      const available = Math.max(0, duration - localStart)
      const localDuration = Math.min(
        available,
        Math.max(0, Number(layer.timing?.duration) || available),
      )
      return { ...(layer.timing || {}), start: start + localStart, duration: localDuration }
    })(),
  }))
}

const exportProjectDuration = (spec, fallback = 2) => {
  const duration = Number(spec.document.duration)
  return Number.isFinite(duration) && duration > 0 ? duration : fallback
}

export function composeExportSpec(mainSpec, { beforeSpecs = [], afterSpecs = [], introSpec = null, outroSpec = null, introDuration = 2, outroDuration = 2 } = {}) {
  // Os campos intro/outro continuam aceitos para exportações feitas por versões
  // anteriores da UI. A lista é a forma atual e conserva a ordem e repetições.
  const usesBeforeList = beforeSpecs.length > 0
  const usesAfterList = afterSpecs.length > 0
  const before = usesBeforeList ? beforeSpecs : introSpec ? [introSpec] : []
  const after = usesAfterList ? afterSpecs : outroSpec ? [outroSpec] : []
  const hasSequence = before.length || after.length
  if (!hasSequence) return parseSpec(mainSpec)
  const legacyIntroDuration = Math.max(.1, Number(introDuration) || 2)
  const legacyOutroDuration = Math.max(.1, Number(outroDuration) || 2)
  let cursor = 0
  const zoomEffects = []
  const add = (spec, prefix, fallback) => {
    const duration = exportProjectDuration(spec, fallback)
    const output = timedLayers(spec, cursor, duration, prefix)
    zoomEffects.push(...(spec.zoomEffects || []).map((effect, index) => ({...effect, id: `${prefix}-zoom-${index}`, start: cursor + effect.start})))
    cursor += duration
    return output
  }
  const layers = [
    ...before.flatMap((project, index) => add(project, usesBeforeList ? `before-${index}` : 'intro', introSpec === project ? legacyIntroDuration : 2)),
    ...add(mainSpec, 'main', 2),
    ...after.flatMap((project, index) => add(project, usesAfterList ? `after-${index}` : 'outro', outroSpec === project ? legacyOutroDuration : 2)),
  ]
  return parseSpec({
    ...mainSpec,
    document: { ...mainSpec.document, duration: cursor },
    zoomEffects, groups: [],
    layers,
    pages: [{ ...(mainSpec.pages?.[0] || {}), layers }],
  })
}

export function configuredProviders(config) {
  return (config?.llm?.pools || []).map((pool, index) => {
    const seen = new Set(), models = []
    for (const item of [pool.model, ...(pool.models || [])]) {
      const id = typeof item === 'string' ? item : item?.id
      if (!id || seen.has(id)) continue
      seen.add(id); models.push({ id, name: typeof item === 'object' && item.name ? item.name : id })
    }
    const id = pool.id || pool.name || `pool-${index + 1}`
    return { id, label: pool.label || pool.name || id, provider: pool.provider || 'unknown', enabled: pool.enabled === true, models }
  })
}

function loadProviders() {
  try { return configuredProviders(JSON.parse(readFileSync(AGENT_CONFIG, 'utf8'))) } catch { return [] }
}

function jsonFromLlm(text) {
  const cleaned = String(text || '').replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim()
  const start = cleaned.indexOf('{'), end = cleaned.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error('A IA não retornou JSON válido')
  return JSON.parse(cleaned.slice(start, end + 1))
}

export async function generateIconSpec({ prompt, seed = '', currentSpec, pool = null, model = null } = {}) {
  if (!String(prompt || '').trim()) throw new Error('prompt é obrigatório')
  const nearby = searchIcons(String(prompt).split(/\s+/).slice(0, 3).join('-'), 20).map(item => item.id)
  const result = await dispatchEvent('llm:call', {
    system: `Você projeta ícones usando exclusivamente o protocolo thinkiac.icon-spec 1.0. Responda somente um objeto JSON, sem markdown. Canvas: shape square|rounded-square|circle|hexagon|badge, radius 0..0.5, safeArea 0..0.35, background solid|transparent com cor #RRGGBB. Layers (máximo 12): iconify {icon,color,scale,x,y,rotation,opacity}, text {value,color,font Ubuntu|Ubuntu Mono|system-ui,weight 300|400|500|700,scale,x,y,rotation,opacity}, shape ou image. Evite texto longo, mantenha contraste e legibilidade em 16px. Protocolo obrigatório: {"protocol":"thinkiac.icon-spec","version":"1.0","canvas":{},"layers":[],"metadata":{}}. Coleções disponíveis: lucide e simple-icons. Sugestões encontradas: ${nearby.join(', ') || 'lucide:rocket, lucide:star, simple-icons:github'}.`,
    prompt: `Pedido: ${String(prompt).slice(0, 1000)}\nSeed: ${String(seed).slice(0, 80)}\nComposição atual opcional: ${currentSpec ? JSON.stringify(normalizeSpec(currentSpec)).slice(0, 5000) : 'nenhuma'}`,
    pool: pool || null,
    model: model || null,
  })
  if (!result?.success) throw new Error(result?.error || 'Falha ao chamar a IA')
  const normalized = normalizeGeneratedSpec(jsonFromLlm(result.text))
  const spec = parseSpec(normalized.spec)
  spec.metadata.prompt = String(prompt).slice(0, 500)
  if (seed) spec.metadata.seed = String(seed).slice(0, 80)
  return { success: true, spec, svg: renderSvg(spec), contrast: contrastReport(spec), replacements: normalized.replacements, model: result.model || null }
}

export function iconBuilderGenerate(data) {
  /**
   * @register_tool icon_builder_generate
   * @description Gera um IconSpec 1.0 editável a partir de uma descrição em linguagem natural.
   * @param {string} prompt - Descrição do ícone desejado
   * @param {string?} seed - Seed reproduzível
   */
  return generateIconSpec(data)
}

export function routerInfo() {
  /** @register_router api/info @method GET */
  const spec = defaultSpec()
  return { success: true, protocol: 'thinkiac.creative-spec', version: '2.1', headerProtocol: CREATIVE_CANVAS_HEADER_PROTOCOL, headerActions: builtinHeaderActions(), templates: Object.values(TEMPLATES), catalog: catalogSummary(), providers: loadProviders(), compositionRenderers: compositionRendererStatus(spec), defaultSpec: spec, defaultSvg: renderSvg(spec), contrast: contrastReport(spec) }
}

export function routerHeaderActions() {
  /** @register_router api/header-actions @method GET */
  return { success: true, protocol: CREATIVE_CANVAS_HEADER_PROTOCOL, actions: builtinHeaderActions() }
}

export function routerFormats() {
  /** @register_router api/formats @method GET */
  return { success: true, protocol: CREATIVE_CANVAS_FORMAT_PROTOCOL, version: '1.0', formats: [] }
}

export async function routerStudioCapabilities() {
  /** @register_router api/studio-capabilities @method GET */
  return { success: true, protocol: 'thinkiac.studio-capability', version: '1.0', capabilities: await studioCapabilities() }
}

export async function routerLayerEditors() {
  /** @register_router api/layer-editors @method GET */
  return { success: true, protocol: LAYER_EDITOR_PROTOCOL, editors: await discoverLayerEditors() }
}

export async function routerSources() {
  /** @register_router api/sources @method GET */
  return { success: true, protocol: CREATIVE_CANVAS_SOURCE_PROTOCOL, version: '1.0', sources: await creativeCanvasSources() }
}

export function creativeCanvasSourceContract() {
  /**
   * @register_tool creative_canvas_source_contract
   * @description Retorna o contrato para uma fonte de áudio aparecer em Adicionar no Creative Canvas.
   */
  return { success: true, protocol: CREATIVE_CANVAS_SOURCE_PROTOCOL, version: '1.0', required: ['id', 'package', 'kind', 'searchEndpoint', 'importEndpoint'], kind: 'audio' }
}

export function creativeCanvasFormatContract() {
  /**
   * @register_tool creative_canvas_format_contract
   * @description Retorna o protocolo de formatos externos que um pacote pode declarar para aparecer em Novo no Creative Canvas.
   */
  return { success: true, protocol: CREATIVE_CANVAS_FORMAT_PROTOCOL, version: '1.0', required: ['id', 'package', 'kind'], optional: ['label', 'description', 'endpoint', 'order', 'capabilities'], browserRegistration: 'window.CreativeCanvasFormats.register(declaration)' }
}

export async function routerTranscript(req) {
  /** @register_router api/transcript @method POST */
  try {
    const spec = parseSpec(req.body?.spec)
    const selectedIds = Array.isArray(req.body?.layerIds) ? new Set(req.body.layerIds) : null
    const layers = selectedIds?.size ? spec.layers.filter(layer => selectedIds.has(layer.id)) : spec.layers
    const transcript = await transcribeLayers(layers, { duration: spec.document.duration })
    return { success: true, transcript }
  } catch (error) { return { success: false, error: String(error?.message || error) } }
}

export function routerIcons(req) {
  /** @register_router api/icons @method GET */
  return { success: true, icons: searchIcons(req.query?.q || '', req.query?.limit || 60).map(item => ({ ...item, ...getIcon(item.id) })) }
}

function serializeProject(row, canonical = false) {
  const spec = parseSpec(row.document)
  if (canonical) {
    delete spec.layers
    delete spec.canvas
  }
  return { id: row.id, name: row.name, templateId: row.templateId, spec, thumbnail: row.thumbnail || '', revision: row.revision || 1, createdAt: row.createdAt, updatedAt: row.updatedAt }
}

const projectDb = () => getProxy('creative-canvas')

async function migrateLegacyProjects() {
  const target = projectDb()
  if (target.project.query({}, { limit: 1 }).length) return
  try {
    const legacy = getProxy('creatice-cabaca').project.query({}, { sort: 'updatedAt ASC', limit: 100 })
    for (const project of legacy) {
      await target.project.push({ id: project.id, name: project.name, templateId: project.templateId, document: project.document, thumbnail: project.thumbnail, revision: project.revision || 1 })
    }
  } catch { /* O pacote anterior pode não ter dados ou já não estar disponível. */ }
}

function serializeProjectSummary(row) {
  const { spec, ...project } = serializeProject(row)
  return { ...project, width: spec.document.width, height: spec.document.height }
}

export async function routerProjects(req) {
  /** @register_router api/projects @method GET */
  try {
    await migrateLegacyProjects()
    const serialize = req?.query?.summary === '1' ? serializeProjectSummary : serializeProject
    return { success: true, projects: projectDb().project.query({}, { sort: 'updatedAt DESC', limit: 100 }).map(row => serialize(row)) }
  }
  catch (error) { return { success: false, error: String(error?.message || error), projects: [] } }
}

export function routerGetProject(req) {
  /** @register_router api/projects/:id @method GET */
  return readProject(req.params?.id, req.query?.canonical === '1')
}

export async function routerCreateProject(req) {
  /** @register_router api/projects @method POST */
  try {
    const spec = parseSpec(req.body?.spec || createFromTemplate(req.body?.templateId || 'icon'))
    const row = await projectDb().project.push({ name: spec.document.name, templateId: spec.metadata.template, document: JSON.stringify(spec), thumbnail: String(req.body?.thumbnail || await projectThumbnail(spec)).slice(0, 500000), revision: 1 })
    return { success: true, project: req.query?.receipt === '1' ? { id: row.id, revision: row.revision || 1 } : serializeProject(row) }
  } catch (error) { return { success: false, error: String(error?.message || error) } }
}

export async function routerUpdateProject(req) {
  /** @register_router api/projects/:id @method PUT */
  try {
    const row = projectDb().project[String(req.params?.id || '')]
    if (!row) return { success: false, error: 'Projeto não encontrado' }
    const spec = parseSpec(req.body?.spec)
    if (req.body?.revision && Number(req.body.revision) !== Number(row.revision)) return { success: false, conflict: true, error: 'O projeto foi alterado em outra sessão' }
    row.name = spec.document.name; row.templateId = spec.metadata.template; row.document = JSON.stringify(spec)
    row.thumbnail = String(req.body?.thumbnail || '').slice(0, 500000); row.revision = Number(row.revision || 1) + 1
    return { success: true, project: req.query?.receipt === '1' ? { id: row.id, revision: row.revision } : serializeProject(row) }
  } catch (error) { return { success: false, error: String(error?.message || error) } }
}

export async function routerDeleteProject(req) {
  /** @register_router api/projects/:id @method DELETE */
  try { await projectDb().project.delete(String(req.params?.id || '')); return { success: true } }
  catch (error) { return { success: false, error: String(error?.message || error) } }
}

function exportProject(id, includeLegacy) {
  if (!isExportProjectId(id)) return null
  const table = projectDb().project
  const [row] = table.query({ id }, { limit: 1 })
  if (!row) return null
  const project = { id: row.id, createdAt: row.createdAt }
  if (!includeLegacy) return project

  // The older layout recorded only a timestamp and a normalized project name.
  // Ignore ambiguous names, including those belonging to deleted projects.
  const stem = exportStem(row.name)
  const words = stem.match(/[a-z0-9]+/g)
  if (!words?.length) return project
  const candidates = table.query({ name: { $like: `%${words.join('%')}%` } }, { includeDeleted: true, limit: 25 })
  const matches = candidates.filter(candidate => exportStem(candidate.name) === stem)
  if (candidates.length < 25 && matches.length === 1 && matches[0].id === id) project.legacyStem = stem
  return project
}

export async function routerProjectExports(req) {
  /** @register_router api/projects/:id/exports @method GET */
  try {
    const project = exportProject(req.params?.id, true)
    if (!project) throw new Error('Projeto não encontrado')
    return { success: true, exports: await listProjectExports(project) }
  } catch (error) { return { success: false, error: error.message } }
}

export async function routerOpenProjectExport(req, res) {
  /** @register_router api/projects/:id/exports/:destination/:scope/:name @method GET @streaming */
  try {
    const project = exportProject(req.params?.id, req.params?.scope === 'legacy')
    const item = project && await findProjectExport(project, req.params)
    if (!item) return res.status(404).end()
    res.setHeader('Cache-Control', 'private, no-store')
    await streamMedia(req, res, item.file, item.mime)
  } catch { if (!res.headersSent) res.status(404).end() }
}

export async function routerDeleteProjectExport(req) {
  /** @register_router api/projects/:id/exports/:destination/:scope/:name @method DELETE */
  try {
    const project = exportProject(req.params?.id, req.params?.scope === 'legacy')
    if (!project || !await deleteProjectExport(project, req.params)) throw new Error('Exportação não encontrada neste projeto')
    return { success: true }
  } catch (error) { return { success: false, error: error.message } }
}

export function routerIcon(req) {
  /** @register_router api/icon @method GET */
  const id = String(req.query?.id || '')
  const icon = getIcon(id)
  if (!icon) return { success: false, error: 'Ícone não encontrado' }
  // `body` is reserved by the Runtime HTTP transport for raw responses.
  // Keep the complete SVG and dimensions in a plain JSON response.
  return { success: true, id, svg: icon.svg, width: icon.width, height: icon.height }
}

export async function routerGenerate(req) {
  /** @register_router api/generate @method POST */
  try { return await generateIconSpec(req.body || {}) } catch (error) { return { success: false, error: String(error?.message || error) } }
}

export async function editCreativeSpecWithAi({ prompt, currentSpec, pool = null, model = null, time = 0 } = {}) {
  const request = String(prompt || '').trim()
  if (!request) throw new Error('Descreva a alteração que deseja fazer')
  const current = parseSpec(currentSpec)
  const context = aiDocumentContext(current)
  const capabilities = await studioCapabilities()
  const duration = current.document.duration || 0
  const last = Math.max(0, duration - 1 / (current.document.fps || 30))
  const times = [...new Set((duration ? [0, Math.max(0, Math.min(last, Number(time) || 0)), last] : [0]).map(value => Math.round(value * 1000) / 1000))]
  const width = Math.max(16, Math.round(480 * Math.min(1, current.document.width / current.document.height)))
  const frames = []
  for (const frameTime of times) {
    const image = await renderFrame(current, frameTime, width)
    frames.push({ time: frameTime, url: `data:image/png;base64,${image.toString('base64')}` })
  }
  const result = await dispatchEvent('llm:call', {
    system: `Você é o editor de IA do Creative Canvas. Responda SOMENTE JSON: {"operations":[...]}. Nunca responda um documento inteiro. Operações permitidas: {action:"canvas",changes}, {action:"document",changes}, {action:"update",id,changes}, {action:"replaceKeyframes",id,keyframes}, {action:"add",layer}, {action:"remove",id}, {action:"move",id,index}. Atualize somente campos pedidos. Preserve ids, type, src, assetId, dimensões, duração, fps e mídias. Não use URL, base64, src ou assetId. Para animação use keyframes ordenados com time, x, y, scale, rotation e opacity. Use uma capacidade externa somente conforme sua declaração.`,
    messages: [{ role: 'user', content: [
      { type: 'text', text: `Pedido de edição: ${request.slice(0, 2000)}\nDocumento canônico: ${JSON.stringify(context.document)}\nMídias: ${JSON.stringify(context.assets)}\nCapacidades declaradas: ${JSON.stringify(capabilities)}\nQuadros da composição, em segundos: ${times.join(', ')}. Avalie a composição visual juntamente com os dados.` },
      ...frames.flatMap(frame => [{ type: 'text', text: `Quadro em ${frame.time}s` }, { type: 'image_url', image_url: { url: frame.url } }]),
    ] }],
    requirements: { requires: { capabilities: ['vision'] } },
    pool: pool || null,
    model: model || null,
  })
  if (!result?.success) throw new Error(result?.error || 'Falha ao chamar a IA')
  return { success: true, ...applyAiOperations(current, parseAiOperations(result.text)), model: result.model || null, frameTimes: times }
}

export async function generateNativeHtml({ prompt, pool = null, model = null } = {}, call = dispatchEvent) {
  const request = String(prompt || '').trim()
  if (!request) throw new Error('Describe the HTML to generate.')
  const result = await call('llm:call', {
    system: 'Create a complete self-contained HTML document for a transparent visual layer in a video editor. Return only HTML, no Markdown. Include CSS and JavaScript inside the document. Use transparent backgrounds unless requested otherwise. Size the content to the viewport. The editor controls the layer timing and transforms. For time-dependent animation optionally expose window.renderFrame(timeSeconds), which must render deterministically at any time. Public HTTPS imports may be used when needed.',
    prompt: request.slice(0, 4000), pool: pool || null, model: model || null,
  })
  if (!result?.success) throw new Error(result?.error || 'Could not generate HTML.')
  const html=String(result.text || '').trim().replace(/^```(?:html)?\s*/i,'').replace(/\s*```$/,'').trim()
  if(!html || html.length>1000000 || !/<[a-z][\s\S]*>/i.test(html))throw new Error('The model did not return a valid HTML document.')
  return {success:true,html,model:result.model||null}
}

export async function routerHtmlStatus() {
  /** @register_router api/html-status @method GET */
  return { success: true, available: await chromiumAvailable() }
}

export async function routerHtmlGenerate(req) {
  /** @register_router api/html-generate @method POST */
  try {
    if (!await chromiumAvailable()) throw new Error('Chromium is unavailable.')
    return await generateNativeHtml(req.body || {})
  }
  catch(error) { return {success:false,error:String(error?.message||error)} }
}

export async function routerPrepareHtmlPreview(req) {
  /** @register_router api/html-preview @method POST */
  try {
    const { document, scene: input, duration, offset } = req.body || {}
    const { document: dimensions, layers: [{ scene }] } = parseSpec({
      document, layers: [{ type: 'scene', scene: input }],
    })
    if (scene?.type !== 'html') throw new Error('Invalid HTML scene.')
    if (!await chromiumAvailable()) throw new Error('Chromium is unavailable.')
    const start = Math.max(0, Math.min(86400, Number(offset) || 0))
    const end = Math.max(scene.duration, Math.min(start + 4800, Number(duration) || 0))
    return { success: true, ...prepareHtmlPreview(scene, dimensions, end, start) }
  } catch (error) { return { success: false, error: error.message } }
}

export async function routerHtmlPreviewStatus(req) {
  /** @register_router api/html-preview/:id/:token @method GET */
  try { return { success: true, ...htmlPreviewStatus(req.params?.id, req.params?.token) } }
  catch (error) { return { success: false, error: error.message } }
}

export async function routerHtmlPreviewAsset(req, res) {
  /** @register_router api/html-preview/:id/:token/:name @method GET @streaming */
  try {
    const { id, token, name } = req.params || {}
    const asset = htmlPreviewAsset(id, token, name)
    res.setHeader('Cache-Control', 'private, max-age=1800, immutable')
    await streamMedia(req, res, asset.path, asset.mime)
  } catch { if (!res.headersSent) res.status(404).end() }
}

export async function routerMotionPreview(req) {
  /** @register_router api/motion-preview @method POST */
  try {
    const { document, spec, scene: inputScene, time } = req.body || {}
    const dimensions = document || spec?.document
    if (!dimensions) throw new Error('HTML preview requires canvas dimensions.')
    const { document: { width, height }, layers: [{ scene }] } = parseSpec({
      protocol: 'thinkiac.creative-spec', version: '2.1',
      document: { width: dimensions.width, height: dimensions.height },
      metadata: { template: 'custom' },
      layers: [{ id: 'preview', type: 'scene', scene: inputScene }],
    })
    if (!scene) throw new Error('Invalid HTML scene. Check the source code and document size.')
    const warnings = []
    let preview = await renderWebScene(scene, width, height, Math.max(0, Number(time) || 0), warnings, true)
    if (scene.engine === 'web-html' && req.body?.crop === true) {
      return { success: true, ...await cropScenePreview(preview), warnings }
    }
    if (Math.max(width, height) > 720) {
      const image = await sharp(Buffer.from(preview.split(',')[1], 'base64'))
        .resize({width:720,height:720,fit:'inside',withoutEnlargement:true}).png().toBuffer()
      preview = `data:image/png;base64,${image.toString('base64')}`
    }
    return { success: true, preview, warnings }
  } catch (error) { return { success: false, error: String(error?.message || error) } }
}

export async function routerAiEdit(req) {
  /** @register_router api/ai-edit @method POST */
  try { return await editCreativeSpecWithAi(req.body || {}) }
  catch (error) { return { success: false, error: String(error?.message || error) } }
}

export async function routerPreview(req) {
  /** @register_router api/preview @method POST */
  try { const spec = parseSpec(req.body?.spec); return { success: true, spec, svg: await renderCompositionSvg(spec, req.body?.time || 0), contrast: contrastReport(spec), compositionRenderers: compositionRendererStatus(spec) } }
  catch (error) { return { success: false, error: String(error?.message || error) } }
}

export function routerVariations(req) {
  /** @register_router api/variations @method POST */
  try {
    const base = parseSpec(req.body?.spec), variants = createVariations(req.body?.seed || base.metadata.seed, req.body?.count || 6, req.body?.query || '')
      .map(variation => { const spec = applyVariation(base, variation); return { spec, svg: renderSvg(spec), contrast: contrastReport(spec) } })
    return { success: true, variants }
  } catch (error) { return { success: false, error: String(error?.message || error) } }
}

export async function routerExport(req) {
  /** @register_router api/export @method POST */
  try {
    let spec = parseSpec(req.body?.spec)
    const beforeProjectIds = Array.isArray(req.body?.beforeProjectIds) ? req.body.beforeProjectIds : []
    const afterProjectIds = Array.isArray(req.body?.afterProjectIds) ? req.body.afterProjectIds : []
    const beforeSpecs = beforeProjectIds.map(projectSpec)
    const afterSpecs = afterProjectIds.map(projectSpec)
    const introSpec = projectSpec(req.body?.introProjectId)
    const outroSpec = projectSpec(req.body?.outroProjectId)
    if (beforeSpecs.some(spec => !spec) || afterSpecs.some(spec => !spec)) throw new Error('Um projeto da sequência não foi encontrado')
    if (req.body?.introProjectId && !introSpec) throw new Error('Projeto de introdução não encontrado')
    if (req.body?.outroProjectId && !outroSpec) throw new Error('Projeto de fim não encontrado')
    spec = composeExportSpec(spec, { beforeSpecs, afterSpecs, introSpec, outroSpec, introDuration: req.body?.introDuration, outroDuration: req.body?.outroDuration })
    const format = req.body?.format || 'zip'
    let buffer, mime, extension
    if (['mp4', 'webm', 'gif'].includes(format)) { buffer = await renderVideo(spec, format, req.body?.size); mime = format === 'gif' ? 'image/gif' : `video/${format}`; extension = format }
    else if (['png', 'webp'].includes(format) && (spec.document.duration || spec.layers.some(l => l.type === 'video'))) { buffer = await renderFrame(spec, req.body?.time, req.body?.size); if (format === 'webp') buffer = await sharp(buffer).webp().toBuffer(); mime = `image/${format}`; extension = format }
    else if (format === 'svg') { buffer = Buffer.from(spec.layers.some(layer=>layer.type==='model3d') ? await renderCompositionSvg(spec, req.body?.time || 0) : renderSvg(spec)); mime = 'image/svg+xml'; extension = 'svg' }
    else if (format === 'png') { buffer = await renderPng(spec, req.body?.size); mime = 'image/png'; extension = 'png' }
    else if (format === 'webp') { buffer = await renderWebp(spec, req.body?.size); mime = 'image/webp'; extension = 'webp' }
    else if (format === 'zip') { buffer = await exportBundle(spec, req.body?.platforms); mime = 'application/zip'; extension = 'zip' }
    else throw new Error('Formato inválido')
    if (!buffer) throw new Error('Formato inválido')
    const name = `${exportStem(spec.metadata.name)}.${extension}`
    const destination = req.body?.destination
    if (destination === 'managed' || destination === 'public') {
      const projectId = exportProject(spec.metadata.projectId)?.id || ''
      const item = await saveExport({ projectId, destination, name, buffer })
      let previewUrl
      if (format === 'gif' && item.public && req.body?.preview === true) {
        try {
          const poster = await sharp(buffer, { pages: 1 }).resize(480, 480, { fit: 'inside', withoutEnlargement: true }).webp().toBuffer()
          previewUrl = `data:image/webp;base64,${poster.toString('base64')}`
        } catch { /* A exportação já foi salva e pode ser baixada sem prévia. */ }
      }
      return { success: true, name: item.name, mime, saved: true, public: item.public, path: item.path, url: item.public ? item.url : null, ...(previewUrl && { previewUrl }) }
    }
    return { success: true, name, mime, base64: buffer.toString('base64') }
  } catch (error) { return { success: false, error: String(error?.message || error) } }
}

export function creativeCanvasList() {
  /**
   * @register_tool creative_canvas_list
   * @description Lista IDs, nomes, formatos e revisões dos projetos do Creative Canvas.
   */
  return routerProjects().then(result => ({ ...result, projects: result.projects.map(({ spec, thumbnail, ...project }) => project) }))
}

export function creativeCanvasGet({ id } = {}) {
  /**
   * @register_tool creative_canvas_get
   * @description Lê o documento editável e a revisão atual de um projeto.
   * @param {string} id - ID do projeto
   */
  return readProject(id)
}

function readProject(id, canonical = false) {
  try {
    const row = projectDb().project[String(id || '')]
    return row ? { success: true, project: serializeProject(row, canonical) } : { success: false, error: 'Projeto não encontrado' }
  } catch (error) { return { success: false, error: error.message } }
}

export function creativeCanvasCreate({ spec } = {}) {
  /**
   * @register_tool creative_canvas_create
   * @description Cria um projeto editável com CreativeSpec. Consulte creative_canvas_contract antes de criar.
   * @param {object} spec - Documento thinkiac.creative-spec com document, canvas e layers
   */
  if (!spec?.document || !Array.isArray(spec.layers || spec.pages?.[0]?.layers)) return { success: false, error: 'Informe document e layers' }
  return routerCreateProject({ body: { spec } })
}

export async function creativeCanvasEdit({ id, revision, operations } = {}) {
  /**
   * @register_tool creative_canvas_edit
   * @description Edita camadas por ID em lote, preservando o restante. Exige a revisão retornada por creative_canvas_get.
   * @param {string} id - ID do projeto
   * @param {number} revision - Revisão esperada
   * @param {array} operations - Operações add {layer}, update {id,changes}, remove {id}, move {id,index}; índice 0 é o fundo
   */
  try {
    const result = creativeCanvasGet({ id })
    if (!result.success) return result
    if (!Number.isInteger(revision) || revision !== result.project.revision) return { success: false, conflict: true, error: 'Leia a revisão atual antes de editar' }
    const spec = editLayers(result.project.spec, operations)
    return routerUpdateProject({ params: { id }, body: { spec, revision, thumbnail: await projectThumbnail(spec) } })
  } catch (error) { return { success: false, error: error.message } }
}

export function creativeCanvasPreview({ spec } = {}) {
  /**
   * @register_tool creative_canvas_preview
   * @description Valida e renderiza um CreativeSpec como SVG sem salvar, retornando também contraste.
   * @param {object} spec - Documento CreativeSpec
   */
  return routerPreview({ body: { spec } })
}

export async function creativeCanvasAnalyzeModel3dScene({ id, variant = null, comparisonReportId = null, label } = {}) {
  /**
   * @register_tool creative_canvas_analyze_model3d_scene
   * @description Analisa assets, referências e poses temporais de model3d-scene; salva relatório e prévias privados. Não altera o projeto.
   * @param {string} id - ID persistido do projeto Creative Canvas
   * @param {object?} variant - Experimento isolado {assetId, transform, origin}; não persiste no projeto
   * @param {string?} comparisonReportId - ID do relatório de base para comparação por tempo
   * @param {string?} label - Rótulo desta execução
   */
  try {
    const [{ analyzeModel3dScene }, maker] = await Promise.all([
      import('./lib/model3d-scene-analysis.js?sceneAnalysis=v9'), import('../3d-maker/index.js'),
    ])
    const project = creativeCanvasGet({ id })
    if (!project.success) return project
    const revision = project.project.revision
    return await analyzeModel3dScene({ projectId:id, revision, spec:project.project.spec, exportModel:maker.threeDExportModel, variant, comparisonReportId, label:label||'Apollo atual' })
  } catch(error) { return { success:false, error:String(error?.message||error) } }
}

export function creativeCanvasIcons({ query = '', limit = 30 } = {}) {
  /**
   * @register_tool creative_canvas_icons
   * @description Busca IDs reais de ícones Lucide e Simple Icons disponíveis no Creative Canvas.
   * @param {string?} query - Termo de busca
   * @param {number?} limit - Quantidade máxima de resultados
   */
  return { success: true, icons: searchIcons(query, Math.max(1, Math.min(60, Number(limit) || 30))) }
}

export function creativeCanvasExport({ id, format = 'png', time = 0, size } = {}) {
  /**
   * @register_tool creative_canvas_export
   * @description Exporta um projeto para a pasta gerenciada uploads/creative-canvas/exportados, sem download de navegador.
   * @param {string} id - ID do projeto
   * @param {string?} format - png, webp, svg, zip, mp4, webm ou gif
   * @param {number?} time - Frame em segundos para PNG, WebP ou SVG; formatos de sequência ignoram este campo
   * @param {number?} size - Largura de saída em pixels
   */
  if (!['png', 'webp', 'svg', 'zip', 'mp4', 'webm', 'gif'].includes(format)) return { success: false, error: 'Formato inválido' }
  if (!Number.isFinite(Number(time)) || Number(time) < 0) return { success: false, error: 'Parâmetro time deve ser um número finito maior ou igual a 0 segundos' }
  if (size !== undefined && (!Number.isFinite(Number(size)) || Number(size) < 16 || Number(size) > 2048)) return { success: false, error: 'Parâmetro size deve estar entre 16 e 2048 pixels' }
  if (!['png', 'webp', 'svg'].includes(format) && Number(time) !== 0) return { success: false, error: 'Parâmetro time só é suportado nos formatos png, webp e svg' }
  const result = creativeCanvasGet({ id })
  if (!result.success) return result
  if (['png', 'webp', 'svg'].includes(format)) {
    try { validateFrameExportOptions({ time, size, duration: result.project.spec.document.duration }) }
    catch (error) { return { success: false, error: error.message } }
  }
  const spec = result.project.spec
  spec.metadata.projectId = result.project.id
  return routerExport({ body: { spec, size: size ?? spec.document.width, format, time: Number(time), destination: 'managed' } })
}

export function validateFrameExportOptions({ time = 0, size, duration = 0 } = {}) {
  const seconds = Number(time)
  if (!Number.isFinite(seconds) || seconds < 0) throw new Error('Parâmetro time deve ser um número finito maior ou igual a 0 segundos')
  if (size !== undefined && (!Number.isFinite(Number(size)) || Number(size) < 16 || Number(size) > 2048)) throw new Error('Parâmetro size deve estar entre 16 e 2048 pixels')
  if (seconds > Number(duration || 0)) throw new Error(`Parâmetro time (${seconds} s) excede a duração do projeto (${Number(duration || 0)} s)`)
  return { time: seconds, ...(size === undefined ? {} : { size: Number(size) }) }
}

export function creativeCanvasContract() {
  /**
   * @register_tool creative_canvas_contract
   * @description Retorna o guia de autoria, unidades, exemplo e ferramentas do Creative Canvas.
   */
  return { success: true, guide: readFileSync(new URL('./AGENT.md', import.meta.url), 'utf8'), templates: Object.values(TEMPLATES), example: createFromTemplate('story', { name: 'Abertura', layers: [{ id: 'title', type: 'text', value: 'Assista Shorts do YouTube\ndireto no seu Instagram', x: .5, y: .5, textWidth: .8, fontSize: 72, textAlign: 'center', color: '#ffffff' }] }) }
}

async function projectThumbnail(spec) { return `data:image/png;base64,${(await renderPng(spec, 360)).toString('base64')}` }

export async function routerImportMedia(req) {
  /** @register_router api/media @method POST */
  try { return { success: true, asset: await importMedia(req.body) } }
  catch (error) { return { success: false, error: error.message } }
}
export async function creativeCanvasImportMedia(args) {
  /**
   * @register_tool creative_canvas_import_media
   * @description Importa vídeo ou áudio local em base64 e retorna asset para adicionar ao projeto.
   * @param {string} name - Nome da mídia
   * @param {string} base64 - Conteúdo base64 de até 36 MB
   */
  return routerImportMedia({ body: args })
}
export async function routerMedia(req, res) {
  /** @register_router api/media/:id @method GET @streaming */
  try {
    const asset = await readMedia(req.params?.id)
    await streamMedia(req, res, mediaPath(asset.id), asset.mime)
  } catch { if (!res.headersSent) res.status(404).end() }
}

export async function routerSeparateAudio(req) {
  /** @register_router api/media/separate-audio @method POST */
  try { return { success: true, asset: await separateVideoAudio(req.body) } }
  catch (error) { return { success: false, error: error.message } }
}

async function streamMedia(req, res, path, mime) {
  const info = await stat(path)
  const range = req.headers?.range
  let start = 0, end = info.size - 1
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range)
    if (!match || (!match[1] && !match[2])) { res.status(416).end(); return }
    if (match[1]) { start = Number(match[1]); if (match[2]) end = Math.min(end, Number(match[2])) }
    else start = Math.max(0, info.size - Number(match[2]))
    if (start > end || start >= info.size) { res.status(416).setHeader('Content-Range', `bytes */${info.size}`); res.end(); return }
    res.status(206).setHeader('Content-Range', `bytes ${start}-${end}/${info.size}`)
  }
  res.setHeader('Content-Type', mime); res.setHeader('Accept-Ranges', 'bytes'); res.setHeader('Content-Length', end - start + 1)
  return await new Promise((resolve, reject) => { const stream = createReadStream(path, { start, end }); stream.on('error', reject); stream.on('end', resolve); res.on('close', () => { stream.destroy(); resolve() }); stream.pipe(res) })
}
export async function routerFrame(req) {
  /** @register_router api/frame @method POST */
  try { return { success: true, src: `data:image/png;base64,${(await renderFrame(req.body?.spec, req.body?.time, req.body?.size || 540)).toString('base64')}` } }
  catch (error) { return { success: false, error: error.message } }
}

// Revision snapshots keep Canvas documents portable and immune to later edits.
export async function routerModel3dCatalog() {
  /** @register_router api/models3d @method GET */
  try {
    const { ProjectStore } = await import('../3d-maker/lib/store.js')
    const store = new ProjectStore(new URL('../3d-maker/data/', import.meta.url).pathname)
    return { success: true, models: store.list().map(project => ({id:project.id,name:project.name,revision:project.versions.length,sourceId:project.document.id,sourceSha256:createHash('sha256').update(JSON.stringify(project.document)).digest('hex')})) }
  } catch(error) { return {success:false,error:String(error.message)} }
}

export async function routerResolveModel3dPublication(req) {
  /** @register_router api/models3d/resolve @method POST */
  try {
    const [{ ProjectStore }, maker, { resolveModelPublication }] = await Promise.all([
      import('../3d-maker/lib/store.js'), import('../3d-maker/index.js'), import('./lib/model-publication.js'),
    ])
    const store = new ProjectStore(new URL('../3d-maker/data/', import.meta.url).pathname)
    const result = await resolveModelPublication({
      projectStore: store,
      exportModel: maker.threeDExportModel,
      projectId: req.body?.projectId,
      sourceId: req.body?.sourceId,
      revision: Number(req.body?.revision),
    })
    result.publication.glbAssetId = await storeVerifiedGlb(result.glbBytes, result.publication)
    delete result.glbBytes
    return { success: true, model: result }
  } catch(error) { return { success:false, error:String(error.message || error) } }
}

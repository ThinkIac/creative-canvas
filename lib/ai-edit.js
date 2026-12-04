import { editLayers } from './edit.js'
import { parseSpec } from './protocol.js'

const DATA_URL = /^data:[^,]+,.*$/is
const PROTECTED = new Set(['src', 'assetId', 'id', 'type'])
const clone = value => JSON.parse(JSON.stringify(value))

export function aiDocumentContext(input) {
  const spec = parseSpec(input)
  const assets = spec.layers.filter(layer => layer.src || layer.assetId).map(layer => ({ id: layer.assetId || `embedded:${layer.id}`, layerId: layer.id, type: layer.type, name: layer.value || layer.id, reference: layer.assetId ? 'managed-media' : 'embedded-image' }))
  const document = clone(spec)
  for (const layer of document.pages[0].layers) if (layer.src && DATA_URL.test(layer.src)) { delete layer.src; layer.mediaReference = layer.assetId || `embedded:${layer.id}` }
  delete document.layers; delete document.canvas
  return { document, assets }
}

export function parseAiOperations(text) {
  const clean = String(text || '').replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim()
  const start = clean.indexOf('{'), end = clean.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error('A IA não retornou um objeto JSON')
  const output = JSON.parse(clean.slice(start, end + 1))
  if (!Array.isArray(output.operations)) throw new Error('A resposta da IA não contém operations')
  return output.operations
}

function rejectMedia(value) {
  if (!value || typeof value !== 'object') return
  for (const [key, child] of Object.entries(value)) { if (key === 'src' || (key === 'assetId' && child)) throw new Error('A IA não pode substituir mídia'); rejectMedia(child) }
}

function validate(op, spec) {
  if (!op || typeof op !== 'object' || typeof op.action !== 'string') throw new Error('Operação de IA inválida')
  if (op.action === 'replaceKeyframes') op = { action: 'update', id: op.id, changes: { keyframes: op.keyframes } }
  if (op.action === 'update') {
    if (!op.id || !spec.layers.some(layer => layer.id === op.id)) throw new Error(`Camada não encontrada: ${op.id || '(sem id)'}`)
    if (!op.changes || typeof op.changes !== 'object' || Object.keys(op.changes).some(key => PROTECTED.has(key))) throw new Error('A IA deve preservar id, tipo e mídia da camada')
    rejectMedia(op.changes)
  } else if (op.action === 'add') {
    rejectMedia(op.layer)
  } else if (op.action === 'canvas') {
    if (!op.changes || typeof op.changes !== 'object') throw new Error('Alteração de canvas inválida')
  } else if (!['remove', 'move', 'document'].includes(op.action)) throw new Error(`Operação não suportada: ${op.action}`)
  return op
}

export function applyAiOperations(input, operations) {
  const spec = parseSpec(input)
  if (!Array.isArray(operations) || operations.length < 1 || operations.length > 100) throw new Error('A IA deve retornar entre 1 e 100 operações')
  const valid = operations.map(op => validate(op, spec))
  const canvas = valid.filter(op => op.action === 'canvas')
  for (const op of canvas) spec.pages[0].canvas = { ...spec.pages[0].canvas, ...op.changes, background: { ...spec.pages[0].canvas.background, ...(op.changes.background || {}) } }
  const layerOps = valid.filter(op => op.action !== 'canvas')
  const canonical = { ...spec, pages: [{ ...spec.pages[0], layers: spec.layers }], canvas: spec.pages[0].canvas, layers: spec.layers }
  const next = layerOps.length ? editLayers(canonical, layerOps) : parseSpec(canonical)
  return { spec: next, operations: valid, summary: valid.map(op => op.action === 'update' ? `Atualizada: ${op.id}` : op.action === 'canvas' ? 'Canvas atualizado' : `${op.action}: ${op.id || op.layer?.id || 'documento'}`) }
}

// Compare only properties touched by the proposed operations so unrelated edits
// can be carried forward without allowing an overlapping change to be lost.
export function reconcileAiOperations(baseInput, currentInput, operations) {
  const base = parseSpec(baseInput)
  const current = parseSpec(currentInput)
  const conflicts = []
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
  const checkChanges = (before, now, changes, path, mergeKeys = []) => {
    for (const [key, proposed] of Object.entries(changes || {})) {
      const oldValue = before?.[key], newValue = now?.[key]
      const name = `${path}.${key}`
      if (mergeKeys.includes(key) && proposed && typeof proposed === 'object' && !Array.isArray(proposed)) {
        checkChanges(oldValue, newValue, proposed, name)
      } else if (!same(oldValue, newValue) && !same(newValue, proposed)) conflicts.push(name)
    }
  }
  for (const operation of operations) {
    const before = base.layers.find(layer => layer.id === operation.id)
    const now = current.layers.find(layer => layer.id === operation.id)
    if (operation.action === 'update' || operation.action === 'replaceKeyframes') {
      if (!before || !now || before.type !== now.type) conflicts.push(`layer ${operation.id}`)
      else checkChanges(before, now, operation.action === 'replaceKeyframes' ? { keyframes: operation.keyframes } : operation.changes, `layer ${operation.id}`, ['stroke', 'crop', 'animation', 'timing'])
    } else if (operation.action === 'remove') {
      if (!before || !now || !same(before, now)) conflicts.push(`layer ${operation.id}`)
    } else if (operation.action === 'add') {
      if (current.layers.some(layer => layer.id === operation.layer?.id)) conflicts.push(`layer ${operation.layer?.id}`)
    } else if (operation.action === 'move') {
      if (!same(base.layers.map(layer => layer.id), current.layers.map(layer => layer.id))) conflicts.push('layer order')
    } else if (operation.action === 'document') {
      checkChanges(base.document, current.document, operation.changes, 'document')
    } else if (operation.action === 'canvas') {
      checkChanges(base.canvas, current.canvas, operation.changes, 'canvas', ['background'])
    }
  }
  if (conflicts.length) return { conflicts: [...new Set(conflicts)] }
  return { conflicts: [], ...applyAiOperations(current, operations) }
}

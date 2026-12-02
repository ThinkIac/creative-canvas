import test from 'node:test'
import assert from 'node:assert/strict'
import { createFromTemplate } from '../lib/protocol.js'
import { aiDocumentContext, applyAiOperations } from '../lib/ai-edit.js'

test('contexto da IA não envia base64', () => {
  const spec = createFromTemplate('post', { layers: [{ id: 'photo', type: 'image', src: 'data:image/png;base64,AAAA' }] })
  const context = aiDocumentContext(spec)
  assert.equal(context.document.pages[0].layers[0].src, undefined)
  assert.equal(context.document.pages[0].layers[0].mediaReference, 'embedded:photo')
})

test('operações preservam mídia e camadas não editadas', () => {
  const source = createFromTemplate('story', { layers: [{ id: 'photo', type: 'image', src: 'data:image/png;base64,AAAA' }, { id: 'title', type: 'text', value: 'Antes' }] })
  const result = applyAiOperations(source, [{ action: 'update', id: 'title', changes: { value: 'Depois', opacity: .7 } }, { action: 'replaceKeyframes', id: 'title', keyframes: [{ time: 1, x: .5, y: .1, scale: .4, rotation: 0, opacity: 0 }] }])
  assert.equal(result.spec.layers.find(layer => layer.id === 'photo').src, 'data:image/png;base64,AAAA')
  assert.equal(result.spec.layers.find(layer => layer.id === 'title').value, 'Depois')
  assert.equal(result.spec.layers.find(layer => layer.id === 'title').keyframes[0].time, 1)
})

test('tentativa de trocar mídia falha sem resultado parcial', () => {
  const source = createFromTemplate('post', { layers: [{ id: 'photo', type: 'image', src: 'data:image/png;base64,AAAA' }] })
  assert.throws(() => applyAiOperations(source, [{ action: 'update', id: 'photo', changes: { src: 'data:image/png;base64,BBBB' } }]), /preservar id, tipo e mídia/)
})

test('aceita edições extensas com até 100 operações', () => {
  const layers = Array.from({ length: 41 }, (_, index) => ({ id: `layer-${index}`, type: 'shape', shape: 'circle' }))
  const source = createFromTemplate('post', { layers })
  const operations = layers.map((layer, index) => ({ action: 'update', id: layer.id, changes: { opacity: index / 100 } }))
  const result = applyAiOperations(source, operations)
  assert.equal(result.operations.length, 41)
  assert.equal(result.spec.layers.at(-1).opacity, .4)
})

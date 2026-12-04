import test from 'node:test'
import assert from 'node:assert/strict'
import { createFromTemplate } from '../lib/protocol.js'
import { aiDocumentContext, applyAiOperations, reconcileAiOperations } from '../lib/ai-edit.js'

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


test('reconcilia alterações independentes e detecta conflitos na mesma propriedade', () => {
  const base = createFromTemplate('post', { layers: [{ id: 'title', type: 'text', value: 'Before', color: '#111111' }] })
  const operations = [{ action: 'update', id: 'title', changes: { value: 'After' } }]
  const current = applyAiOperations(base, [{ action: 'update', id: 'title', changes: { color: '#ff0000' } }]).spec
  const merged = reconcileAiOperations(base, current, operations)
  assert.deepEqual(merged.conflicts, [])
  assert.equal(merged.spec.layers[0].value, 'After')
  assert.equal(merged.spec.layers[0].color, '#ff0000')
  const changed = applyAiOperations(base, [{ action: 'update', id: 'title', changes: { value: 'Another edit' } }]).spec
  assert.deepEqual(reconcileAiOperations(base, changed, operations).conflicts, ['layer title.value'])
})

test('detecta remoção de camada alterada e conflitos de ordem', () => {
  const base = createFromTemplate('post', { layers: [{ id: 'a', type: 'shape' }, { id: 'b', type: 'shape' }] })
  const changed = applyAiOperations(base, [{ action: 'update', id: 'a', changes: { opacity: .5 } }]).spec
  assert.deepEqual(reconcileAiOperations(base, changed, [{ action: 'remove', id: 'a' }]).conflicts, ['layer a'])
  const reordered = applyAiOperations(base, [{ action: 'move', id: 'a', index: 1 }]).spec
  assert.deepEqual(reconcileAiOperations(base, reordered, [{ action: 'move', id: 'b', index: 0 }]).conflicts, ['layer order'])
})

test('edição com IA envia quadros reais ao modelo de visão', async () => {
  const { on } = await import('logos')
  const { editCreativeSpecWithAi } = await import('../index.js')
  let request
  const unsubscribe = on('llm:call', payload => {
    request = payload
    return { success: true, model: 'vision-test', text: JSON.stringify({ operations: [{ action: 'update', id: 'title', changes: { value: 'After' } }] }) }
  })
  try {
    const source = createFromTemplate('post', { layers: [{ id: 'title', type: 'text', value: 'Before' }] })
    source.document.duration = 3
    source.timeline.duration = 3
    const result = await editCreativeSpecWithAi({ prompt: 'Update the title', currentSpec: source, time: 1, pool: 'test-pool', model: 'vision-test' })
    assert.equal(result.model, 'vision-test')
    assert.equal(result.spec.layers[0].value, 'After')
    assert.deepEqual(result.frameTimes, [0, 1, 2.967])
    assert.equal(request.pool, 'test-pool')
    assert.deepEqual(request.requirements, { requires: { capabilities: ['vision'] } })
    const images = request.messages[0].content.filter(block => block.type === 'image_url')
    assert.equal(images.length, 3)
    assert.ok(images.every(image => image.image_url.url.startsWith('data:image/png;base64,')))
  } finally {
    unsubscribe()
  }
})

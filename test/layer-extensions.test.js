import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { normalizeLayerExtensions } from '../lib/layer-extensions.js'

test('preserves isolated extension data and rejects invalid entries', () => {
  const original = { 'canvas-threejs': { scene: { objects: [{ id: 'box' }] } }, '../unsafe': { test: true }, huge: { text: 'x'.repeat(100001) } }
  const result = normalizeLayerExtensions(original)
  assert.deepEqual(result, { 'canvas-threejs': { scene: { objects: [{ id: 'box' }] } } })
  original['canvas-threejs'].scene.objects[0].id = 'changed'
  assert.equal(result['canvas-threejs'].scene.objects[0].id, 'box')
})

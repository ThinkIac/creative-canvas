import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeGeneratedSpec, createVariations } from '../lib/generation.js'

test('fluxo de IA nunca deixa um ícone inexistente invisível', () => {
  const result = normalizeGeneratedSpec({ protocol: 'thinkiac.icon-spec', version: '1.0', canvas: {}, layers: [{ type: 'iconify', icon: 'lucide:invented-by-ai' }], metadata: {} })
  assert.equal(result.spec.layers[0].icon, 'lucide:shapes')
  assert.equal(result.replacements.length, 1)
})

test('surpresa e lote são reproduzíveis pela seed', () => {
  assert.deepEqual(createVariations('same-seed', 3), createVariations('same-seed', 3))
  assert.notDeepEqual(createVariations('same-seed', 1), createVariations('other-seed', 1))
})

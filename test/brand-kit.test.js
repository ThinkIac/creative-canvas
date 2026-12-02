import test from 'node:test'
import assert from 'node:assert/strict'
import { applyBrandKit, defaultBrandKit, normalizeBrandKit } from '../lib/brand-kit.js'
import { normalizeSpec, parseSpec } from '../lib/protocol.js'
import { normalizeGeneratedSpec } from '../lib/generation.js'

test('normalizes brand kit and removes unsafe logo values', () => {
  const kit = normalizeBrandKit({ name: '<Acme>', colors: [{ value: '#ABCDEF' }], logos: { primary: '/tmp/logo.png' }, fonts: { heading: 'Comic Sans' } })
  assert.equal(kit.name, 'Acme')
  assert.equal(kit.colors[0].value, '#abcdef')
  assert.equal(kit.logos.primary, '')
  assert.equal(kit.fonts.heading, 'Ubuntu')
})

test('brand kit survives the document protocol', () => {
  const spec = parseSpec({ protocol: 'thinkiac.creative-spec', version: '2.0', document: { width: 1080, height: 1080 }, metadata: { brandKit: defaultBrandKit() }, layers: [] })
  assert.equal(spec.metadata.brandKit.colors[0].value, '#111111')
})

test('applies brand without mutating the source document', () => {
  const source = normalizeSpec({ layers: [{ id: 'copy', type: 'text', value: 'Olá', color: '#123456' }] })
  const branded = applyBrandKit(source, defaultBrandKit())
  assert.equal(source.layers[0].color, '#123456')
  assert.equal(branded.layers[0].font, 'Ubuntu')
  assert.equal(branded.canvas.background.color, '#ffffff')
})

test('strict brand constrains generated colors and fonts', () => {
  const kit = { ...defaultBrandKit(), strict: true }
  const { spec } = normalizeGeneratedSpec({ metadata: { brandKit: kit }, layers: [{ id: 'shape', type: 'shape', color: '#00ff00' }, { id: 'copy', type: 'text', color: '#ff00ff', font: 'system-ui' }] })
  assert.equal(spec.layers[0].color, '#111111')
  assert.equal(spec.layers[1].color, '#4a4a4a')
  assert.equal(spec.layers[1].font, 'Ubuntu')
})

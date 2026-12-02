import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeSpec } from '../lib/protocol.js'
import { layerAtTime } from '../lib/time.js'

const source = { document: { duration: 4 }, layers: [{ id: 'a', type: 'shape', x: .1, y: .5, scale: .5, opacity: 1, timing: { duration: 4 }, animation: { enter: 'rise', enterDuration: 1, ease: 'outQuad', continuous: 'float', period: 2, intensity: 1 }, keyframes: [{ time: 0, x: .1 }, { time: 2, x: .9, ease: 'outQuad' }] }] }
test('protocolo preserva animações e avalia curvas do Anime.js em tempo explícito', () => {
  const layer = normalizeSpec(source).layers[0]
  assert.equal(layer.animation.continuous, 'float')
  assert.equal(layer.keyframes[1].ease, 'outQuad')
  const frame = layerAtTime(layer, 1, 4)
  assert.ok(Math.abs(frame.x - .7) < 1e-10)
  assert.equal(frame.opacity, 1)
  assert.deepEqual(layerAtTime(layer, 1, 4), frame)
  assert.ok(layerAtTime(layer, .25, 4).y > .5)
})
test('campos desconhecidos são limitados e projetos antigos mantêm interpolação linear', () => {
  const old = normalizeSpec({ document: { duration: 4 }, layers: [{ ...source.layers[0], animation: { ease: 'invalid', continuous: 'invalid' }, keyframes: [{ time: 0, x: .1 }, { time: 2, x: .9 }] }] }).layers[0]
  assert.equal(old.animation.ease, 'linear')
  assert.equal(old.animation.continuous, 'none')
  assert.equal(layerAtTime(old, 1, 4).x, .5)
})

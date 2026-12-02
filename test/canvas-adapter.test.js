import test from 'node:test'
import assert from 'node:assert/strict'
import { fabricObjectToLayer, layerToFabricOptions } from '../lib/canvas-adapter.js'

test('converte camada para coordenadas reais do canvas', () => {
  const options = layerToFabricOptions({ id: 'r1', type: 'shape', shape: 'rounded-square', x: .25, y: .5, scale: .2, radius: .3, color: '#112233', rotation: 15, opacity: .8 }, 1000, 500)
  assert.deepEqual({ left: options.left, top: options.top, width: options.width, height: options.height }, { left: 250, top: 250, width: 200, height: 100 })
  assert.equal(options.rx, 30)
})

test('round-trip preserva identidade e geometria', () => {
  const layer = fabricObjectToLayer({ data: { id: 'a', type: 'shape', shape: 'rounded-square' }, left: 300, top: 200, width: 200, height: 100, scaleX: 1.5, scaleY: 2, angle: 30, opacity: .6, fill: '#abcdef', rx: 24, stroke: '#123456', strokeWidth: 4 }, 1200, 800)
  assert.equal(layer.id, 'a')
  assert.equal(layer.x, .25)
  assert.equal(layer.y, .25)
  assert.equal(layer.rotation, 30)
  assert.equal(layer.color, '#abcdef')
})

test('preserva o protocolo Motion Canvas em uma prévia de composição', () => {
  const source = { id: 'motion-1', type: 'composition', renderer: 'motion-canvas', composition: { scene: { protocol: 'thinkiac.motion-canvas' } }, x: .5, y: .5, scale: .7, rotation: 0, opacity: 1 }
  const layer = fabricObjectToLayer({ data: { compositionPreview: true, compositionLayer: source }, left: 600, top: 400, scaleX: 1, scaleY: 1, angle: 0, opacity: 1 }, 1200, 800)
  assert.deepEqual(layer, source)
})

test('preserva a cena web-2d em uma prévia de cena', () => {
  const source = { id: 'ada-1', type: 'scene', scene: { protocol: 'thinkiac.scene', engine: 'web-2d' }, x: .5, y: .5, scale: 1, rotation: 0, opacity: 1 }
  const layer = fabricObjectToLayer({ data: { scenePreview: true, sceneLayer: source }, left: 600, top: 400, scaleX: 1, scaleY: 1, angle: 0, opacity: 1 }, 1200, 800)
  assert.deepEqual(layer, source)
})

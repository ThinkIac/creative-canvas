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

test('redimensionar um lado do retângulo preserva as duas medidas ao recarregar', () => {
  const width = 360, height = 640
  for (const shape of ['square', 'rounded-square']) {
    const original = { id: 'card', type: 'shape', shape, scale: .25, radius: .2, width: .5, height: .5 }
    const object = { ...layerToFabricOptions(original, width, height), scaleX: 2, scaleY: .5 }
    const saved = fabricObjectToLayer(object, width, height)
    const reloaded = layerToFabricOptions(saved, width, height)
    assert.equal(reloaded.width, 180)
    assert.equal(reloaded.height, 80)
    assert.equal(reloaded.rx, 16)
    assert.equal(saved.shape, shape)
  }
})

test('editar uma imagem recortada mantém a escala relativa ao quadro de referência', () => {
  const crop = { sourceWidth: 80, sourceHeight: 40, left: .25, reference: {} }
  const object = { data: { id: 'photo', type: 'image', crop }, left: 80, top: 50,
    width: 60, height: 40, scaleX: .8, scaleY: .8 }
  const result = fabricObjectToLayer(object, 160, 100)
  assert.equal(result.scale, .4)
  assert.equal(result.x, .5)
  assert.equal(result.y, .5)
  assert.deepEqual(result.crop, crop)
})

test('preserva o protocolo Motion Canvas em uma prévia de composição', () => {
  const source = { id: 'motion-1', type: 'composition', renderer: 'motion-canvas', composition: { scene: { protocol: 'thinkiac.motion-canvas' } }, x: .5, y: .5, scale: .7, rotation: 0, opacity: 1 }
  const layer = fabricObjectToLayer({ data: { compositionPreview: true, compositionLayer: source }, left: 600, top: 400, scaleX: 1, scaleY: 1, angle: 0, opacity: 1 }, 1200, 800)
  assert.deepEqual(layer, source)
})

test('preserva a cena web-2d em uma prévia de cena', () => {
  const source = { id: 'ada-1', type: 'scene', scene: { protocol: 'thinkiac.scene', engine: 'web-2d' }, x: .5, y: .5, scale: 1, rotation: 0, opacity: 1 }
  const layer = fabricObjectToLayer({ data: { scenePreview: true, sceneLayer: source }, left: 600, top: 400, width: 1200, height: 800, scaleX: 2, scaleY: 2, angle: 0, opacity: 1 }, 1200, 800)
  assert.deepEqual(layer, source)
})

test('editing a layer outside zoom saves its screen position and scale', () => {
  const layer = fabricObjectToLayer({
    data:{id:'label',type:'text',ignoreZoom:true,scale:.5},
    text:'Caption',left:42,top:28,width:40,height:20,fontSize:18,
    scaleX:.5,scaleY:.5,zoomCompensation:[2,0,0,2,-24,10],
  }, 100, 100)
  assert.equal(layer.ignoreZoom,true)
  assert.equal(layer.x,.6)
  assert.equal(layer.y,.66)
  assert.equal(layer.fontSize,18)
  assert.equal(layer.textWidth,.4)
})

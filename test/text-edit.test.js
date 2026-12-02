import test from 'node:test'
import assert from 'node:assert/strict'
import { createFromTemplate, parseSpec } from '../lib/protocol.js'
import { textOptions, layerToFabricOptions, fabricObjectToLayer } from '../lib/canvas-adapter.js'
import { editLayers } from '../lib/edit.js'
import { renderSvg, renderPng } from '../lib/render.js'
import { creativeCanvasContract, creativeCanvasEdit } from '../index.js'
const make = () => createFromTemplate('story', { layers: [{ id: 'title', type: 'text', value: 'Primeira linha\nSegunda linha', textAlign: 'right', textWidth: .8, fontSize: 72, lineHeight: 1.3 }] })

// The adapter only consumes the public Fabric object fields below.  Using this
// small equivalent keeps the round-trip test deterministic in Node, where
// fabric/node otherwise requires an optional native Canvas 2D implementation.
function textObject(layer, width, height, documentWidth) {
  const options = { ...layerToFabricOptions(layer, width, height), ...textOptions(layer, width, height, documentWidth) }
  return {
    ...options,
    type: 'textbox', text: layer.value, scaleX: 1, scaleY: 1,
    fontFamily: options.fontFamily, fontWeight: options.fontWeight,
    fontSize: options.fontSize, textAlign: options.textAlign,
    lineHeight: options.lineHeight, charSpacing: options.charSpacing,
  }
}

test('texto preserva tamanho, alinhamento e quebras no round-trip', () => {
  const spec = make(); let layer = spec.layers[0]
  for (let n = 0; n < 5; n++) {
    const object = textObject(layer, 270, 480, 1080)
    assert.equal(object.fontSize, 18)
    const layers = [fabricObjectToLayer(object, 270, 480, 1080)]
    layer = parseSpec({ ...spec, layers, pages: [{ ...spec.pages[0], layers }] }).layers[0]
    assert.equal(layer.fontSize, 72); assert.equal(layer.textWidth, .8)
    assert.equal(layer.textAlign, 'right'); assert.equal(layer.value, spec.layers[0].value)
  }
})
test('alinhamentos renderizam texto multilinha e PNG', async () => {
  for (const textAlign of ['left', 'center', 'right', 'justify']) {
    const spec = make(); spec.layers[0].textAlign = textAlign
    const svg = renderSvg(spec)
    assert.match(svg.replace(/<[^>]+>/g, ''), /Primeira linha/); assert.match(svg.replace(/<[^>]+>/g, ''), /Segunda linha/)
    assert.ok((svg.match(/<tspan/g) || []).length >= 2)
    assert.equal((await renderPng(spec, 108)).subarray(1, 4).toString(), 'PNG')
  }
})
test('lote preserva camadas e rejeita erros sem alterar original', () => {
  const spec = make(), original = JSON.stringify(spec)
  const edited = editLayers(spec, [{ action: 'add', layer: { id: 'bg', type: 'shape' } }, { action: 'move', id: 'bg', index: 0 }, { action: 'update', id: 'title', changes: { textAlign: 'justify' } }])
  assert.deepEqual(edited.layers.map(x => x.id), ['bg', 'title'])
  assert.equal(edited.layers[1].fontSize, 72); assert.equal(edited.layers[1].textAlign, 'justify')
  assert.equal(editLayers(edited, [{ action: 'remove', id: 'bg' }]).layers.length, 1)
  assert.throws(() => editLayers(spec, [{ action: 'remove', id: 'missing' }]))
  assert.throws(() => editLayers(spec, [{ action: 'add', layer: spec.layers[0] }]))
  assert.equal(JSON.stringify(spec), original)
})
test('contrato disponível e projeto ausente falha explicitamente', async () => {
  assert.match(creativeCanvasContract().guide, /textAlign/)
  assert.equal((await creativeCanvasEdit({ id: 'missing', revision: 1, operations: [] })).success, false)
})

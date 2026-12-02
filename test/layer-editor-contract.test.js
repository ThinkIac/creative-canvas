import { test } from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { layerEditorResult } from '../lib/layer-editor-contract.js'
import { createFromTemplate, parseSpec } from '../lib/protocol.js'
import { renderCompositionSvg, renderPng } from '../lib/render.js'
import { renderVideo } from '../lib/video-render.js'
import { containedImageScale, fabricObjectToLayer } from '../lib/canvas-adapter.js'

test('a layer editor image and its data survive stage edits, project reload and export', async () => {
  const editor = { id: 'sample-editor' }
  const image = 'data:image/png;base64,' + (await sharp({ create: {
    width: 32, height: 64, channels: 4, background: '#cc3311ff',
  } }).png().toBuffer()).toString('base64')
  const data = { objects: [{ id: 'first' }, { id: 'second', position: [1, 0, 0] }] }
  const layer = {
    id: 'scene', type: 'image', value: 'Scene', fit: 'contain',
    width: .5, height: .5, scale: .5, x: .5, y: .5, opacity: 1,
    ...layerEditorResult(editor, { data, image }),
  }
  const scale = containedImageScale(layer, 240, 480, 32, 64) * layer.scale
  const moved = fabricObjectToLayer({
    data: layer, width: 32, height: 64, scaleX: scale, scaleY: scale, left: 120, top: 240, opacity: 1,
  }, 240, 480)
  assert.equal(moved.scale, layer.scale)
  const spec = parseSpec(JSON.stringify(createFromTemplate('story', { layers: [moved] })))
  assert.deepEqual(spec.layers[0].extensions[editor.id], data)
  assert.equal(spec.layers[0].fit, 'contain')
  assert.ok((await renderCompositionSvg(spec)).includes(image))
  const png = await renderPng(spec, 64)
  const { data: pixel } = await sharp(png).extract({ left: 32, top: 56, width: 1, height: 1 }).raw().toBuffer({ resolveWithObject: true })
  assert.deepEqual([...pixel.subarray(0, 3)], [204, 51, 17])
  const video = await renderVideo({ ...spec, document: { ...spec.document, duration: 1, fps: 2 } }, 'mp4', 64)
  assert.equal(video.toString('ascii', 4, 8), 'ftyp')
  assert.throws(() => layerEditorResult(editor, { data, image: 'https://example.test/image.png' }), /valid PNG/)
})

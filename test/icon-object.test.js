import test from 'node:test'
import assert from 'node:assert/strict'
import * as fabric from 'fabric/node'
import { getIcon } from '../lib/catalog.js'
import { createIconObject } from '../lib/icon-object.js'
import { routerIcon } from '../index.js'

for (const id of ['simple-icons:youtube', 'simple-icons:youtubeshorts', 'lucide:rocket']) {
  test(`HTTP icon ${id}: JSON payload renders in Fabric`, async () => {
    const payload = routerIcon({ query: { id } })
    const response = new Response(payload.body !== undefined ? payload.body : JSON.stringify(payload))
    const data = await response.json()
    assert.equal(data.success, true)
    assert.match(data.svg, /^<svg/)
    const object = await createIconObject(fabric, data, {
      id: 'icon', type: 'iconify', icon: id, color: '#ff0033', scale: .2, x: .5, y: .5,
    }, 360, 640)
    assert.ok(Math.abs(object.getScaledWidth() - 72) < 1)
    assert.match(object.toSVG(), /255,0,51/)
  })
}

test('HTTP icon: missing icon returns a JSON error', () => {
  assert.deepEqual(routerIcon({ query: { id: 'simple-icons:missing' } }), {
    success: false, error: 'Ícone não encontrado',
  })
})

for (const id of ['simple-icons:youtubeshorts', 'lucide:rocket']) {
  for (const legacy of [false, true]) test(`icon ${id}, legacy=${legacy}: renders paths and preserves dimensions`, async () => {
    const data = { ...getIcon(id) }
    if (legacy) delete data.svg
    const layer = { id: 'shorts', type: 'iconify', icon: id, color: '#ff0033', scale: .2, x: .5, y: .5 }
    const object = await createIconObject(fabric, data, layer, 360, 640)
    assert.notEqual(object.type, 'text')
    assert.ok(Math.abs(object.getScaledWidth() - 72) < 1)
    assert.match(object.toSVG(), /255,0,51/)
    assert.equal(object.data.icon, id)
  })
}

test('icon outline and fill are separate in Fabric and SVG export', async () => {
  const { renderSvg } = await import('../lib/render.js')
  const { fabricObjectToLayer } = await import('../lib/canvas-adapter.js')
  const icon = 'lucide:heart'
  const layer = { id:'heart', type:'iconify', icon, color:'#ff0000', iconFill:'#00ff00', scale:.3, x:.5, y:.5 }
  const object = await createIconObject(fabric, getIcon(icon), layer, 100, 100)
  assert.match(object.toSVG(), /stroke: rgb\(255,0,0\)/)
  assert.match(object.toSVG(), /fill: rgb\(0,255,0\)/)
  assert.equal(fabricObjectToLayer(object,100,100).color,layer.color)
  const svg = renderSvg({document:{width:100,height:100},layers:[layer]})
  assert.match(svg, /fill="#00ff00" stroke="#ff0000"/)
})

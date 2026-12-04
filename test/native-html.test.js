import test from 'node:test'
import assert from 'node:assert/strict'
import { parseSpec } from '../lib/protocol.js'
import sharp from 'sharp'
import { cropScenePreview, documentFor } from '../lib/scene-render.js'
import { publicAddress, fetchHtmlResource } from '../lib/html-resources.js'
import { generateNativeHtml, routerMotionPreview } from '../index.js'
import { fabricObjectToLayer, scenePreviewOffset } from '../lib/canvas-adapter.js'
import { layerAtTime } from '../lib/time.js'

const html='<!doctype html><html><head><link rel="stylesheet" href="https://example.com/style.css"><script type="module" src="https://example.com/module.js"></script></head><body><div>Hello</div><script>window.renderFrame=t=>document.body.dataset.t=t</script></body></html>'
const scene={protocol:'thinkiac.scene',version:'1.0',engine:'web-html',type:'html',duration:8,source:{html}}
const spec=()=>parseSpec({protocol:'thinkiac.creative-spec',version:'2.0',document:{width:320,height:180,duration:8,fps:30},layers:[{id:'html',type:'scene',scene,x:.5,y:.5,scale:.5,timing:{start:0,duration:8},keyframes:[{time:0,x:.5,y:.5,scale:.5,opacity:1,rotation:0},{time:4,x:.8,y:.5,scale:.7,opacity:.5,rotation:30}]}]})

test('native HTML keeps full document, imports, scripts and temporal properties',()=>{
  const original=spec(), roundtrip=parseSpec(JSON.stringify(original)), layer=roundtrip.layers[0]
  assert.deepEqual(layer.scene,{...scene,description:''})
  assert.equal(documentFor(layer.scene,320,180),html)
  assert.ok(Math.abs(layerAtTime(layer,2,8).x-.65)<1e-9)
  assert.equal(layerAtTime(layer,2,8).opacity,.75)
  const previous={protocol:'thinkiac.scene',version:'1.0',engine:'web-2d',type:'html',duration:5,source:{html:'<div>Old</div>',css:'',js:''}}
  assert.ok(parseSpec({document:{width:320,height:180},layers:[{type:'scene',scene:previous}]}).layers[0].scene)
})
test('HTML scene transforms round trip independently of preview resolution',()=>{
  const source=spec().layers[0]
  const transformed=fabricObjectToLayer({data:{scenePreview:true,sceneLayer:source},left:240,top:45,width:160,height:90,scaleX:3.2,scaleY:3.2,angle:15,opacity:.6},320,180)
  assert.equal(transformed.x,.75);assert.equal(transformed.y,.25);assert.equal(transformed.scale,.8);assert.equal(transformed.rotation,15);assert.equal(transformed.opacity,.6)
})
test('native HTML generation uses the requested provider and model',async()=>{
  let received
  const result=await generateNativeHtml({prompt:'a blue card',pool:'provider-a',model:'model-b'},async(event,input)=>{received={event,...input};return{success:true,text:'```html\n<!doctype html><div>Card</div>\n```',model:'model-b'}})
  assert.equal(received.event,'llm:call');assert.equal(received.pool,'provider-a');assert.equal(received.model,'model-b');assert.equal(result.html,'<!doctype html><div>Card</div>')
  await assert.rejects(()=>generateNativeHtml({prompt:'x'},async()=>({success:true,text:'no document'})),/valid HTML/)
})
test('HTML external resources reject local, private and non-web addresses',async()=>{
  for(const ip of ['127.0.0.1','10.0.0.1','169.254.169.254','192.168.1.2','::1','fc00::1','::ffff:7f00:1'])assert.equal(publicAddress(ip),false,ip)
  for(const ip of ['8.8.8.8','2606:4700:4700::1111'])assert.equal(publicAddress(ip),true,ip)
  await assert.rejects(fetchHtmlResource('http://127.0.0.1/private'),/not public/)
  await assert.rejects(fetchHtmlResource('file:///etc/passwd'),/Invalid/)
})

test('scene preview accepts canvas dimensions without sending project layers', async () => {
  const scene = {protocol:'thinkiac.scene', engine:'web-2d', type:'svg', duration:5, source:{svg:'<svg xmlns="http://www.w3.org/2000/svg" width="64" height="32"><rect width="32" height="16" fill="red"/></svg>'}}
  for (const payload of [{document:{width:64,height:32}}, {spec:{document:{width:64,height:32},layers:[{type:'unrelated'}]}}]) {
    const preview = await routerMotionPreview({body:{...payload,scene}})
    assert.equal(preview.success,true,preview.error)
    assert.match(preview.preview,/^data:image\/png;base64,/)
  }
})

test('transparent HTML preview crops to visible pixels and preserves the rotated layer origin', async () => {
  const image = await sharp({ create: { width: 200, height: 100, channels: 4, background: '#00000000' } })
    .composite([{ input: { create: { width: 40, height: 10, channels: 4, background: '#ff000080' } }, left: 20, top: 30 }])
    .png().toBuffer()
  const { preview, bounds } = await cropScenePreview(`data:image/png;base64,${image.toString('base64')}`)
  const crop = await sharp(Buffer.from(preview.split(',')[1], 'base64')).metadata()
  assert.deepEqual([crop.width, crop.height], [40, 10])
  assert.deepEqual(bounds, { x: .2, y: .35, width: .2, height: .1 })

  const offset = scenePreviewOffset(bounds, 200, 100, 90, 1.5, 1.5)
  const layer = fabricObjectToLayer({
    data: { scenePreview: true, sceneLayer: spec().layers[0], sceneBounds: bounds },
    left: 100 + offset.x, top: 50 + offset.y, width: 40, height: 10, scaleX: 1.5, scaleY: 1.5, angle: 90, opacity: 1,
  }, 200, 100)
  assert.equal(layer.x, .5)
  assert.equal(layer.y, .5)
  assert.equal(layer.scale, .75)
})

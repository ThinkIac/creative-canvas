import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseSpec } from '../lib/protocol.js'
import { zoomAtTime } from '../lib/zoom-effect.js'
import { renderFrame, renderVideo, runMediaTool } from '../lib/video-render.js'

const project = () => parseSpec({protocol:'thinkiac.creative-spec',version:'2.0',document:{width:64,height:64,duration:1,fps:10},canvas:{shape:'square',background:{type:'solid',color:'#000000'}},layers:[{id:'dot',type:'shape',shape:'square',color:'#ff0000',x:.25,y:.5,scale:.2,timing:{start:0,duration:1}}],zoomEffects:[{id:'z',start:.2,duration:.5,zoom:2,x:.25,y:.5}]})
test('zoom effects persist, interpolate and are bounded to the canvas', () => {
  const spec=project(), effect=spec.zoomEffects[0]
  assert.equal(parseSpec(JSON.stringify(spec)).zoomEffects[0].zoom,2)
  assert.deepEqual(zoomAtTime(spec.zoomEffects,.1),{zoom:1,x:.5,y:.5})
  assert.deepEqual(zoomAtTime(spec.zoomEffects,.3),{zoom:2,x:.25,y:.5})
  assert.deepEqual(zoomAtTime(spec.zoomEffects,.7),{zoom:1,x:.5,y:.5})
  effect.keyframes=[{time:0,zoom:2,x:.25,y:.5},{time:.4,zoom:2,x:.75,y:.5}]
  assert.ok(Math.abs(zoomAtTime([effect],.4).x-.5)<1e-9)
  const overlapping=parseSpec({...spec,zoomEffects:[effect,{...effect,id:'z2',start:.3,duration:.6}]})
  assert.equal(overlapping.zoomEffects[1].start,.7)
})
test('zoom framing matches frame preview and video export', {timeout:60000}, async () => {
  const spec=project(), dir=await mkdtemp(join(tmpdir(),'canvas-zoom-'))
  try {
    const sample=async image => (await sharp(image).extract({left:32,top:32,width:1,height:1}).raw().toBuffer())[0]
    assert.ok(await sample(await renderFrame(spec,.1,64))<20)
    assert.ok(await sample(await renderFrame(spec,.3,64))>200)
    const output=join(dir,'video.mp4'),frame=join(dir,'frame.png')
    await writeFile(output,await renderVideo(spec))
    await runMediaTool('ffmpeg',['-v','error','-ss','0.3','-i',output,'-frames:v','1','-threads','1',frame])
    assert.ok(await sample(await readFile(frame))>180)
  } finally {await rm(dir,{recursive:true,force:true})}
})

test('groups persist with shared members and drop references to removed layers', () => {
  const base=project()
  const grouped=parseSpec({...base,groups:[{id:'scene',name:'Scene',layerIds:['dot']},{id:'animation',name:'Animation',layerIds:['dot','missing']}]})
  assert.deepEqual(grouped.groups.map(group=>group.layerIds),[['dot'],['dot']])
  assert.deepEqual(parseSpec(JSON.stringify(grouped)).groups,grouped.groups)
})

test('zoom entry moves directly toward the chosen focus', () => {
  const effect = {id:'z',start:0,duration:2,enter:1,zoom:4,x:.8,y:.4}
  const pose = zoomAtTime([effect], .5)
  assert.equal(pose.zoom,2.5)
  assert.ok(Math.abs((.5 - pose.x * pose.zoom) - .5 * (.5 - effect.x * effect.zoom)) < 1e-9)
})

test('zoom exclusion preserves screen position and size in rendered frames', async () => {
  const spec = project()
  const overlay = {id:'label',type:'shape',shape:'square',color:'#00ff00',x:.8,y:.8,scale:.15,ignoreZoom:true}
  const layers = [...spec.layers, overlay]
  const saved = parseSpec({...spec,layers,pages:[{...spec.pages[0],layers}]})
  assert.equal(saved.layers[1].ignoreZoom,true)
  const frame = await renderFrame(saved,.3,64)
  const pixel = async (left,top) => [...await sharp(frame).extract({left,top,width:1,height:1}).removeAlpha().raw().toBuffer()]
  assert.deepEqual(await pixel(51,51),[0,255,0])
  assert.deepEqual(await pixel(44,51),[0,0,0])
  assert.deepEqual(await pixel(32,32),[255,0,0])
})

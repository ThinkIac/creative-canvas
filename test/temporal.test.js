import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseSpec, createFromTemplate } from '../lib/protocol.js'
import { editLayers } from '../lib/edit.js'
import { layerAtTime, splitLayer } from '../lib/time.js'
import { renderVideo, renderFrame, runMediaTool } from '../lib/video-render.js'

test('documento estático torna-se temporal e cortes preservam offset', () => {
  const original=createFromTemplate('post',{layers:[{id:'title',type:'text',value:'Olá'}]})
  const spec=editLayers(original,[{action:'document',changes:{duration:4}},{action:'update',id:'title',changes:{timing:{start:1,duration:2,offset:3},animation:{enter:'fade',duration:1}}}])
  assert.equal(original.document.duration,0)
  assert.equal(spec.version,'2.0')
  assert.equal(layerAtTime(spec.layers[0],.5,4).visible,false)
  assert.equal(layerAtTime(spec.layers[0],1.5,4).opacity,.5)
  assert.equal(layerAtTime(spec.layers[0],3,4).visible,false)
  const pieces=splitLayer(spec.layers[0],2,4,'second')
  assert.equal(pieces[1].timing.offset,4)
  assert.equal(pieces[0].timing.duration,1)
})

test('keyframes interpolam propriedades e combinam com entrada e saída', () => {
  const layer={id:'card',type:'shape',x:.1,y:.2,scale:.4,rotation:0,opacity:1,timing:{start:1,duration:4},animation:{enter:'fade',enterDuration:1,exit:'fade',exitDuration:.5},keyframes:[{time:0,x:.1,y:.2,scale:.4,rotation:0,opacity:1},{time:2,x:.9,y:.8,scale:.8,rotation:90,opacity:.5}]}
  const middle=layerAtTime(layer,2,6)
  assert.equal(middle.x,.5)
  assert.equal(middle.y,.5)
  assert.equal(middle.rotation,45)
  assert.equal(middle.opacity,.75)
  assert.equal(layerAtTime(layer,1.5,6).opacity,.4375)
  assert.equal(layerAtTime(layer,4.75,6).opacity,.25)
})

test('FFmpeg exporta vídeo com áudio, corte e frame no tempo escolhido', {timeout:60000}, async()=>{
  const dir=await mkdtemp(join(tmpdir(),'canvas-test-'))
  try {
    const source=join(dir,'source.mp4')
    await runMediaTool('ffmpeg',['-v','error','-f','lavfi','-i','color=c=red:s=64x112:r=10:d=1','-f','lavfi','-i','sine=frequency=440:duration=1','-c:v','libx264','-threads','1','-pix_fmt','yuv420p','-c:a','aac','-shortest',source])
    const spec=parseSpec({protocol:'thinkiac.creative-spec',version:'2.0',document:{width:64,height:112,duration:.6,fps:10},canvas:{shape:'square',background:{type:'solid',color:'#000000'}},layers:[{id:'clip',type:'video',src:`data:video/mp4;base64,${(await readFile(source)).toString('base64')}`,scale:1,timing:{start:.2,duration:.4,offset:.1}}]})
    const before=await sharp(await renderFrame(spec,0,64)).raw().toBuffer()
    const after=await sharp(await renderFrame(spec,.3,64)).raw().toBuffer()
    assert.ok(before[0]<10)
    assert.ok(after[0]>200 && after[1]<30)
    const output=join(dir,'output.mp4');await writeFile(output,await renderVideo(spec))
    const exportedFrame=join(dir,'exported.png')
    await runMediaTool('ffmpeg',['-v','error','-ss','0.3','-i',output,'-frames:v','1','-threads','1',exportedFrame])
    const edge=await sharp(exportedFrame).extract({left:0,top:0,width:1,height:1}).raw().toBuffer()
    assert.ok(edge[0]>200 && edge[1]<30, 'o vídeo vertical deve chegar à borda do canvas')

    const square={...spec,document:{...spec.document,height:64}}
    const fitted=editLayers(square,[{action:'update',id:'clip',changes:{videoFit:'contain'}}])
    const filled=editLayers(square,[{action:'update',id:'clip',changes:{videoFit:'cover'}}])
    const fittedEdge=await sharp(await renderFrame(fitted,.3,64)).extract({left:0,top:0,width:1,height:1}).raw().toBuffer()
    const filledEdge=await sharp(await renderFrame(filled,.3,64)).extract({left:0,top:0,width:1,height:1}).raw().toBuffer()
    assert.ok(fittedEdge[0]<10, 'mostrar inteiro preserva a proporção com margem')
    assert.ok(filledEdge[0]>200 && filledEdge[1]<30, 'preencher cobre o canvas')
    const info=JSON.parse(await runMediaTool('ffprobe',['-v','error','-show_streams','-show_format','-of','json',output]))
    assert.ok(info.streams.some(s=>s.codec_type==='audio'))
    assert.ok(info.streams.some(s=>s.codec_type==='video'))
    assert.ok(Math.abs(Number(info.format.duration)-.6)<.15)
  }finally{await rm(dir,{recursive:true,force:true})}
})

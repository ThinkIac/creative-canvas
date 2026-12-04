import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseSpec, createFromTemplate } from '../lib/protocol.js'
import { editLayers } from '../lib/edit.js'
import { audioVolumeAtTime, layerAtTime, splitLayer } from '../lib/time.js'
import { renderVideo, renderFrame, runMediaTool } from '../lib/video-render.js'
import { trimLayer } from '../lib/playback-speed.js'
import { reorderTracks } from '../lib/track-order.js'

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

test('trim de mídia mantém a velocidade e recorta o lado arrastado', () => {
  const clip = { playbackRate: 2, timing: { start: 1, duration: 4, offset: .5 } }
  assert.deepEqual(trimLayer(clip, 'start', 1.5, 8), { start: 2.5, duration: 2.5, offset: 3.5 })
  assert.deepEqual(trimLayer(clip, 'end', -1.5, 8), { start: 1, duration: 2.5, offset: .5 })
})

test('reordenar faixas de um grupo preserva a posição das faixas fora do grupo', () => {
  const layers = ['c', 'outside', 'b', 'a'].map(id => ({ id, timing: { start: 1 } }))
  const ordered = reorderTracks(layers, ['a', 'b', 'c'], 'c', 'a')
  assert.deepEqual(ordered.map(layer => layer.id), ['b', 'outside', 'a', 'c'])
  assert.equal(ordered[1], layers[1])
  assert.equal(ordered[3], layers[0])
  assert.equal(reorderTracks(layers, ['a', 'b', 'c'], 'a', 'outside'), layers)
})

test('exportação de imagem recorta a mídia original mantendo as proporções', async () => {
  const png = await sharp(Buffer.from('<svg width="80" height="40" xmlns="http://www.w3.org/2000/svg"><path fill="#f00" d="M0 0h40v40H0z"/><path fill="#00f" d="M40 0h40v40H40z"/></svg>')).png().toBuffer()
  const spec = parseSpec({
    document: { width: 80, height: 80 },
    canvas: { background: { type: 'solid', color: '#ffffff' } },
    layers: [{ id: 'crop', type: 'image', scale: .5, src: `data:image/png;base64,${png.toString('base64')}`,
      crop: { left: .5, sourceWidth: 80, sourceHeight: 40 } }],
  })
  const frame = await renderFrame(spec, 0, 80)
  for (const point of [{ left: 24, top: 24 }, { left: 56, top: 56 }]) {
    const pixel = await sharp(frame).extract({ ...point, width: 1, height: 1 }).raw().toBuffer()
    assert.ok(pixel[2] > 230 && pixel[0] < 20)
  }
  const anchored = editLayers(spec, [{ action: 'update', id: 'crop', changes: { crop: { reference: {} } } }])
  const fixedFrame = await renderFrame(anchored, 0, 80)
  const trimmed = await sharp(fixedFrame).extract({ left: 30, top: 40, width: 1, height: 1 }).raw().toBuffer()
  const kept = await sharp(fixedFrame).extract({ left: 50, top: 40, width: 1, height: 1 }).raw().toBuffer()
  assert.ok(trimmed[0] > 230 && trimmed[2] > 230)
  assert.ok(kept[2] > 230 && kept[0] < 20)
})

test('exportação recorta o quadro de vídeo após o ajuste de tempo', { timeout: 60000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'canvas-video-crop-'))
  try {
    const clip = join(dir, 'source.webm')
    await runMediaTool('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i',
      'color=red:s=90x160:d=2,drawbox=x=0:y=0:w=12:h=160:color=blue:t=fill',
      '-c:v', 'libvpx', '-threads', '1', clip])
    const spec = {
      document: { width: 90, height: 160, duration: 3, fps: 10 },
      layers: [{ id: 'video', type: 'video', scale: 1, src: `data:video/webm;base64,${(await readFile(clip)).toString('base64')}`,
        crop: { left: .2 }, timing: { start: .3, duration: 1.7, offset: .3 } }],
    }
    const frame = await renderFrame(spec, 1, 90)
    const left = await sharp(frame).extract({ left: 5, top: 80, width: 1, height: 1 }).raw().toBuffer()
    assert.ok(left[0] > 180 && left[2] < 70, `exported crop: ${[...left]}`)

    const output = join(dir, 'cropped.mp4')
    await writeFile(output, await renderVideo({ ...spec, layers: [{ ...spec.layers[0], videoFit: 'contain' }] }))
    const rendered = join(dir, 'exported.png')
    await runMediaTool('ffmpeg', ['-v', 'error', '-ss', '1', '-i', output, '-frames:v', '1', '-threads', '1', rendered])
    const contained = await sharp(rendered).extract({ left: 11, top: 80, width: 1, height: 1 }).raw().toBuffer()
    assert.ok(contained[0] > 180 && contained[2] < 70, `contained crop: ${[...contained]}`)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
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

test('fade de áudio preserva o volume base e usa o tempo efetivo do clipe', () => {
  const spec = parseSpec({
    document: { duration: 8 },
    layers: [{ id: 'voice', type: 'audio', assetId: 'a026f7aa-25ec-4314-946e-fcf255d71e4c',
      volume: .8, audioFadeIn: 1, audioFadeOut: 2,
      timing: { start: 2, duration: 5, offset: 1 }, playbackRate: 2 }],
  })
  const [layer] = spec.layers
  assert.equal(layer.audioFadeIn, 1)
  assert.equal(layer.audioFadeOut, 2)
  assert.equal(audioVolumeAtTime(layer, 2, 8, 9), 0)
  assert.equal(audioVolumeAtTime(layer, 2.5, 8, 9), .4)
  assert.equal(audioVolumeAtTime(layer, 4, 8, 9), .8)
  assert.equal(audioVolumeAtTime(layer, 5, 8, 9), .4)
  assert.equal(audioVolumeAtTime(layer, 6, 8, 9), 0)
  assert.equal(audioVolumeAtTime(layer, 4.5, 5.5, 20), .4)
  assert.equal(audioVolumeAtTime({ volume: .8 }, 0, 8, 9), .8)
})

test('MP4 e WebM exportam fade in e fade out depois do corte e da velocidade', { timeout: 60000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'canvas-audio-fade-'))
  try {
    const source = join(dir, 'tone.wav')
    await runMediaTool('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=6', source])
    const spec = parseSpec({
      document: { width: 32, height: 32, duration: 3, fps: 10 },
      layers: [{
        id: 'voice', type: 'audio', src: `data:audio/wav;base64,${(await readFile(source)).toString('base64')}`,
        timing: { start: .25, duration: 2.5, offset: 1 }, playbackRate: 2, audioFadeIn: .75, audioFadeOut: .75,
      }],
    })
    for (const format of ['mp4', 'webm']) {
      const output = join(dir, `fade.${format}`)
      await writeFile(output, await renderVideo(spec, format))
      const sample = join(dir, `${format}.pcm`)
      const sampleRate = 8000
      const windowSize = sampleRate * .05
      await runMediaTool('ffmpeg', ['-v', 'error', '-i', output, '-map', '0:a:0',
        '-ac', '1', '-ar', String(sampleRate), '-f', 's16le', sample])
      const pcm = await readFile(sample)
      assert.ok(pcm.length >= 2.7 * sampleRate * 2, `${format}: ${pcm.length} PCM bytes`)
      const levels = [.32, 1.35, 2.63].map(time => {
        const start = Math.round(time * sampleRate)
        let power = 0
        for (let frame = start; frame < start + windowSize; frame++) power += pcm.readInt16LE(frame * 2) ** 2
        return Math.sqrt(power / windowSize)
      })
      assert.ok(levels[0] < levels[1] * .32 && levels[2] < levels[1] * .32, `${format}: ${levels}`)
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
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

test('keyframes usam a pose interpolada e preservam os outros pontos', async () => {
  const { keyframeAt, upsertKeyframe, keyframeFromTransform } = await import('../lib/keyframes.js')
  const layer = {
    id:'shape',type:'shape',x:.2,y:.5,scale:.5,rotation:0,opacity:1,
    timing:{start:1,duration:4},
    animation:{enter:'fade',enterDuration:2},
    keyframes:[
      {time:0,x:.2,y:.5,scale:.5,rotation:0,opacity:1,ease:'linear'},
      {time:2,x:.8,y:.5,scale:.7,rotation:90,opacity:.6,ease:'linear'},
    ],
  }
  const frame = keyframeAt(layer, 2, 5)
  assert.equal(frame.time, 1)
  assert.equal(frame.x, .5)
  assert.equal(frame.rotation, 45)
  assert.equal(frame.opacity, .8)
  const moved = keyframeFromTransform(layer, {...layer,x:.3}, 2, 5)
  assert.ok(Math.abs(moved.x - .6) < 1e-9)
  const updated = upsertKeyframe(layer, moved)
  assert.equal(updated.length, 3)
  assert.equal(updated[0].x, .2)
  assert.equal(updated[1].x, .6)
  assert.equal(updated[2].x, .8)
  assert.equal(upsertKeyframe({...layer,keyframes:updated}, {...frame,x:.7}).length, 3)
  assert.equal(layer.keyframes.length, 2)
})

test('velocidade preserva a escala temporal em idas e voltas e cortes', async () => {
  const { speedLayer } = await import('../lib/playback-speed.js')
  const source = parseSpec({ document:{width:128,height:128,duration:8,fps:30}, layers:[{
    id:'video',type:'video',src:'data:video/mp4;base64,AAAA',timing:{start:0,duration:8,offset:1},
    animation:{enter:'fade',enterDuration:2,period:.1,continuous:'float'},
    keyframes:[{time:0,x:.2},{time:4,x:.8}],
  }] }).layers[0]
  const faster = speedLayer(source, 8, 8)
  assert.equal(faster.timing.duration, 1)
  assert.equal(faster.playbackRate, 8)
  assert.equal(faster.timing.offset, 1)
  assert.equal(faster.keyframes[1].time, .5)
  assert.equal(faster.animation.enterDuration, .25)
  assert.equal(faster.animation.period, .0125)
  assert.equal(layerAtTime(faster, .5, 8).mediaTime, 5)
  const pieces = splitLayer(faster, .5, 8, 'second')
  assert.equal(pieces[1].timing.offset, 5)
  const restored = speedLayer(faster, 1, 8)
  assert.equal(restored.timing.duration, 8)
  assert.equal(restored.keyframes[1].time, 4)
  assert.equal(restored.animation.enterDuration, 2)
  assert.equal(restored.animation.period, .1)
  assert.throws(()=>speedLayer(source, 241, 8), /at least one frame/)
  assert.throws(()=>speedLayer(source, .01, 8), /600-second/)
})

test('duração e velocidade preservam o trecho original ao desacelerar e acelerar', async () => {
  const {speedLayer, retimeLayer, retimeLimits} = await import('../lib/playback-speed.js')
  const input = parseSpec({document:{width:64,height:64,duration:12,fps:30},layers:[
    {id:'clip',type:'video',src:'data:video/mp4;base64,AAAA',timing:{start:2,duration:4,offset:5},
      animation:{enter:'fade',enterDuration:2,period:2},keyframes:[{time:2,x:.3}]},
  ]})
  const [layer] = input.layers
  const slow = speedLayer(layer,.01,12)
  assert.equal(slow.timing.duration,400)
  const saved = parseSpec({...input,layers:[slow],pages:[{...input.pages[0],layers:[slow]}]}).layers[0]
  assert.equal(saved.playbackRate,.01)
  assert.equal(saved.animation.enterDuration,200)
  assert.equal(saved.keyframes[0].time,200)
  const stretched = retimeLayer(layer,5.125,12,30,.875)
  assert.deepEqual(stretched.timing,{start:.875,duration:5.125,offset:5})
  assert.equal(stretched.playbackRate,4/5.125)
  assert.equal(layerAtTime(stretched,3.4375,12).mediaTime,7)
  const maximum = retimeLimits(layer,12,30).maxRate
  assert.equal(maximum,120)
  assert.equal(speedLayer(layer,maximum,12,30).timing.duration,1/30)
})

test('quadros e vídeo exportado acompanham a velocidade do source', {timeout:60000}, async () => {
  const { speedLayer } = await import('../lib/playback-speed.js')
  const dir = await mkdtemp(join(tmpdir(),'canvas-speed-'))
  try {
    const sourceFile = join(dir,'source.mp4')
    await runMediaTool('ffmpeg',['-v','error','-f','lavfi','-i','color=c=red:s=64x64:r=20:d=0.5','-f','lavfi','-i','color=c=blue:s=64x64:r=20:d=0.5','-f','lavfi','-i','sine=frequency=440:duration=1','-filter_complex','[0:v][1:v]concat=n=2:v=1:a=0[v]','-map','[v]','-map','2:a','-c:v','libx264','-threads','1','-pix_fmt','yuv420p','-c:a','aac','-shortest',sourceFile])
    const input = parseSpec({document:{width:64,height:64,duration:1,fps:20},canvas:{background:{type:'solid',color:'#000000'}},layers:[{id:'clip',type:'video',src:`data:video/mp4;base64,${(await readFile(sourceFile)).toString('base64')}`,scale:1,timing:{start:0,duration:1}}]})
    for (const [speed, time] of [[.25,2.4],[2,.3],[8,.1]]) {
      const layer = speedLayer(input.layers[0], speed, 1)
      const spec = parseSpec({...input,document:{...input.document,duration:Math.max(1,layer.timing.duration)},layers:[layer],pages:[{...input.pages[0],layers:[layer]}]})
      const frame = await sharp(await renderFrame(spec,time,64)).raw().toBuffer()
      assert.ok(frame[2] > 180 && frame[0] < 60, `frame em ${time}s a ${speed}x deve mostrar o trecho azul`)
      const output = join(dir,`output-${speed}.mp4`)
      await writeFile(output,await renderVideo(spec))
      const image = join(dir,`frame-${speed}.png`)
      await runMediaTool('ffmpeg',['-v','error','-ss',String(time),'-i',output,'-frames:v','1','-threads','1',image])
      const pixel = await sharp(image).raw().toBuffer()
      assert.ok(pixel[2] > 180 && pixel[0] < 60, `exportação a ${speed}x deve mostrar o mesmo trecho azul`)
      const info = JSON.parse(await runMediaTool('ffprobe',['-v','error','-show_streams','-of','json',output]))
      assert.ok(info.streams.some(stream=>stream.codec_type==='audio'))
    }
  } finally { await rm(dir,{recursive:true,force:true}) }
})

test('a moving clip snaps to the nearest edge of other clips', async () => {
  const {snapClipStart} = await import('../lib/time.js')
  const layers = [{id:'a',timing:{start:2,duration:3}}, {id:'moving',timing:{start:1,duration:1}}]
  assert.equal(snapClipStart(4.96,1,layers,'moving',10,.06),5)
  assert.equal(snapClipStart(1.04,1,layers,'moving',10,.06),1)
  assert.equal(snapClipStart(4.8,1,layers,'moving',10,.06),undefined)
})

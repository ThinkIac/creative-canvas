import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeSpec } from '../lib/protocol.js'
import { renderCompositionSvg } from '../lib/render.js'
import { renderFrame, renderVideo } from '../lib/video-render.js'

const spec = () => normalizeSpec({
  document: { name: 'Gráfico', width: 320, height: 180, duration: .2, fps: 5 },
  packages: [{ name: 'motion-canvas', version: '^0.1.0', required: true }],
  layers: [{ id: 'chart', type: 'composition', renderer: 'motion-canvas', composition: { template: 'line-chart', params: { title: 'Receita', values: [2, 8, 5] } }, x: .5, y: .55, scale: .8 }],
})

test('renderiza template Motion Canvas declarado em worker isolado', async () => {
  const svg = await renderCompositionSvg(spec(), .1)
  assert.match(svg, /data-motion-canvas="line-chart"/)
  assert.match(svg, /Receita/)
})

test('anima composição pelo tempo local do clipe, também no início tardio', async () => {
  const project = spec()
  project.document.duration = 10
  project.layers[0].timing = { start: 4, duration: 2, offset: 0 }
  const start = await renderCompositionSvg(project, 4)
  const middle = await renderCompositionSvg(project, 5)
  assert.match(start, /stroke-dashoffset="1"/)
  assert.match(middle, /stroke-dashoffset="0\.5"/)
})

test('renderiza cena Motion declarativa sem executar código da IA', async () => {
  const project = normalizeSpec({ document:{name:'Livre',width:320,height:180,duration:2,fps:5}, layers:[{id:'free',type:'composition',renderer:'motion-canvas',composition:{scene:{protocol:'thinkiac.motion-canvas',version:'1.0',duration:2,background:'#111827',nodes:[{type:'circle',x:.25,y:.5,width:.2,height:.2,color:'#8b5cf6',keyframes:[{time:0,x:.25,y:.5},{time:2,x:.75,y:.5}]}]}},x:.5,y:.5,scale:.5,timing:{start:0,duration:2,offset:0}}] })
  const first = await renderCompositionSvg(project, 0)
  const last = await renderCompositionSvg(project, 1.5)
  assert.match(first, /data-motion-canvas="freeform"/)
  assert.doesNotMatch(first, /<rect x="-160" y="-90" width="320" height="180" fill="#111827"/)
  assert.notEqual(first, last)
})

test('inclui composição Motion Canvas no frame e no MP4', async () => {
  const png = await renderFrame(spec(), .1, 320)
  assert.equal(png.subarray(1, 4).toString(), 'PNG')
  const mp4 = await renderVideo(spec(), 'mp4')
  assert.equal(mp4.subarray(4, 8).toString(), 'ftyp')
})

test('velocidade acelera o conteúdo interno da composição', async () => {
  const { speedLayer } = await import('../lib/playback-speed.js')
  const project = spec()
  project.document.duration = 10
  project.layers[0].timing = { start: 4, duration: 2, offset: 0 }
  const normal = await renderCompositionSvg(project, 5)
  const layer = speedLayer(project.layers[0], 8, 10)
  const faster = normalizeSpec({ ...project, layers: [layer], pages: [{ ...project.pages[0], layers: [layer] }] })
  const accelerated = await renderCompositionSvg(faster, 4.125)
  assert.match(normal, /stroke-dashoffset="0\.5"/)
  assert.match(accelerated, /stroke-dashoffset="0\.5"/)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import puppeteer from 'puppeteer'
import { createDocument } from '../../3d-maker/lib/protocol.js'
import { renderCompositionSvg } from '../lib/render.js'
import { getIcon } from '../lib/catalog.js'
import { routerIcon } from '../index.js'

const require = createRequire(import.meta.url)
const logosRequire = createRequire(path.resolve(path.dirname(require.resolve('logos')), '../../package.json'))
const { SvelteEngine } = logosRequire('./dist/src/modules/views/engine.js')
const express = logosRequire('express')
const root = path.resolve(import.meta.dirname, '..')

test('browser: imports Maker snapshot, edits 3D pose and seeks keyframes', { timeout: 60000 }, async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'creative-canvas-browser-'))
  let browser, server
  try {
    const html = await new SvelteEngine(directory).render(path.join(root, 'views/Index.svelte'), 'creative-canvas__Browser', {}, path.resolve(root, '..'))
    const app = express()
    app.use(express.json({limit:'4mb'}))
    const document = createDocument({name:'Foguete de teste'}); document.scene.materials=[{id:'red',color:[.8,.03,.03],roughness:.6}]; document.scene.nodes=[{id:'body',type:'box',size:[10,20,40],material:'red',position:[0,0,0],rotation:[0,0,0],scale:[1,1,1]}]; const rocket={model3d:{document}}
    app.get('/creative-canvas/api/models3d',(_,res)=>res.json({success:true,models:[{id:'rocket',name:'Foguete',revision:3,sourceId:rocket.model3d.document.id}]}))
    app.post('/creative-canvas/api/models3d/resolve',(_,res)=>res.json({success:true,model:{projectId:'rocket',name:'Foguete',revision:3,sourceId:rocket.model3d.document.id,document:rocket.model3d.document,publication:{protocol:'thinkiac.3dp.publication',version:'1.0',sourceSha256:'test-source-hash',assetSha256:'test-asset-hash',bytes:42,format:'glb',clips:[]}}}))
    app.post('/creative-canvas/api/preview',async(req,res)=>{try{res.json({success:true,svg:await renderCompositionSvg(req.body.spec,req.body.time)})}catch(error){res.json({success:false,error:error.message})}})
    app.use('/svelte-cache', express.static(directory))
    app.get('/', (_, res) => res.type('html').send(html))
    app.get('/creative-canvas/api/icons', (_, res) => res.json({ success: true, icons: [{ id: 'simple-icons:youtubeshorts', ...getIcon('simple-icons:youtubeshorts') }] }))
    app.get('/creative-canvas/api/icon', (req, res) => {
      const payload = routerIcon(req)
      if (payload.body !== undefined) return res.send(payload.body)
      res.json(payload)
    })
    app.get('/creative-canvas/api/projects', (_, res) => res.json({ success: true, projects: [] }))
    app.post('/creative-canvas/api/projects', (_, res) => res.json({ success: true, project: { id: 'project-1', revision: 1 } }))
    server = await new Promise(resolve => {
      const instance = app.listen(0, '127.0.0.1', () => resolve(instance))
    })
    browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] })
    const page = await browser.newPage()
    const errors = []
    page.on('pageerror', error => { errors.push(error.message); console.error('Browser:',error.message) })
    page.setDefaultTimeout(8000)
    await page.goto(`http://127.0.0.1:${server.address().port}`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('.new-project')
    await page.click('.new-project')
    await page.click('.project-choices .primary')
    await page.click('.quick button:first-child')
    await page.waitForSelector('.editor')
    await page.waitForFunction(() => !document.querySelector('.loading'))
    await page.click('.tools button:first-child')
    await page.evaluate(()=>[...document.querySelectorAll('button')].find(el=>el.textContent.includes('3D Maker model')).click())
    await page.waitForFunction(()=>[...document.querySelectorAll('button')].some(el=>el.textContent.includes('Foguete · v3')))
    await page.evaluate(()=>[...document.querySelectorAll('button')].find(el=>el.textContent.includes('Foguete · v3')).click())
    const hasRocket = () => {const c=document.querySelector('canvas.lower-canvas');if(!c)return false;const p=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let red=0;for(let i=0;i<p.length;i+=4)if(p[i]>140&&p[i+1]<80&&p[i+2]<80)red++;return red>300}
    await page.waitForFunction(hasRocket)
    await page.waitForSelector('.inspector.panel-visible', { visible: true })
    await page.click('.layer-timing .tabs button:nth-child(3)')
    await page.waitForSelector('.keyframe-add')
    await page.click('.keyframe-add')
    await page.$eval('[aria-label="Timeline position"]', el=>{el.value='2';el.dispatchEvent(new Event('input',{bubbles:true}))})
    await page.waitForFunction(hasRocket)
    await page.evaluate(()=>{const label=[...document.querySelectorAll('.inspector label')].find(el=>el.textContent.includes('Rotation Z'));const input=label.querySelector('input');input.value='360';input.dispatchEvent(new Event('change',{bubbles:true}))})
    await page.waitForFunction(hasRocket)
    await page.click('.keyframe-add')
    await page.waitForFunction(()=>document.querySelectorAll('.keyframe-row').length===2)
    await page.$eval('[aria-label="Timeline position"]', el=>{el.value='0';el.dispatchEvent(new Event('input',{bubbles:true}))})
    await page.waitForFunction(hasRocket)
    await page.evaluate(()=>{
      const label=[...document.querySelectorAll('.inspector label')].find(el=>el.textContent.includes('3D motion'))
      const select=label.querySelector('select');select.value='orbit';select.dispatchEvent(new Event('change',{bubbles:true}))
    })
    await page.waitForFunction(()=>[...document.querySelectorAll('.inspector select')].some(el=>el.value==='orbit'))
    await page.waitForFunction(hasRocket)
    assert.deepEqual(errors, [])
  } finally {
    await browser?.close()
    server?.closeAllConnections?.()
    await new Promise(resolve => server ? server.close(resolve) : resolve())
    await rm(directory, { recursive: true, force: true })
  }
})


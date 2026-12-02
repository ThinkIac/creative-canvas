import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import puppeteer from 'puppeteer'
const require = createRequire(import.meta.url)
const logosRequire = createRequire(path.resolve(path.dirname(require.resolve('logos')), '../../package.json'))
const { SvelteEngine } = logosRequire('./dist/src/modules/views/engine.js')
const express = logosRequire('express')
const root = path.resolve(import.meta.dirname, '..')

test('video paints a decoded frame while paused without pressing Play', { timeout: 60000 }, async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'canvas-video-'))
  let browser, server
  try {
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=160x90:d=2', '-c:v', 'libvpx', '-y', path.join(directory, 'clip.webm')])
    const layers = [{id:'clip',type:'video',assetId:'clip',x:.5,y:.5,scale:1,opacity:1,timing:{start:0,duration:2,offset:0},muted:true}]
    const spec = {document:{width:320,height:180,duration:2,fps:30},pages:[{canvas:{background:{type:'solid',color:'#111111'}},layers}]}
    const html = await new SvelteEngine(directory).render(path.join(root, 'views/CanvasStage.svelte'), 'creative-canvas__Video', {spec}, path.resolve(root, '..'))
    const app = express()
    app.use('/svelte-cache', express.static(directory))
    app.get('/creative-canvas/api/media/clip', (_, res) => res.sendFile(path.join(directory,'clip.webm')))
    app.get('/', (_,res) => res.type('html').send(html))
    server = await new Promise(resolve => { const instance=app.listen(0,'127.0.0.1',()=>resolve(instance)) })
    browser = await puppeteer.launch({headless:true,args:['--no-sandbox']})
    const page = await browser.newPage()
    const errors=[]
    page.on('pageerror', error=>errors.push(error.message))
    await page.goto(`http://127.0.0.1:${server.address().port}`)
    await page.waitForFunction(() => {
      const canvas=document.querySelector('canvas.lower-canvas')
      if(!canvas)return false
      const pixels=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data
      let red=0
      for(let i=0;i<pixels.length;i+=4)if(pixels[i]>180&&pixels[i+1]<70&&pixels[i+2]<70)red++
      return red>canvas.width*canvas.height*.1
    },{timeout:15000})
    assert.deepEqual(errors,[])
  } finally {
    await browser?.close()
    server?.closeAllConnections?.()
    await new Promise(resolve=>server?server.close(resolve):resolve())
    await rm(directory,{recursive:true,force:true})
  }
})

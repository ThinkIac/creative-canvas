import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import puppeteer from 'puppeteer'
import { execFileSync } from 'node:child_process'
import { getIcon } from '../lib/catalog.js'
import { routerIcon } from '../index.js'

const require = createRequire(import.meta.url)
const logosRequire = createRequire(path.resolve(path.dirname(require.resolve('logos')), '../../package.json'))
const { SvelteEngine } = logosRequire('./dist/src/modules/views/engine.js')
const express = logosRequire('express')
const root = path.resolve(import.meta.dirname, '..')

test('browser: vídeo importado pinta a prévia pausada e após seek', { timeout: 60000 }, async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'creative-canvas-browser-'))
  let browser, server
  try {
    const html = await new SvelteEngine(directory).render(path.join(root, 'views/Index.svelte'), 'creative-canvas__Browser', {}, path.resolve(root, '..'))
    const app = express()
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
    const clip = path.join(directory, 'preview.webm')
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=90x160:d=2', '-c:v', 'libvpx', '-y', clip])
    await page.click('.tools button:first-child')
    const input = await page.$('input[type="file"][accept^="video/"]')
    await input.uploadFile(clip)
    const hasRedFrame = () => {
      const canvas = document.querySelector('canvas.lower-canvas')
      if (!canvas) return false
      const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
      let red = 0
      for (let i = 0; i < pixels.length; i += 4) if (pixels[i] > 180 && pixels[i+1] < 70 && pixels[i+2] < 70) red++
      const aspect = canvas.width / canvas.height
      return Math.abs(aspect - 9 / 16) < .02 && red > canvas.width * canvas.height * .9
    }
    await page.waitForFunction(hasRedFrame)
    assert.equal(await page.$('[aria-label="Pause"]'), null)
    await page.$eval('[aria-label="Timeline position"]', el => {el.value='1';el.dispatchEvent(new Event('input',{bubbles:true}))})
    await page.waitForFunction(hasRedFrame)
    assert.deepEqual(errors, [])
  } finally {
    await browser?.close()
    server?.closeAllConnections?.()
    await new Promise(resolve => server ? server.close(resolve) : resolve())
    await rm(directory, { recursive: true, force: true })
  }
})


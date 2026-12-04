import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { launchChromium } from '../lib/scene-render.js'
import {
  routerHtmlStatus, routerPrepareHtmlPreview, routerHtmlPreviewStatus, routerHtmlPreviewAsset,
} from '../index.js'
import { runProcess } from '../lib/media.js'

const require = createRequire(import.meta.url)
const logosRequire = createRequire(path.resolve(path.dirname(require.resolve('logos')), '../../package.json'))
const { SvelteEngine } = logosRequire('./dist/src/modules/views/engine.js')
const express = logosRequire('express')
const root = path.resolve(import.meta.dirname, '..')

test('saved HTML renders before preview, steps through cached frames, and regenerates after edits', { timeout: 60000 }, async t => {
  if (!(await routerHtmlStatus()).available) return t.skip('Chromium unavailable')
  try { await runProcess('ffmpeg', ['-version']) }
  catch { return t.skip('FFmpeg unavailable') }

  const directory = await mkdtemp(path.join(tmpdir(), 'creative-canvas-html-browser-'))
  let browser, server
  try {
    const scene = {
      protocol: 'thinkiac.scene', engine: 'web-html', type: 'html', duration: 1,
      source: { html: `<style>body{margin:0} i{position:absolute;left:10px;top:10px;width:20px;height:20px;background:red;animation:move 1s linear infinite}@keyframes move{to{transform:translateX(100px)}}</style><i></i><script>setTimeout(()=>document.querySelector('i').style.background='blue',80)</script>` },
    }
    const spec = {
      document: { width: 160, height: 90, fps: 10, duration: 1 },
      layers: [{ id: 'html', type: 'scene', scene, timing: { start: 0, duration: 1 } }],
    }
    const html = await new SvelteEngine(directory).render(
      path.join(root, 'views/Index.svelte'), 'creative-canvas__HtmlPreviewBrowser', {}, path.resolve(root, '..'),
    )
    const app = express()
    app.use(express.json({ limit: '2mb' }))
    app.use('/svelte-cache', express.static(directory))
    app.get('/', (_, res) => res.type('html').send(html))
    let listRequests = 0, detailRequests = 0
    app.get('/creative-canvas/api/projects', (req, res) => {
      listRequests++
      assert.equal(req.query.summary, '1')
      if (listRequests === 1) return res.status(503).end()
      res.json({ success: true, projects: [{ id: 'saved', name: 'Saved project', width: 160, height: 90 }] })
    })
    app.get('/creative-canvas/api/projects/saved', (_, res) => {
      detailRequests++
      res.json({ success: true, project: { id: 'saved', name: 'Saved project', spec } })
    })
    app.get('/creative-canvas/api/html-status', async (_, res) => res.json(await routerHtmlStatus()))
    let savedSource
    app.put('/creative-canvas/api/projects/saved', (req, res) => {
      savedSource = req.body.spec.pages[0].layers[0].scene.source.html
      res.json({ success: true, project: { id: 'saved', revision: 2 } })
    })
    const preparations = new Set()
    app.post('/creative-canvas/api/html-preview', async (req, res) => {
      const result = await routerPrepareHtmlPreview(req)
      if (result.token) preparations.add(result.token)
      res.json(result)
    })
    let releaseStatus
    const statusGate = new Promise(resolve => { releaseStatus = resolve })
    app.get('/creative-canvas/api/html-preview/:id/:token', async (req, res) => {
      await statusGate
      res.json(await routerHtmlPreviewStatus(req))
    })
    app.get('/creative-canvas/api/html-preview/:id/:token/:name', routerHtmlPreviewAsset)
    server = await new Promise(resolve => {
      const instance = app.listen(0, '127.0.0.1', () => resolve(instance))
    })
    browser = await launchChromium()
    const page = await browser.newPage()
    await page.addInitScript(() => {
      const play = HTMLMediaElement.prototype.play
      window.previewVideoPlays = 0
      HTMLMediaElement.prototype.play = function () {
        if (this.src.endsWith('/video')) window.previewVideoPlays++
        return play.call(this)
      }
    })
    const errors = [], videoResponses = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('response', response => {
      if (response.url().endsWith('/video')) videoResponses.push(response.status())
    })
    await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: 'domcontentloaded' })
    await page.getByRole('button', { name: 'Retry' }).click()
    const card = page.getByRole('button', { name: /Saved project/ })
    await card.waitFor()
    assert.equal(detailRequests, 0)
    await card.click()
    assert.equal(listRequests, 2)
    await page.waitForFunction(() => {
      const canvas = document.querySelector('canvas.lower-canvas')
      if (!canvas) return false
      const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
      // The status rectangle uses the light or dark surface token and covers
      // the HTML viewport while the project waits for its first render.
      return pixels[0] === 31 || pixels[0] === 236
    })
    assert.equal(detailRequests, 1)
    releaseStatus()

    const hasColor = ([channel, x]) => {
      const canvas = document.querySelector('canvas.lower-canvas')
      if (!canvas) return false
      const pixels = canvas.getContext('2d').getImageData(Math.round(canvas.width * x), Math.round(canvas.height * .2), 1, 1).data
      return pixels[channel] > 180 && pixels[2 - channel] < 60
    }
    await page.waitForFunction(hasColor, [0, .09])
    await page.locator('[aria-label="Timeline position"]').focus()
    await page.keyboard.press('ArrowRight')
    await page.waitForFunction(hasColor, [2, .2])
    await page.keyboard.press('ArrowLeft')
    await page.waitForFunction(hasColor, [0, .09])
    await page.locator('button[aria-label="Play"]').first().click()
    await page.waitForFunction(hasColor, [2, .4])
    assert.ok(videoResponses.some(code => code === 206 || code === 200))
    assert.ok(await page.evaluate(() => window.previewVideoPlays > 0))
    assert.equal(preparations.size, 1)

    await page.getByRole('navigation', { name: 'Editor tools' }).getByRole('button', { name: 'Layers' }).click()
    await page.locator('.layer-select').click()
    await page.getByRole('navigation', { name: 'Editor tools' }).getByRole('button', { name: 'Settings' }).click()
    await page.getByRole('button', { name: 'Edit HTML' }).click()
    const updatedSource = '<style>body{margin:0}i{display:block;margin:10px;width:20px;height:20px;background:red}</style><i></i>'
    await page.getByRole('textbox', { name: 'HTML document' }).fill(updatedSource)
    const saveRequest = page.waitForResponse(response => response.request().method() === 'PUT' && new URL(response.url()).pathname.endsWith('/projects/saved'))
    await page.getByRole('button', { name: 'Save changes' }).click()
    await page.locator('[aria-label="Timeline position"]').evaluate(el => {
      el.value = '0'
      el.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await page.waitForFunction(hasColor, [0, .09])
    assert.equal(preparations.size, 2)
    await saveRequest
    assert.equal(savedSource, updatedSource)
    assert.deepEqual(errors, [])
  } finally {
    await browser?.close()
    server?.closeAllConnections?.()
    await new Promise(resolve => server ? server.close(resolve) : resolve())
    await rm(directory, { recursive: true, force: true })
  }
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import puppeteer from 'puppeteer'
import { parseSpec } from '../lib/protocol.js'
import { filePickerProviderClientScript } from '../../file-manager/hooks/file-picker-provider.js'

const require = createRequire(import.meta.url)
const logosRequire = createRequire(path.resolve(path.dirname(require.resolve('logos')), '../../package.json'))
const { SvelteEngine } = logosRequire('./dist/src/modules/views/engine.js')
const express = logosRequire('express')
const multer = logosRequire('multer')
const root = path.resolve(import.meta.dirname, '..')

test('browser: insere, duplica e reproduz áudio externo e local mesmo com carregamento lento', { timeout: 60000 }, async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'creative-canvas-audio-'))
  const mediaGate = Promise.withResolvers()
  const assetId = 'a026f7aa-25ec-4314-946e-fcf255d71e4c'
  const audioUrl = 'https://www.myinstants.com/media/sounds/test.mp3'
  const clip = path.join(directory, 'local.wav')
  const sound = path.join(directory, 'test.mp3')
  let browser, server, saved, mediaRequests = 0, mediaUnavailable = false
  try {
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=duration=3', clip])
    execFileSync('ffmpeg', ['-v', 'error', '-i', clip, sound])
    const base64 = (await readFile(sound)).toString('base64')
    const workspace = path.resolve(root, '..')
    const engine = new SvelteEngine(directory)
    const html = await engine.render(path.join(root, 'views/Index.svelte'), 'creative-canvas__Audio', {}, workspace)
    const app = express()
    app.use(express.json({ limit: '5mb' }))
    app.use('/svelte-cache', express.static(directory))
    app.get('/', (_, res) => res.type('html').send(html))
    let uploadedFile
    let failNextList = false
    app.get('/view/file-manager/Picker', async (req, res) => {
      const source = path.join(workspace, 'file-manager/views/Picker.svelte')
      res.type('html').send(await engine.render(source, 'file_manager__Picker', req.query, workspace))
    })
    app.get('/file-manager/list', (_, res) => {
      if (failNextList) {
        failNextList = false
        return res.status(503).json({ success: false, error: 'Try again' })
      }
      const entries = uploadedFile ? [{ name: uploadedFile.originalname, type: 'file', mime: uploadedFile.mimetype }] : []
      res.json({ success: true, path: 'uploads', parent: '.', segments: ['uploads'], entries })
    })
    app.post('/file-manager/upload', multer().array('files'), (req, res) => {
      uploadedFile = req.files[0]
      failNextList = true
      res.json({ success: true, written: [`uploads/${uploadedFile.originalname}`] })
    })
    app.get('/file-manager/raw', (req, res) => {
      if (!uploadedFile || req.query.path !== `uploads/${uploadedFile.originalname}`) return res.sendStatus(404)
      res.type(uploadedFile.mimetype).send(uploadedFile.buffer)
    })
    app.get('/creative-canvas/api/projects', (_, res) => res.json({ success: true, projects: [] }))
    app.get('/creative-canvas/api/projects/project-1', (_, res) => res.json({ success: true, project: saved }))
    const save = (req, res) => {
      saved = { id: 'project-1', revision: (saved?.revision || 0) + 1, spec: parseSpec(req.body.spec) }
      res.json({ success: true, project: { id: saved.id, revision: saved.revision } })
    }
    app.post('/creative-canvas/api/projects', save)
    app.put('/creative-canvas/api/projects/project-1', save)
    app.get('/creative-canvas/api/sources', (_, res) => res.json({
      success: true, protocol: 'thinkiac.creative-canvas.sources/v1',
      sources: [{ id: 'myinstants-sounds', package: 'myinstants', label: 'MyInstants', searchEndpoint: '/myinstants/api/canvas/search', importEndpoint: '/myinstants/api/canvas/audio' }],
    }))
    app.get('/myinstants/api/canvas/search', (_, res) => res.json({ success: true, results: [{ title: 'Test sound', audioUrl }] }))
    app.post('/myinstants/api/canvas/audio', (_, res) => res.json({ success: true, audio: { name: 'test.mp3', base64 } }))
    app.post('/creative-canvas/api/media', (_, res) => res.json({ success: true, asset: { id: assetId, duration: 3 } }))
    app.get(`/creative-canvas/api/media/${assetId}`, async (_, res) => {
      mediaRequests++
      await mediaGate.promise
      if (res.destroyed) return
      if (mediaUnavailable) res.sendStatus(404)
      else res.sendFile(sound, { cacheControl: false, headers: { 'Cache-Control': 'no-store' } })
    })
    server = await new Promise(resolve => {
      const instance = app.listen(0, '127.0.0.1', () => resolve(instance))
    })
    browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] })
    const page = await browser.newPage()
    await page.setViewport({ width: 1280, height: 900 })
    const errors = []
    page.on('pageerror', error => errors.push(error.stack))
    page.setDefaultTimeout(8000)
    await page.evaluateOnNewDocument(() => {
      window.playedAudio = new Set()
      const createElement = document.createElement.bind(document)
      document.createElement = (tag, ...args) => {
        const element = createElement(tag, ...args)
        if (tag === 'audio') element.addEventListener('playing', () => window.playedAudio.add(element))
        return element
      }
    })
    const url = `http://127.0.0.1:${server.address().port}`
    await page.goto(url, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('.new-project')
    await page.click('.new-project')
    await page.click('.project-choices .primary')
    await page.click('.quick button:first-child')
    await page.waitForSelector('.editor')
    await page.waitForFunction(() => !document.querySelector('.stage .loading'))

    await page.click('.tools button[aria-label="Add"]')
    await page.click('.source-launch')
    await page.type('[aria-label="Search sounds"]', 'test')
    await page.click('.source-panel .search button')
    await page.waitForSelector('.source-results .primary')
    await page.click('.source-results .primary')
    await page.waitForFunction(() => document.querySelector('.layer-row')?.textContent.includes('Test sound'))
    await page.waitForFunction(() => document.querySelector('.notice')?.textContent.includes('was added'))
    assert.equal(await page.$('.source-panel'), null)
    await page.click('.notice')

    await page.click('.tools button[aria-label="Settings"]')
    const duplicate = '.inspector.panel-visible .object-actions button:first-child'
    await page.waitForSelector(duplicate, { visible: true })
    await page.click(duplicate)
    await page.waitForFunction(() => document.querySelectorAll('.track').length === 2)
    await page.click('.tools button[aria-label="Add"]')
    const input = await page.$('[aria-label="Upload video or audio"]')
    await input.uploadFile(clip)
    await page.waitForFunction(() => document.querySelectorAll('.track').length === 3)
    await page.click('.track .name[title="local.wav"]')
    await page.keyboard.down('Control')
    await page.keyboard.press('d')
    await page.keyboard.up('Control')
    await page.waitForFunction(() => document.querySelectorAll('.track').length === 4)
    assert.ok(mediaRequests > 0)
    mediaGate.resolve()

    await page.click('[aria-label="Play"]')
    await page.waitForFunction(() => {
      const playing = [...window.playedAudio].filter(element => !element.paused && element.currentTime > .1)
      return playing.filter(element => element.currentSrc.startsWith('data:audio/')).length === 2 &&
        playing.filter(element => element.currentSrc.includes('/api/media/')).length === 2
    })
    await page.click('[aria-label="Pause"]')
    await page.waitForFunction(() => document.querySelector('.project-title span').textContent === 'Saved')
    const copies = saved.spec.layers
    assert.equal(new Set(copies.map(layer => layer.id)).size, 4)
    assert.deepEqual(copies.map(layer => layer.assetId), [assetId, assetId, undefined, undefined])
    assert.equal(copies[2].src, copies[3].src)
    assert.deepEqual(copies[0].timing, copies[1].timing)
    assert.deepEqual(copies[2].timing, copies[3].timing)

    mediaUnavailable = true
    await page.goto(`${url}/?project=project-1`, { waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => document.querySelector('.notice')?.textContent.includes('Could not load audio'))
    assert.equal(await page.$('.stage .loading'), null)
    await page.click('.tools button[aria-label="Add"]')
    await page.click('[aria-label="Circle"]')
    await page.waitForFunction(() => document.querySelectorAll('.track').length === 5)

    // Enable the optional File Manager provider and upload through the same
    // input that was exercised above with the native file chooser.
    await page.click('.tools button[aria-label="Add"]')
    await page.addScriptTag({ content: filePickerProviderClientScript().replace(/^<script>|<\/script>$/g, '') })
    await page.$eval('[aria-label="Upload video or audio"]', input => input.click())
    const picker = await (await page.waitForSelector('iframe[title="File picker"]')).contentFrame()
    await picker.waitForSelector('.fp-upload:not(:disabled)')
    const upload = await picker.$('input[type="file"]')
    assert.ok((await upload.evaluate(input => input.accept)).split(',').includes('.mp3'))
    await upload.uploadFile(sound)
    await picker.waitForFunction(() => document.querySelector('[role="alert"]')?.textContent.includes('could not be refreshed'))
    await picker.click('.fp-empty button')
    await picker.waitForSelector('.fp-tile[title="test.mp3"].selected[aria-pressed="true"] .fp-badge')
    await page.setViewport({ width: 375, height: 667 })
    await page.evaluate(() => localStorage.setItem('agent:theme', 'light'))
    await picker.waitForSelector('.fp[data-theme="light"]')
    assert.ok(await picker.$eval('.fp-modal', modal => modal.scrollWidth <= modal.clientWidth))
    await picker.click('[aria-label="List"]')
    await picker.waitForSelector('.fp-row.selected[aria-pressed="true"] .fp-row-check')
    await picker.click('.fp-confirm')
    await page.waitForFunction(() => document.querySelectorAll('.track').length === 6)
    assert.ok(await page.$('.track .name[title="test.mp3"]'))
    await page.setViewport({ width: 1280, height: 900 })
    const settings = '.tools button[aria-label="Settings"]'
    if (await page.$eval(settings, button => button.getAttribute('aria-expanded')) === 'false') await page.click(settings)
    await page.click('.track .name[title="test.mp3"]')
    for (const [label, seconds] of [['Audio fade in (s)', .8], ['Audio fade out (s)', 1]]) {
      const input = await page.waitForSelector(`.inspector label ::-p-aria(${label})`, { visible: true })
      await input.evaluate((element, value) => {
        element.value = value
        element.dispatchEvent(new Event('change', { bubbles: true }))
      }, seconds)
    }
    await page.waitForFunction(() => document.querySelector('.project-title span').textContent === 'Saved')
    const audioLayer = saved.spec.layers.find(layer => layer.value === 'test.mp3')
    assert.equal(audioLayer.audioFadeIn, .8)
    assert.equal(audioLayer.audioFadeOut, 1)
    await page.click('[aria-label="Play"]')
    const hearFade = (minTime, maxTime) => page.waitForFunction((min, max) =>
      [...window.playedAudio].some(element => !element.paused && element.currentSrc.startsWith('data:audio/mpeg;') &&
        element.currentTime > min && element.currentTime < max && element.volume > .1 && element.volume < .8),
      {}, minTime, maxTime)
    await hearFade(.15, .55)
    await hearFade(2.3, 2.85)
    assert.deepEqual(errors, [])
  } finally {
    mediaGate.resolve()
    await browser?.close()
    server?.closeAllConnections?.()
    await new Promise(resolve => server ? server.close(resolve) : resolve())
    await rm(directory, { recursive: true, force: true })
  }
})

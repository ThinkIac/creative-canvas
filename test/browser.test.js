import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import puppeteer from 'puppeteer'
import { getIcon } from '../lib/catalog.js'
import { routerIcon } from '../index.js'
import { defaultSpec, parseSpec } from '../lib/protocol.js'
import { deleteProjectExport, listProjectExports, saveExport } from '../lib/export-history.js'

const require = createRequire(import.meta.url)
const logosRequire = createRequire(path.resolve(path.dirname(require.resolve('logos')), '../../package.json'))
const { SvelteEngine } = logosRequire('./dist/src/modules/views/engine.js')
const express = logosRequire('express')
const root = path.resolve(import.meta.dirname, '..')

test('browser: retângulo mantém a proporção após arrastar uma lateral e reabrir', { timeout: 60000 }, async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'creative-rectangle-'))
  let browser, server
  const id = '3af07b3e-09a1-4155-8387-7518cfcf4f03'
  let project = {
    id, name: 'Rectangle', revision: 1,
    spec: parseSpec({
      document: { name: 'Rectangle', width: 720, height: 1280 },
      canvas: { shape: 'square', background: { type: 'solid', color: '#ffffff' } },
      layers: [{ id: 'box', type: 'shape', shape: 'square', scale: .28, radius: 0, color: '#1a1a1a' }],
    }),
  }
  try {
    const html = await new SvelteEngine(directory).render(path.join(root, 'views/Index.svelte'), 'creative-canvas__Rectangle', {}, path.resolve(root, '..'))
    const app = express()
    app.use(express.json({ limit: '2mb' }))
    app.use('/svelte-cache', express.static(directory))
    app.get('/', (_, res) => res.type('html').send(html))
    app.get('/creative-canvas/api/projects', (_, res) => res.json({ success: true, projects: [project] }))
    app.put('/creative-canvas/api/projects/:id', (req, res) => {
      project = { ...project, revision: project.revision + 1, spec: parseSpec(req.body.spec) }
      res.json({ success: true, project: { id, revision: project.revision } })
    })
    server = await new Promise(resolve => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)) })
    browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] })
    const page = await browser.newPage()
    await page.setViewport({ width: 1024, height: 768 })
    await page.goto(`http://127.0.0.1:${server.address().port}/?project=${id}`)
    const shapeBounds = () => {
      const canvas = document.querySelector('canvas.lower-canvas')
      if (!canvas?.width || !canvas.height) return null
      const { width, height } = canvas
      const pixels = canvas.getContext('2d').getImageData(0, 0, width, height).data
      let left = width, top = height, right = 0, bottom = 0
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const index = (y * width + x) * 4
          if (pixels[index] !== 26 || pixels[index+1] !== 26 || pixels[index+2] !== 26 || pixels[index+3] !== 255) continue
          left = Math.min(left, x)
          right = Math.max(right, x + 1)
          top = Math.min(top, y)
          bottom = Math.max(bottom, y + 1)
        }
      }
      if (right <= left) return null
      const rect = canvas.getBoundingClientRect()
      return { right: rect.left + right * rect.width / width, centerY: rect.top + (top + bottom) * rect.height / height / 2,
        width: right - left, height: bottom - top }
    }
    await page.waitForFunction(shapeBounds)
    await page.click('canvas.upper-canvas')
    const before = await page.evaluate(shapeBounds)
    await page.mouse.move(before.right, before.centerY)
    await page.mouse.down()
    await page.mouse.move(before.right + before.width / 2, before.centerY, { steps: 8 })
    await page.mouse.up()
    await page.waitForFunction(() => document.querySelector('.project-title span').textContent === 'Saved')
    const after = await page.evaluate(shapeBounds)
    assert.ok(after.width > before.width * 1.4)
    assert.ok(Math.abs(after.height - before.height) <= 2)
    assert.ok(project.spec.layers[0].width > project.spec.layers[0].height)
    await page.reload()
    await page.waitForFunction(shapeBounds)
    const reloaded = await page.evaluate(shapeBounds)
    assert.ok(Math.abs(reloaded.width - after.width) <= 2)
    assert.ok(Math.abs(reloaded.height - after.height) <= 2)
  } finally {
    await browser?.close()
    server?.closeAllConnections?.()
    await new Promise(resolve => server ? server.close(resolve) : resolve())
    await rm(directory, { recursive: true, force: true })
  }
})

test('browser: exportações recentes do projeto aparecem e exigem confirmação para apagar', { timeout: 60000 }, async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'creative-export-browser-'))
  let browser, server
  try {
    const project = { id: '3af07b3e-09a1-4155-8387-7518cfcf4f01', name: 'Showcase', revision: 1, spec: defaultSpec() }
    const buffer = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aV+kAAAAASUVORK5CYII=', 'base64')
    const options = { projectId: project.id, destination: 'public', name: 'showcase.png', buffer }
    const previous = await saveExport(options, directory)
    const html = await new SvelteEngine(directory).render(path.join(root, 'views/Index.svelte'), 'creative-canvas__Exports', {}, path.resolve(root, '..'))
    const app = express()
    app.use(express.json({ limit: '1mb' }))
    app.use('/svelte-cache', express.static(directory))
    app.get('/', (_, res) => res.type('html').send(html))
    app.get('/creative-canvas/api/projects', (_, res) => res.json({ success: true, projects: [project] }))
    const historyPath = `/creative-canvas/api/projects/${project.id}/exports`
    app.get(historyPath, async (_, res) => res.json({ success: true, exports: await listProjectExports(project, directory) }))
    app.delete(`${historyPath}/:destination/:scope/:name`, async (req, res) =>
      res.json({ success: await deleteProjectExport(project, req.params, directory) }))
    app.post('/creative-canvas/api/export', async (req, res) => {
      assert.equal(req.body.spec.metadata.projectId, project.id)
      res.json({ success: true, ...await saveExport(options, directory) })
    })
    app.use(express.static(path.join(directory, 'public')))
    server = await new Promise(resolve => { const instance = app.listen(0, '127.0.0.1', () => resolve(instance)) })
    browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] })
    const page = await browser.newPage()
    await page.setViewport({ width: 390, height: 844 })
    const base = `http://127.0.0.1:${server.address().port}`
    await page.goto(`${base}/?project=${project.id}`)
    await page.waitForSelector('.editor .export-button')
    await page.click('.export-button')
    await page.waitForSelector('section[aria-label="Recent exports"] li')
    await page.click('.export-confirm')
    await page.waitForFunction(() => document.querySelectorAll('section[aria-label="Recent exports"] li').length === 2)
    const newest = 'section[aria-label="Recent exports"] li:first-child'
    const url = await page.$eval(`${newest} a`, element => element.href)
    assert.equal((await fetch(url)).status, 200)
    page.once('dialog', dialog => dialog.dismiss())
    await page.click(`${newest} button`)
    assert.equal((await listProjectExports(project, directory)).length, 2)
    page.once('dialog', dialog => dialog.accept())
    await page.click(`${newest} button`)
    await page.waitForFunction(() => document.querySelectorAll('section[aria-label="Recent exports"] li').length === 1)
    assert.equal((await fetch(url)).status, 404)
    assert.equal((await fetch(base + previous.url)).status, 200)
  } finally {
    await browser?.close()
    server?.closeAllConnections?.()
    await new Promise(resolve => server ? server.close(resolve) : resolve())
    await rm(directory, { recursive: true, force: true })
  }
})

test('browser: abre um criativo e permite adicionar texto e formas', { timeout: 60000 }, async () => {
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
    await page.click('.tools button[aria-label="Add"]')
    await page.click('.library button.asset:first-child')
    await page.click('.tools button[aria-label="Settings"]')
    await page.waitForSelector('.inspector select')
    const docked = await page.evaluate(() => {
      const stage = document.querySelector('.stage').getBoundingClientRect()
      const library = document.querySelector('.library').getBoundingClientRect()
      const inspector = document.querySelector('.inspector').getBoundingClientRect()
      return library.right <= stage.left && stage.right <= inspector.left
    })
    assert.ok(docked)
    await page.select('.inspector select', 'right')
    assert.equal(await page.$eval('.inspector select', el => el.value), 'right')
    await page.click('.tools button[aria-label="Layers"]')
    await page.waitForFunction(() => document.querySelectorAll('.layer-row').length === 1)
    await page.click('.tools button[aria-label="Add"]')
    await page.click('[aria-label="Circle"]')
    await page.click('.tools button[aria-label="Layers"]')
    await page.waitForFunction(() => document.querySelectorAll('.layer-row').length === 2).catch(async error => {
      const rows = await page.$$eval('.layer-row', elements => elements.map(element => element.textContent.trim()))
      throw new Error(`Expected text and circle layers. Found ${JSON.stringify(rows)}.`, { cause: error })
    })
    await page.click('.tools button[aria-label="Add"]')
    await page.click('.library button::-p-text(Icons)')
    await page.waitForSelector('.icon-grid button')
    await page.click('.icon-grid button')
    await page.waitForFunction(() => document.querySelectorAll('.layer-row').length === 3)
    assert.equal(await page.$('.stage .loading.error'), null)
    await page.click('.static-actions button')
    await page.$eval('[aria-label="Project duration"]', el => {el.value='3';el.dispatchEvent(new Event('change',{bubbles:true}))})
    await page.waitForSelector('.clip')
    const sourceZoom = await page.$('[aria-label="Zoom timeline"]')
    const zoomBox = await sourceZoom.boundingBox()
    await page.mouse.move(zoomBox.x + zoomBox.width / 2, zoomBox.y + zoomBox.height / 2)
    assert.equal(await sourceZoom.evaluate(element => getComputedStyle(element).cursor), 'ew-resize')
    await page.focus('[aria-label="Resize all tracks"]')
    for (let index = 0; index < 10; index++) await page.keyboard.press('ArrowUp')
    const trackLayout = await page.$$eval('.track', rows => rows.map(row => {
      const name = row.querySelector('.name').getBoundingClientRect()
      const options = row.querySelector('.track-options').getBoundingClientRect()
      const clip = row.querySelector('.clip').getBoundingClientRect()
      const arrow = row.querySelector('.trim').getBoundingClientRect()
      const track = row.getBoundingClientRect()
      return { name: {top:name.top,bottom:name.bottom}, options:{top:options.top,bottom:options.bottom}, clip:{top:clip.top,bottom:clip.bottom}, arrow:{top:arrow.top,bottom:arrow.bottom}, track:{top:track.top,bottom:track.bottom} }
    }))
    for (const [index, item] of trackLayout.entries()) {
      assert.ok(item.name.bottom <= item.track.bottom + 1)
      assert.ok(item.options.bottom <= item.track.bottom + 1)
      assert.ok(item.arrow.top >= item.clip.top - 1 && item.arrow.bottom <= item.clip.bottom + 1)
      if (index) assert.ok(item.track.top > trackLayout[index - 1].track.bottom)
    }
    const resizeHandle = await page.$('[aria-label="Resize timeline"]')
    const resizeBox = await resizeHandle.boundingBox()
    await page.mouse.move(resizeBox.x + resizeBox.width / 2, resizeBox.y + resizeBox.height / 2)
    await page.mouse.down()
    await page.mouse.move(resizeBox.x + resizeBox.width / 2, 0, { steps: 8 })
    await page.mouse.up()
    const topVisible = await page.$eval('[aria-label="Resize timeline"]', element => {
      const rect = element.getBoundingClientRect()
      const editor = element.closest('.editor').getBoundingClientRect()
      return rect.top >= editor.top && rect.bottom <= editor.bottom
    })
    assert.ok(topVisible)
    const grownHeight = await page.$eval('.timeline-body', element => element.getBoundingClientRect().height)
    const grownHandle = await resizeHandle.boundingBox()
    await page.mouse.move(grownHandle.x + grownHandle.width / 2, grownHandle.y + grownHandle.height / 2)
    await page.mouse.down()
    await page.mouse.move(grownHandle.x + grownHandle.width / 2, grownHandle.y + grownHandle.height / 2 + 90, { steps: 8 })
    await page.mouse.up()
    assert.ok(await page.$eval('.timeline-body', element => element.getBoundingClientRect().height) < grownHeight)
    await page.click('.track .name')
    await page.$eval('[aria-label="Layer speed"]', input => {input.value='8';input.dispatchEvent(new Event('change',{bubbles:true}))})
    await page.waitForFunction(() => document.querySelector('.clip.active .clip-select')?.textContent.includes('8×'))
    await page.$eval('[aria-label="Layer speed"]', input => {input.value='1';input.dispatchEvent(new Event('change',{bubbles:true}))})
    await page.waitForFunction(() => !document.querySelector('.clip.active .clip-select')?.textContent.includes('8×'))
    await page.click('.layer-timing .tabs button:nth-child(2)')
    await page.select('[aria-label="Entry animation"]','fade')
    await page.click('.layer-timing .tabs button:first-child')
    await page.$eval('[aria-label="Timeline position"]',el=>{el.value='1';el.dispatchEvent(new Event('input',{bubbles:true}));el.blur()})
    await page.keyboard.down('ArrowRight')
    await new Promise(resolve => setTimeout(resolve, 160))
    await page.keyboard.up('ArrowRight')
    const heldPosition = Number(await page.$eval('[aria-label="Timeline position"]', element => element.value))
    assert.ok(heldPosition >= 1.1)
    await page.$eval('[aria-label="Timeline position"]',el=>{el.value='1';el.dispatchEvent(new Event('input',{bubbles:true}))})
    await page.evaluate(()=>[...document.querySelectorAll('button')].find(el=>el.textContent==='Split at playhead').click())
    await page.waitForFunction(()=>document.querySelectorAll('.clip').length===4)
    await page.click('[aria-label="Play"]')
    await page.waitForSelector('[aria-label="Pause"]')
    await page.click('[aria-label="Pause"]')
    await page.click('.export-button')
    await page.waitForSelector('dialog[open]')
    const formatLabels = await page.$$eval('.format-options strong', options => options.map(option => option.textContent))
    assert.ok(formatLabels.includes('GIF'))
    await page.keyboard.press('Escape')
    await page.waitForSelector('dialog[open]', { hidden: true })
    page.once('dialog', dialog => dialog.dismiss())
    await page.click('.layer-row:first-child button[aria-label="Delete layer"]')
    assert.equal((await page.$$('.layer-row')).length, 4)
    page.once('dialog', dialog => dialog.accept())
    await page.click('.layer-row:first-child button[aria-label="Delete layer"]')
    await page.waitForFunction(()=>document.querySelectorAll('.layer-row').length===3)
    assert.deepEqual(errors, [])
  } finally {
    await browser?.close()
    server?.closeAllConnections?.()
    await new Promise(resolve => server ? server.close(resolve) : resolve())
    await rm(directory, { recursive: true, force: true })
  }
})

test('browser mobile: abre os elementos ao tocar em Add', { timeout: 60000 }, async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'creative-canvas-mobile-'))
  let browser, server
  try {
    const html = await new SvelteEngine(directory).render(path.join(root, 'views/Index.svelte'), 'creative-canvas__Mobile', {}, path.resolve(root, '..'))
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
    await page.setViewport({ width: 390, height: 844, isMobile: true })
    page.setDefaultTimeout(8000)
    await page.goto(`http://127.0.0.1:${server.address().port}`, { waitUntil: 'domcontentloaded' })
    await page.click('.new-project')
    await page.click('.project-choices .primary')
    await page.click('.quick button:first-child')
    await page.waitForFunction(() => !document.querySelector('.loading'))
    assert.equal(await page.$eval('.library', element => getComputedStyle(element).display), 'none')
    await page.click('.mobile-tools button:first-child')
    await page.waitForSelector('.library.mobile-open', { visible: true })
    const keepsCanvasVisible = await page.evaluate(() => {
      const stage = document.querySelector('.stage').getBoundingClientRect()
      const sheet = document.querySelector('.library').getBoundingClientRect()
      return stage.height > 0 && Math.abs(stage.bottom - sheet.top) <= 1
    })
    assert.ok(keepsCanvasVisible)
    await page.click('.library button.asset:first-child')
    await page.click('.mobile-tools button:nth-child(3)')
    await page.waitForSelector('.inspector textarea', { visible: true })
    await page.select('.inspector select', 'right')
    assert.equal(await page.$eval('.inspector select', el => el.value), 'right')
    await page.click('.mobile-tools button:nth-child(2)')
    await page.waitForFunction(() => document.querySelectorAll('.layer-row').length === 1)
    await page.click('.static-actions button')
    await page.waitForSelector('.clip', { visible: true })
    await page.click('.expand')
    await page.waitForSelector('.clip', { hidden: true })
    await page.waitForSelector('[aria-label="Timeline position"]', { visible: true })
  } finally {
    await browser?.close()
    server?.closeAllConnections?.()
    await new Promise(resolve => server ? server.close(resolve) : resolve())
    await rm(directory, { recursive: true, force: true })
  }
})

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
import { renderFrame } from '../lib/video-render.js'
import { parseSpec } from '../lib/protocol.js'
import sharp from 'sharp'

const require = createRequire(import.meta.url)
const logosRequire = createRequire(path.resolve(path.dirname(require.resolve('logos')), '../../package.json'))
const { SvelteEngine } = logosRequire('./dist/src/modules/views/engine.js')
const express = logosRequire('express')
const root = path.resolve(import.meta.dirname, '..')

test('browser: vídeo importado pinta a prévia pausada e após seek', { timeout: 60000 }, async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'creative-canvas-browser-'))
  let browser, server, saved
  try {
    const cwd = process.cwd()
    let media
    try {
      process.chdir(directory)
      media = await import('../lib/media.js?timeline-test')
    } finally {
      process.chdir(cwd)
    }
    const html = await new SvelteEngine(directory).render(path.join(root, 'views/Index.svelte'), 'creative-canvas__Browser', {}, path.resolve(root, '..'))
    const app = express()
    app.use(express.json({ limit: '5mb' }))
    app.use('/svelte-cache', express.static(directory))
    app.get('/', (_, res) => res.type('html').send(html))
    app.get('/creative-canvas/api/icons', (_, res) => res.json({ success: true, icons: [{ id: 'simple-icons:youtubeshorts', ...getIcon('simple-icons:youtubeshorts') }] }))
    app.get('/creative-canvas/api/icon', (req, res) => {
      const payload = routerIcon(req)
      if (payload.body !== undefined) return res.send(payload.body)
      res.json(payload)
    })
    app.get('/creative-canvas/api/projects', (_, res) => res.json({ success: true, projects: [] }))
    const save = (req, res) => {
      saved = { id: 'project-1', revision: (saved?.revision || 0) + 1, spec: parseSpec(req.body.spec) }
      res.json({ success: true, project: { id: saved.id, revision: saved.revision } })
    }
    app.post('/creative-canvas/api/projects', save)
    app.put('/creative-canvas/api/projects/project-1', save)
    app.post('/creative-canvas/api/media/separate-audio', async (req, res) => {
      try { res.json({ success: true, asset: await media.separateVideoAudio(req.body) }) }
      catch (error) { res.json({ success: false, error: error.message }) }
    })
    app.get('/creative-canvas/api/media/:id', (req, res) => res.type('audio/mpeg').sendFile(media.mediaPath(req.params.id)))
    server = await new Promise(resolve => {
      const instance = app.listen(0, '127.0.0.1', () => resolve(instance))
    })
    browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] })
    const page = await browser.newPage()
    const errors = []
    page.on('pageerror', error => { errors.push(error.message); console.error('Browser:', error.stack) })
    page.setDefaultTimeout(8000)
    await page.goto(`http://127.0.0.1:${server.address().port}`, { waitUntil: 'domcontentloaded' })
    await page.waitForSelector('.new-project')
    await page.click('.new-project')
    await page.click('.project-choices .primary')
    await page.click('.quick button:first-child')
    await page.waitForSelector('.editor')
    await page.waitForFunction(() => !document.querySelector('.loading'))
    const clip = path.join(directory, 'preview.webm')
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i',
      'color=c=red:s=90x160:d=2,drawbox=x=0:y=0:w=12:h=160:color=blue:t=fill',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-c:v', 'libvpx', '-c:a', 'libopus', '-shortest', '-y', clip])
    await page.click('.tools button:first-child')
    const input = await page.$('input[type="file"][accept^="video/"]')
    await input.uploadFile(clip)
    const hasRedFrame = () => {
      const canvas = document.querySelector('canvas.lower-canvas')
      if (!canvas) return false
      const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
      let red = 0, blue = 0
      for (let i = 0; i < pixels.length; i += 4) if (pixels[i] > 180 && pixels[i+1] < 70 && pixels[i+2] < 70) red++
      for (let i = 0; i < pixels.length; i += 4) if (pixels[i+2] > 180 && pixels[i] < 70) blue++
      const aspect = canvas.width / canvas.height
      const total = canvas.width * canvas.height
      return Math.abs(aspect - 9 / 16) < .02 && red > total * .8 && blue > total * .08
    }
    await page.waitForFunction(hasRedFrame)
    assert.equal(await page.$('[aria-label="Pause"]'), null)
    await page.$eval('[aria-label="Timeline position"]', el => {el.value='1';el.dispatchEvent(new Event('input',{bubbles:true}))})
    await page.waitForFunction(hasRedFrame)

    await page.$eval('[aria-label="Project duration"]', el => {el.value='3';el.dispatchEvent(new Event('change',{bubbles:true}))})
    await page.waitForFunction(() => document.querySelector('[aria-label="Timeline position"]').max === '3')
    const gap = await page.waitForSelector('.lane-seek')
    await gap.scrollIntoView()
    const lane = await gap.boundingBox()
    await page.mouse.click(lane.x + lane.width * .85, lane.y + lane.height / 2)
    const playhead = () => page.$eval('[aria-label="Timeline position"]', input => input.valueAsNumber)
    const gapTime = await playhead()
    assert.ok(Math.abs(gapTime - 2.55) < .03, `playhead after gap click: ${gapTime}`)
    await page.click('.clip-select')
    assert.equal(await playhead(), gapTime)

    const handle = await (await page.$('.trim.start')).boundingBox()
    await page.keyboard.down('Shift')
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2)
    await page.mouse.down()
    await page.mouse.move(handle.x + handle.width / 2 + lane.width * .1, handle.y + handle.height / 2, { steps: 5 })
    await page.mouse.up()
    await page.keyboard.up('Shift')
    await page.waitForFunction(() => document.querySelector('.project-title span').textContent === 'Saved')
    const trimmed = saved.spec.layers.find(layer => layer.type === 'video')
    assert.ok(Math.abs(trimmed.timing.start - .3) < .04)
    assert.equal(trimmed.timing.offset, trimmed.timing.start)
    assert.equal(trimmed.playbackRate ?? 1, 1)
    assert.equal(await playhead(), gapTime)

    const options = '.track-options summary[aria-label="Track options for preview.webm"]'
    await page.click(options)
    await page.click('.track-menu button::-p-text(Crop source)')
    const crop = await page.waitForSelector('section[aria-label="Crop source"] input')
    await crop.evaluate(input => { input.value = '20'; input.dispatchEvent(new Event('change', { bubbles: true })) })
    await page.waitForFunction(() => {
      const canvas = document.querySelector('canvas.lower-canvas')
      const pixel = canvas?.getContext('2d').getImageData(12, canvas.height / 2, 1, 1).data
      return pixel?.[0] > 180 && pixel[2] < 70
    })
    await page.waitForFunction(() => document.querySelector('.project-title span').textContent === 'Saved')
    assert.equal(saved.spec.layers[0].crop.left, .2)
    const exported = await sharp(await renderFrame(saved.spec, 1, 90)).raw().toBuffer({ resolveWithObject: true })
    // Contain adds a nine-pixel margin after cropping the original width.
    const pixel = (Math.floor(exported.info.height / 2) * exported.info.width + 11) * exported.info.channels
    const color = [...exported.data.subarray(pixel, pixel + 3)]
    assert.ok(color[0] > 180 && color[2] < 70, `exported crop at the left: ${color}`)

    await page.click('button::-p-text(Activate crop)')
    const overlay = 'section[aria-label="Visual crop"]'
    await page.waitForSelector(overlay)
    await page.waitForSelector('button[aria-pressed="true"]::-p-text(Crop active)')
    const sourceBox = await (await page.$(`${overlay} .source`)).boundingBox()
    const rightHandle = await (await page.$(`${overlay} [aria-label="Crop right edge"]`)).boundingBox()
    const x = rightHandle.x + rightHandle.width / 2, y = rightHandle.y + rightHandle.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x - sourceBox.width * .1, y, { steps: 5 })
    await page.mouse.up()
    await page.click(`${overlay} button::-p-text(Apply crop)`)
    await page.waitForSelector(overlay, { hidden: true })
    await page.waitForFunction(() => document.querySelector('.project-title span').textContent === 'Saved')
    const visuallyCropped = saved.spec.layers[0]
    assert.ok(Math.abs(visuallyCropped.crop.right - .1) < .015, JSON.stringify(visuallyCropped.crop))
    assert.equal(visuallyCropped.crop.reference.left, .2)
    assert.equal(visuallyCropped.scale, trimmed.scale)
    const fixedFrame = await renderFrame(saved.spec, 1, 90)
    const clippedRight = await sharp(fixedFrame).extract({ left: 77, top: 80, width: 1, height: 1 }).raw().toBuffer()
    assert.ok(clippedRight[0] > 230 && clippedRight[2] > 230)

    await page.keyboard.down('Shift')
    await page.click('canvas.upper-canvas')
    await page.keyboard.up('Shift')
    await page.waitForSelector(overlay)
    await page.keyboard.press('Escape')
    await page.waitForSelector(overlay, { hidden: true })

    await page.setViewport({ width: 390, height: 844 })
    if (!await page.$('.inspector.mobile-open')) await page.click('.mobile-tools button::-p-text(Edit layer)')
    await page.click('button::-p-text(Activate crop)')
    await page.waitForSelector(`${overlay} [aria-label="Crop bottom right corner"]`, { visible: true })
    assert.equal(await page.$('.inspector.mobile-open'), null)
    assert.ok(await page.$eval(overlay, element => element.scrollWidth <= element.clientWidth))
    await page.click(`${overlay} button::-p-text(Cancel)`)
    await page.setViewport({ width: 1024, height: 768 })

    await page.click(options)
    await page.click('.track-menu button::-p-text(Separate audio)')
    await page.waitForSelector('.waveform[data-state="ready"] path')
    await page.waitForFunction(() => document.querySelector('.project-title span').textContent === 'Saved')
    const [video, audio] = saved.spec.layers
    assert.equal(video.muted, true)
    assert.equal(audio.type, 'audio')
    assert.equal(audio.detachedFrom, video.id)
    assert.deepEqual(audio.timing, video.timing)

    const audioRow = `[data-track-id="${audio.id}"]`, videoRow = `[data-track-id="${video.id}"]`
    await page.$eval('[aria-label="Timeline position"]', input => {
      input.value = '2.6'
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await page.click(`${audioRow} .clip-select`)
    await page.keyboard.down('Shift')
    await page.click(`${videoRow} .clip-select`)
    await page.keyboard.up('Shift')
    assert.equal((await page.$$('.clip-select[aria-pressed="true"]')).length, 2)
    assert.equal(await playhead(), 2.6)
    await page.keyboard.down('Shift')
    await page.click(`${videoRow} .clip-select`)
    await page.keyboard.up('Shift')
    assert.ok(await page.$(`${audioRow} .clip-select[aria-pressed="true"]`))
    assert.equal(await page.$(`${videoRow} .clip-select[aria-pressed="true"]`), null)

    await page.setViewport({ width: 390, height: 844 })
    const trackOptions = await page.waitForSelector(`${audioRow} .track-options summary`, { visible: true })
    const optionsBox = await trackOptions.boundingBox()
    assert.ok(optionsBox.width >= 44 && optionsBox.height >= 44)
    await trackOptions.click()
    await page.click('.track-menu button::-p-text(Rename track)')
    const name = await page.waitForSelector(`${audioRow} input[aria-label="Rename track"]`, { visible: true })
    await name.type('Trilha principal')
    await name.press('Enter')
    await page.waitForSelector(`${audioRow} .name[title="Trilha principal"]`)
    await page.waitForFunction(() => document.querySelector('.project-title span').textContent === 'Saved')
    assert.equal(saved.spec.layers.find(layer => layer.id === audio.id).trackName, 'Trilha principal')
    assert.equal(saved.spec.layers.find(layer => layer.id === audio.id).value, audio.value)

    const order = () => page.$$eval('[data-track-id]', tracks => tracks.map(track => track.dataset.trackId))
    assert.deepEqual(await order(), [audio.id, video.id])
    const grip = await (await page.$(`${audioRow} .track-grip`)).boundingBox()
    const target = await (await page.$(`${videoRow} .track-grip`)).boundingBox()
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2)
    await page.mouse.down()
    await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 6 })
    await page.mouse.up()
    assert.deepEqual(await order(), [video.id, audio.id])
    await page.waitForFunction(() => document.querySelector('.project-title span').textContent === 'Saved')
    assert.deepEqual(saved.spec.layers.map(layer => layer.id), [audio.id, video.id])
    assert.deepEqual(errors, [])
  } finally {
    await browser?.close()
    server?.closeAllConnections?.()
    await new Promise(resolve => server ? server.close(resolve) : resolve())
    await rm(directory, { recursive: true, force: true })
  }
})


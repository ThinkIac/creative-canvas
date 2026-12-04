import { existsSync, readdirSync } from 'node:fs'
import { homedir, userInfo } from 'node:os'
import { join } from 'node:path'
import { fetchHtmlResource } from './html-resources.js'
import sharp from 'sharp'

const escapeScript = value => String(value || '').replace(/<\/script/gi, '<\\/script')
const escapeStyle = value => String(value || '').replace(/<\/style/gi, '<\\/style')
const pngData = buffer => `data:image/png;base64,${Buffer.from(buffer).toString('base64')}`

export function documentFor(scene, width, height) {
  if(scene.engine==='web-html') return scene.source.html
  const html = scene.type === 'text' ? `<div id="scene-text">${String(scene.source.text).replace(/[&<>]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[char]))}</div>` : scene.type === 'svg' ? scene.source.svg : scene.source.html
  const css = scene.type === 'html' ? scene.source.css : scene.type === 'text' ? '#scene-text{height:100%;display:grid;place-items:center;color:white;font:700 8vw system-ui;text-align:center;padding:8%;box-sizing:border-box}' : ''
  const script = scene.type === 'html' ? escapeScript(scene.source.js) : ''
  // CSP plus request interception makes generated source a visual sandbox: no
  // network, forms, plugins, or access to Runtime pages are available.
  return `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'; media-src 'none'; font-src data:; form-action 'none'; base-uri 'none'"><style>html,body{margin:0;width:100%;height:100%;overflow:hidden;background:transparent}#scene-root{width:${width}px;height:${height}px;overflow:hidden}${escapeStyle(css)}</style><main id="scene-root">${html}</main><script>${script}</script>`
}

export async function launchChromium() {
  let chromium
  try { chromium=(await import('playwright')).chromium }
  catch { throw new Error('HTML rendering requires the Playwright package and Chromium.') }
  const candidates = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    process.env.CHROME_PATH,
    process.env.PUPPETEER_EXECUTABLE_PATH,
  ].filter(Boolean)
  // With no explicit executable Playwright can use its bundled headless shell.
  candidates.push(undefined, chromium.executablePath())
  try { candidates.push((await import('puppeteer')).default.executablePath()) } catch {}
  const caches = [process.env.PUPPETEER_CACHE_DIR, join(homedir(), '.cache', 'puppeteer')]
  try { caches.push(join(userInfo().homedir, '.cache', 'puppeteer')) } catch {}
  for (const cache of new Set(caches.filter(Boolean))) {
    for (const binary of ['chrome-headless-shell', 'chrome']) {
      const directory = join(cache, binary)
      try {
        for (const version of readdirSync(directory).sort().reverse()) {
          candidates.push(join(directory, version, `${binary}-linux64`, binary))
        }
      } catch {}
    }
  }
  candidates.push('/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome')
  let launchError
  for (const executablePath of new Set(candidates)) {
    if (executablePath && !existsSync(executablePath)) continue
    try {
      return await chromium.launch({headless:true,executablePath,timeout:5000,args:['--disable-background-networking','--disable-component-update','--disable-default-apps']})
    } catch (error) { launchError = error }
  }
  const missing = launchError?.message.includes("Executable doesn't exist")
  const message = missing
    ? 'Chromium is missing on the server. Install it with npx playwright install chromium or configure PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH.'
    : 'Chromium could not start on the server. Check the browser installation and runtime permissions.'
  throw new Error(message, {cause:launchError})
}

// Reuse the browser between preview frames. Every request still gets its own
// context and the same resource restrictions as an export.
let previewBrowser
async function withPreviewBrowser(action) {
  let entry = previewBrowser
  if (!entry) {
    entry = { browser: launchChromium(), users: 0, timer: null }
    previewBrowser = entry
  }
  const remove = () => {
    if (previewBrowser === entry) previewBrowser = undefined
  }
  clearTimeout(entry.timer)
  entry.users++
  try {
    const browser = await entry.browser.catch(error => { remove(); throw error })
    if (!browser.isConnected()) {
      remove()
      throw new Error('Chromium disconnected. Retry the preview.')
    }
    return await action(browser)
  } finally {
    if (--entry.users === 0 && previewBrowser === entry) {
      entry.timer = setTimeout(() => {
        remove()
        void entry.browser.then(browser => browser.close()).catch(() => {})
      }, 5000)
      entry.timer.unref?.()
    }
  }
}

export async function chromiumAvailable() {
  try { return await withPreviewBrowser(() => true) }
  catch { return false }
}

async function renderWebSceneTimes(scene, width, height, times, warnings, preview = false, onFrame = null) {
  if (!scene || scene.protocol !== 'thinkiac.scene') throw new Error('Invalid HTML scene.')
  if (scene.type === 'svg') return Promise.all(times.map(async () => pngData(await sharp(Buffer.from(scene.source.svg)).resize(width,height,{fit:'fill'}).png().toBuffer())))
  if (!times.length) return []
  const capture = async browser => {
    const context=await browser.newContext({viewport:{width,height},deviceScaleFactor:preview ? Math.min(1, 720 / Math.max(width, height)) : 1,serviceWorkers:'block',acceptDownloads:false})
    try {
      await context.addInitScript(() => {
        window.open=()=>null
        for(const name of ['WebSocket','EventSource','RTCPeerConnection','Worker','SharedWorker'])try{Object.defineProperty(window,name,{value:undefined,configurable:false})}catch{}
        try{Object.defineProperty(navigator,'sendBeacon',{value:()=>false})}catch{}
      })
      const failures=[];let resourceCount=0,totalBytes=0
      await context.route('**/*', async route => {
        const request=route.request()
        if(scene.engine!=='web-html'||request.method()!=='GET'||request.isNavigationRequest()){await route.abort();return}
        if(++resourceCount>100){if(failures.length<3)failures.push('HTML exceeds 100 external resources');await route.abort();return}
        try {
          const resource=await fetchHtmlResource(request.url());totalBytes+=resource.body.length
          if(totalBytes>24*1024*1024)throw new Error('External resources exceed 24 MB')
          await route.fulfill({status:200,body:resource.body,headers:{'content-type':resource.contentType,'access-control-allow-origin':'*','cross-origin-resource-policy':'cross-origin'}})
        } catch(error) { if(failures.length<3)failures.push(`Resource ${request.url().slice(0,160)}: ${error.message}`);await route.abort() }
      })
      const page=await context.newPage()
      page.on('pageerror', error=>{if(failures.length<3)failures.push(`JavaScript: ${String(error.message).slice(0,250)}`)})
      if (onFrame) {
        await page.clock.install()
        await page.clock.pauseAt(new Date(Date.now() + 1000))
      }
      await page.setContent(documentFor(scene,width,height), { waitUntil: 'load', timeout: 15000 })
      await page.evaluate(() => document.fonts?.ready)
      const hasFrameHook = onFrame && await page.evaluate(() =>
        typeof window.renderScene === 'function' || typeof window.renderFrame === 'function')
      if (hasFrameHook) await page.clock.resume()
      let clockTime = 0
      const frames=[]
      for (const time of times) {
        let frameTimer
        const capturePose = async () => {
          const target = Math.round(time * 1000)
          if (onFrame && !hasFrameHook && target > clockTime) {
            await page.clock.runFor(target - clockTime)
            clockTime = target
          }
          await page.evaluate(async value => {
            if (typeof window.renderScene === 'function') await window.renderScene(value)
            else if (typeof window.renderFrame === 'function') await window.renderFrame(value)
            for (const animation of document.getAnimations()) {
              animation.pause()
              animation.currentTime = value * 1000
            }
          }, Math.max(0, Number(time)||0))
        }
        try {
          await Promise.race([capturePose(), new Promise((_, reject) => {
            frameTimer = setTimeout(() => reject(new Error('HTML frame timed out')), 10000)
            frameTimer.unref?.()
          })])
        } finally { clearTimeout(frameTimer) }
        if (failures.length && !warnings) throw new Error(failures.join('; '))
        const buffer = await page.screenshot({type:'png',omitBackground:true,timeout:10000})
        if (onFrame) await onFrame(buffer)
        else frames.push(pngData(buffer))
      }
      warnings?.push(...failures)
      return frames
    } finally { await context.close() }
  }
  if (preview) return withPreviewBrowser(capture)
  const browser = await launchChromium()
  try { return await capture(browser) }
  finally { await browser.close() }
}

export async function renderWebScene(scene, width, height, time = 0, warnings, preview = false) {
  return (await renderWebSceneTimes(scene,width,height,[time],warnings,preview))[0]
}

export async function resolveWebSceneLayers(spec, time = 0) {
  return Promise.all(spec.layers.map(async layer => layer.type === 'scene' && layer.visible !== false
    ? { ...layer, type: 'image', src: await renderWebScene(layer.scene, spec.document.width, spec.document.height, Math.max(0, time - (layer.timing?.start || 0)) * (layer.playbackRate || 1) + (layer.timing?.offset || 0)), width: 1, height: 1 }
    : layer))
}

export async function resolveWebSceneFrames(layers, width, height, duration, times) {
  const frames = times.map(() => [])
  for (const original of layers.filter(layer => layer.type === 'scene')) {
    const start = original.timing?.start || 0, length = original.timing?.duration ?? duration - start
    const indexes = times.map((time, index) => time >= start && time < start + length ? index : -1).filter(index => index >= 0)
    const images = await renderWebSceneTimes(original.scene, width, height, indexes.map(index => (times[index] - start) * (original.playbackRate || 1) + (original.timing?.offset || 0)))
    indexes.forEach((index, imageIndex) => frames[index].push({ ...original, type: 'image', src: images[imageIndex], width: 1, height: 1 }))
  }
  return frames
}

// Compute the visible extent after resizing so the bounds match the image
// sent to Fabric, including partially transparent edges and shadows.
export async function cropScenePreview(preview) {
  const image = sharp(Buffer.from(preview.split(',')[1], 'base64'))
  const { data, info: { width, height } } = await image
    .resize({ width: 720, height: 720, fit: 'inside', withoutEnlargement: true })
    .ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const crop = alphaBounds(data, width, height)
  const raw = { width, height, channels: 4 }
  if (!crop) {
    const empty = await sharp(data, { raw }).extract({ left: 0, top: 0, width: 1, height: 1 }).png().toBuffer()
    return { preview: pngData(empty), bounds: { x: .5, y: .5, width: 0, height: 0 } }
  }
  const buffer = await sharp(data, { raw }).extract(crop).png({ compressionLevel: 1 }).toBuffer()
  return {
    preview: pngData(buffer),
    bounds: {
      x: (crop.left + crop.width / 2) / width,
      y: (crop.top + crop.height / 2) / height,
      width: crop.width / width,
      height: crop.height / height,
    },
  }
}

export function alphaBounds(data, width, height) {
  let left = width, top = height, right = -1, bottom = -1
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] === 0) continue
      left = Math.min(left, x)
      top = Math.min(top, y)
      right = Math.max(right, x)
      bottom = Math.max(bottom, y)
    }
  }
  return right < 0 ? null : { left, top, width: right - left + 1, height: bottom - top + 1 }
}

export function captureHtmlFrames(scene, width, height, times, warnings, onFrame) {
  return renderWebSceneTimes(scene, width, height, times, warnings, true, onFrame)
}

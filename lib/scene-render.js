import sharp from 'sharp'

const escapeScript = value => String(value || '').replace(/<\/script/gi, '<\\/script')
const escapeStyle = value => String(value || '').replace(/<\/style/gi, '<\\/style')
const pngData = buffer => `data:image/png;base64,${Buffer.from(buffer).toString('base64')}`

function documentFor(scene, width, height) {
  const html = scene.type === 'text' ? `<div id="scene-text">${String(scene.source.text).replace(/[&<>]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[char]))}</div>` : scene.type === 'svg' ? scene.source.svg : scene.source.html
  const css = scene.type === 'html' ? scene.source.css : scene.type === 'text' ? '#scene-text{height:100%;display:grid;place-items:center;color:white;font:700 8vw system-ui;text-align:center;padding:8%;box-sizing:border-box}' : ''
  const script = scene.type === 'html' ? escapeScript(scene.source.js) : ''
  // CSP plus request interception makes generated source a visual sandbox: no
  // network, forms, plugins, or access to Runtime pages are available.
  return `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'; media-src 'none'; font-src data:; form-action 'none'; base-uri 'none'"><style>html,body{margin:0;width:100%;height:100%;overflow:hidden;background:transparent}#scene-root{width:${width}px;height:${height}px;overflow:hidden}${escapeStyle(css)}</style><main id="scene-root">${html}</main><script>${script}</script>`
}

async function chromium() {
  try { return (await import('playwright')).chromium }
  catch { throw new Error('Renderização HTML 2D requer o pacote Playwright/Chromium instalado.') }
}

export async function renderWebScene(scene, width, height, time = 0) {
  if (!scene || scene.protocol !== 'thinkiac.scene') throw new Error('Cena 2D inválida.')
  if (scene.type === 'svg') return pngData(await sharp(Buffer.from(scene.source.svg)).resize(width, height, { fit: 'fill' }).png().toBuffer())
  const browser = await (await chromium()).launch({ headless: true, args: ['--disable-background-networking', '--disable-component-update', '--disable-default-apps'] })
  try {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 })
    await page.route('**/*', route => route.abort())
    await page.setContent(documentFor(scene, width, height), { waitUntil: 'domcontentloaded', timeout: 5000 })
    await page.evaluate(value => {
      if (typeof window.renderScene === 'function') return window.renderScene(value)
      if (typeof window.renderFrame === 'function') return window.renderFrame(value)
    }, Math.max(0, Number(time) || 0))
    return pngData(await page.screenshot({ type: 'png', omitBackground: true }))
  } finally { await browser.close() }
}

// A video can have thousands of frames. Keep one isolated browser page per
// scene instead of launching Chromium for every frame.
async function renderWebSceneTimes(scene, width, height, times) {
  if (scene.type === 'svg') return Promise.all(times.map(() => renderWebScene(scene, width, height, 0)))
  const browser = await (await chromium()).launch({ headless: true, args: ['--disable-background-networking', '--disable-component-update', '--disable-default-apps'] })
  try {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 })
    await page.route('**/*', route => route.abort())
    await page.setContent(documentFor(scene, width, height), { waitUntil: 'domcontentloaded', timeout: 5000 })
    const frames = []
    for (const time of times) {
      await page.evaluate(value => {
        if (typeof window.renderScene === 'function') return window.renderScene(value)
        if (typeof window.renderFrame === 'function') return window.renderFrame(value)
      }, Math.max(0, Number(time) || 0))
      frames.push(pngData(await page.screenshot({ type: 'png', omitBackground: true })))
    }
    return frames
  } finally { await browser.close() }
}

export async function resolveWebSceneLayers(spec, time = 0) {
  return Promise.all(spec.layers.map(async layer => layer.type === 'scene' && layer.visible !== false
    ? { ...layer, type: 'image', src: await renderWebScene(layer.scene, spec.document.width, spec.document.height, Math.max(0, time - (layer.timing?.start || 0))), width: 1, height: 1 }
    : layer))
}

export async function resolveWebSceneFrames(layers, width, height, duration, times) {
  const frames = times.map(() => [])
  for (const original of layers.filter(layer => layer.type === 'scene')) {
    const start = original.timing?.start || 0, length = original.timing?.duration ?? duration - start
    const indexes = times.map((time, index) => time >= start && time < start + length ? index : -1).filter(index => index >= 0)
    const images = await renderWebSceneTimes(original.scene, width, height, indexes.map(index => times[index] - start))
    indexes.forEach((index, imageIndex) => frames[index].push({ ...original, type: 'image', src: images[imageIndex], width: 1, height: 1 }))
  }
  return frames
}

import { createHash, randomUUID } from 'node:crypto'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { alphaBounds, captureHtmlFrames } from './scene-render.js'
import { runProcess } from './media.js'

const entries = new Map()
const cacheDirectory = join(tmpdir(), 'creative-canvas-html-previews')
const idleTime = 30 * 60 * 1000
let queue = Promise.resolve()

function touch(entry) {
  clearTimeout(entry.expiry)
  if (entry.state === 'rendering') return
  entry.expiry = setTimeout(() => {
    entries.delete(entry.id)
    void rm(entry.directory, { recursive: true, force: true }).catch(() => {})
  }, entry.state === 'error' ? 15000 : idleTime)
  entry.expiry.unref?.()
}

function frameName(index) {
  return `frame-${String(index).padStart(6, '0')}.png`
}

async function render(entry, scene, width, height, fps, startFrame, count) {
  const warnings = []
  await mkdir(entry.directory, { recursive: true, mode: 0o700 })
  let index = 0, bounds, viewport
  await captureHtmlFrames(scene, width, height, Array.from({ length: count }, (_, frame) => (startFrame + frame) / fps), warnings, async buffer => {
    const { data, info } = await sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    viewport = info
    const current = alphaBounds(data, info.width, info.height)
    if (current) {
      if (!bounds) bounds = { ...current }
      else {
        const right = Math.max(bounds.left + bounds.width, current.left + current.width)
        const bottom = Math.max(bounds.top + bounds.height, current.top + current.height)
        bounds.left = Math.min(bounds.left, current.left)
        bounds.top = Math.min(bounds.top, current.top)
        bounds.width = right - bounds.left
        bounds.height = bottom - bounds.top
      }
    }
    await writeFile(join(entry.directory, frameName(index++)), buffer)
  })
  const crop = bounds || { left: 0, top: 0, width: 1, height: 1 }
  const { left, top, width: cropWidth, height: cropHeight } = crop
  if (cropWidth !== viewport.width || cropHeight !== viewport.height) {
    for (let frame = 0; frame < count; frame++) {
      const path = join(entry.directory, frameName(frame))
      const cropped = await sharp(path).extract(crop).png({ compressionLevel: 1 }).toBuffer()
      await writeFile(path, cropped)
    }
  }
  await runProcess('ffmpeg', [
    '-v', 'error', '-threads', '1', '-framerate', String(fps), '-i', join(entry.directory, 'frame-%06d.png'),
    '-filter_threads', '1', '-pix_fmt', 'yuva420p',
    '-an', '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '6',
    '-b:v', '0', '-crf', '25', '-threads', '2', join(entry.directory, 'preview.webm'),
  ], 10 * 60 * 1000)
  entry.result = {
    width: cropWidth, height: cropHeight, fps, startFrame, count, warnings,
    bounds: bounds ? {
      x: (left + cropWidth / 2) / viewport.width, y: (top + cropHeight / 2) / viewport.height,
      width: cropWidth / viewport.width, height: cropHeight / viewport.height,
    } : { x: .5, y: .5, width: 0, height: 0 },
  }
  entry.state = 'ready'
}

export function prepareHtmlPreview(scene, { width, height, fps }, duration, offset = 0) {
  // Clips inside the source duration share the original render. Clips that
  // start beyond it capture only their own window instead of hours of lead-in.
  const startFrame = offset > scene.duration ? Math.floor(offset * fps) : 0
  const count = Math.max(1, Math.ceil(duration * fps) - startFrame)
  const id = createHash('sha256').update(JSON.stringify([scene.engine, scene.source, width, height, fps, startFrame, count])).digest('hex')
  if (!entries.has(id)) {
    const entry = { id, token: randomUUID(), directory: join(cacheDirectory, randomUUID()), state: 'rendering' }
    entries.set(id, entry)
    queue = queue.then(async () => {
      try { await render(entry, scene, width, height, fps, startFrame, count) }
      catch (error) {
        entry.state = 'error'
        entry.error = error.message
        await rm(entry.directory, { recursive: true, force: true }).catch(() => {})
      } finally { touch(entry) }
    })
  }
  return entryStatus(entries.get(id))
}

function entryStatus(entry) {
  touch(entry)
  return { id: entry.id, token: entry.token, state: entry.state, error: entry.error, ...entry.result }
}

function lookup(id, token) {
  const entry = entries.get(id)
  if (!entry || entry.token !== token) throw new Error('HTML preview expired.')
  return entry
}

export function htmlPreviewStatus(id, token) {
  return entryStatus(lookup(id, token))
}

export function htmlPreviewAsset(id, token, name) {
  const entry = lookup(id, token)
  if (entry.state !== 'ready') throw new Error('HTML preview is rendering.')
  touch(entry)
  if (name === 'video') return { path: join(entry.directory, 'preview.webm'), mime: 'video/webm' }
  if (!/^\d{1,6}$/.test(name) || Number(name) >= entry.result.count) throw new Error('Invalid frame.')
  return { path: join(entry.directory, frameName(Number(name))), mime: 'image/png' }
}

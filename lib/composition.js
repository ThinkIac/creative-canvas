import { createRequire } from 'node:module'
import { Worker } from 'node:worker_threads'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { accessSync, constants } from 'node:fs'
import { dirname, join } from 'node:path'
import { layerAtTime } from './time.js'

const require = createRequire(import.meta.url)
const packageEntry = () => {
  try { return require.resolve('motion-canvas') } catch {
    // Runtime packages are loaded from their own directory rather than npm.
    const local = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'motion-canvas', 'index.js')
    try { accessSync(local, constants.R_OK); return local } catch { return null }
  }
}

/**
 * Reports optional composition renderers without loading their code. This keeps
 * an imported CreativeSpec safe even when a project dependency is absent.
 */
export function compositionRendererStatus(spec) {
  const requested = new Set((spec?.layers || []).filter(layer => layer.type === 'composition').map(layer => layer.renderer))
  return [...requested].map(renderer => {
    if (renderer !== 'motion-canvas') return { renderer, available: false, reason: 'Renderizador não reconhecido' }
    try {
      const entry = packageEntry()
      if (!entry) throw new Error('not installed')
      return { renderer, available: true, package: 'motion-canvas', entry }
    } catch {
      return { renderer, available: false, package: 'motion-canvas', reason: 'Instale o pacote motion-canvas para visualizar esta composição.' }
    }
  })
}

/** Runs only the trusted package adapter in a constrained worker. */
function motionSource(layer, time, duration) {
  const start = layer.timing?.start || 0
  const rate = layer.playbackRate || 1
  const span = layer.timing?.duration ?? Math.max(0, duration - start)
  return {
    layer: { ...layer, timing: { ...layer.timing, start: 0, duration: span * rate, offset: 0 } },
    time: Math.max(0, time - start) * rate + (layer.timing?.offset || 0),
  }
}

export async function resolveMotionCanvasLayer(layer, width, height, time, duration) {
  const entry = packageEntry()
  if (!entry) return { ...layer, compositionUnavailable: true }
  return await new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./motion-worker.js', import.meta.url), {
      workerData: { entry: pathToFileURL(entry).href, ...motionSource(layer, time, duration), width, height, duration },
      execArgv: process.execArgv.filter(arg => !arg.startsWith('--input-type')),
      resourceLimits: { maxOldGenerationSizeMb: 96, maxYoungGenerationSizeMb: 16, stackSizeMb: 2 },
    })
    const timer = setTimeout(() => { worker.terminate(); reject(new Error('Tempo máximo da composição Motion Canvas excedido')) }, 5000)
    worker.once('message', result => { clearTimeout(timer); worker.terminate(); result?.error ? reject(new Error(result.error)) : resolve({ ...layer, compositionSvg: String(result.svg || '') }) })
    worker.once('error', error => { clearTimeout(timer); reject(error) })
    worker.once('exit', code => { if (code && code !== 1) { clearTimeout(timer); reject(new Error(`Worker Motion Canvas encerrou (${code})`)) } })
  })
}

export async function resolveCompositionLayers(spec, time = 0) {
  return Promise.all(spec.layers.map(layer => layer.type === 'composition'
    ? resolveMotionCanvasLayer(layer, spec.document.width, spec.document.height, time, spec.document.duration || 1)
    : layer))
}

/** Resolves all animation frames in one worker, avoiding a worker per frame. */
export async function resolveMotionCanvasFrames(layers, width, height, duration, times) {
  const entry = packageEntry(), compositions = layers.filter(layer => layer.type === 'composition')
  if (!compositions.length) return times.map(() => new Map())
  if (!entry) return times.map(() => new Map(compositions.map(layer => [layer.id, { ...layer, compositionUnavailable: true }])))
  const sources = new Map(compositions.map(layer => [layer.id, layer]))
  const requests = times.flatMap((time, frame) => compositions.map(layer => ({ frame, id: layer.id, ...motionSource(layerAtTime(layer, time, duration), time, duration) })))
  return await new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./motion-worker.js', import.meta.url), {
      workerData: { entry: pathToFileURL(entry).href, width, height, duration: duration || 1, requests },
      execArgv: process.execArgv.filter(arg => !arg.startsWith('--input-type')),
      resourceLimits: { maxOldGenerationSizeMb: 96, maxYoungGenerationSizeMb: 16, stackSizeMb: 2 },
    })
    const timer = setTimeout(() => { worker.terminate(); reject(new Error('Tempo máximo das composições Motion Canvas excedido')) }, 15000)
    worker.once('message', result => {
      clearTimeout(timer); worker.terminate()
      if (result?.error || !Array.isArray(result?.svgs)) return reject(new Error(result?.error || 'Resultado Motion Canvas inválido'))
      const frames = times.map(() => new Map())
      requests.forEach((request, index) => frames[request.frame].set(request.id, { ...layerAtTime(sources.get(request.id), times[request.frame], duration), compositionSvg: String(result.svgs[index] || '') }))
      resolve(frames)
    })
    worker.once('error', error => { clearTimeout(timer); reject(error) })
  })
}

export function compositionUnavailableSvg(layer, width, height) {
  const x = layer.x * width, y = layer.y * height, size = Math.min(width, height) * layer.scale
  const label = 'Motion Canvas indisponível'
  return `<g data-composition-unavailable="true" transform="translate(${x} ${y}) rotate(${layer.rotation})"><rect x="${-size / 2}" y="${-size / 2}" width="${size}" height="${size * .56}" rx="16" fill="#171717" stroke="#f59e0b" stroke-width="3"/><path d="M${-size*.28} ${-size*.12}h${size*.56}M${-size*.28} 0h${size*.38}M${-size*.28} ${size*.12}h${size*.48}" stroke="#fbbf24" stroke-width="5" stroke-linecap="round"/><text x="0" y="${size*.22}" text-anchor="middle" fill="#fef3c7" font-family="system-ui" font-size="${Math.max(12, size*.07)}">${label}</text></g>`
}

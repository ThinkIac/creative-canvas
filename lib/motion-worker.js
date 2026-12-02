import { parentPort, workerData } from 'node:worker_threads'

try {
  const adapter = await import(workerData.entry)
  if (Array.isArray(workerData.requests)) {
    parentPort.postMessage({ svgs: workerData.requests.map(request => adapter.renderMotionCanvasSvg(request.layer, workerData.width, workerData.height, request.time, workerData.duration)) })
  } else {
    const svg = adapter.renderMotionCanvasSvg(workerData.layer, workerData.width, workerData.height, workerData.time, workerData.duration)
    parentPort.postMessage({ svg })
  }
} catch (error) {
  parentPort.postMessage({ error: String(error?.message || error) })
}

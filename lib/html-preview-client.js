const endpoint = '/creative-canvas/api/html-preview'

async function previewRequest(url, options) {
  const response = await fetch(url, options)
  if (!response.ok) throw new Error(`HTML preview request failed (${response.status}).`)
  const result = await response.json()
  if (!result.success || result.state === 'error') throw new Error(result.error || 'HTML preview unavailable.')
  return result
}

export async function loadHtmlPreview(document, scene, duration, signal, offset = 0) {
  let result = await previewRequest(endpoint, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ document, scene, duration, offset }), signal,
  })
  const url = `${endpoint}/${result.id}/${result.token}`
  while (result.state === 'rendering') {
    await new Promise(resolve => setTimeout(resolve, 800))
    result = await previewRequest(url, { signal })
  }
  return { ...result, url, videoUrl: `${url}/video` }
}

export function htmlFrameIndex(preview, time) {
  return Math.min(preview.count - 1, Math.max(0, Math.round(time * preview.fps) - preview.startFrame))
}

export async function htmlPreviewExpired(preview, signal) {
  try {
    const response = await fetch(preview.url, { signal })
    return response.ok && (await response.json()).success === false
  } catch { return false }
}

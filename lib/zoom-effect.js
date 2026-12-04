const clamp = (value, min, max) => Math.max(min, Math.min(max, Number(value)))
const number = (value, fallback) => Number.isFinite(Number(value)) ? Number(value) : fallback

export function normalizeZoomEffects(input, duration) {
  let end = 0
  const ids = new Set()
  return (Array.isArray(input) ? input : []).slice(0, 100).map((effect, index) => ({
    id: String(effect?.id || `zoom-${index + 1}`).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40),
    start: clamp(number(effect?.start, 0), 0, duration),
    duration: clamp(number(effect?.duration, 0), 0, duration),
    zoom: clamp(number(effect?.zoom, 2), 1, 8),
    x: clamp(number(effect?.x, .5), 0, 1), y: clamp(number(effect?.y, .5), 0, 1),
    enter: clamp(number(effect?.enter, 0), 0, 30), exit: clamp(number(effect?.exit, 0), 0, 30),
    keyframes: (Array.isArray(effect?.keyframes) ? effect.keyframes : []).slice(0, 120).map(frame => ({time: clamp(number(frame?.time, 0), 0, 600), zoom: clamp(number(frame?.zoom, 2), 1, 8), x: clamp(number(frame?.x, .5), 0, 1), y: clamp(number(frame?.y, .5), 0, 1)})).sort((a,b)=>a.time-b.time),
  })).sort((a,b)=>a.start-b.start).filter(effect => {
    effect.start = Math.max(effect.start, end)
    effect.duration = Math.min(effect.duration, duration - effect.start)
    if (!effect.id || ids.has(effect.id) || effect.duration <= 0) return false
    ids.add(effect.id)
    end = effect.start + effect.duration
    return true
  })
}

export function zoomAtTime(effects, time) {
  const effect = (effects || []).find(item => time >= item.start && time < item.start + item.duration)
  if (!effect) return { zoom: 1, x: .5, y: .5 }
  const local = time - effect.start
  const frames = effect.keyframes || []
  let pose = { zoom: effect.zoom, x: effect.x, y: effect.y }
  if (frames.length) {
    let left = frames[0], right = frames[frames.length - 1]
    for (let i = 1; i < frames.length; i++) if (local <= frames[i].time) { left = frames[i-1]; right = frames[i]; break }
    if (local <= frames[0].time) right = left = frames[0]
    const t = left === right ? 0 : clamp((local-left.time)/(right.time-left.time || 1), 0, 1)
    pose = Object.fromEntries(['zoom','x','y'].map(key => [key, left[key] + (right[key]-left[key])*t]))
  }
  const fade = Math.min(1, effect.enter ? local/effect.enter : 1, effect.exit ? (effect.duration-local)/effect.exit : 1)
  const smooth = fade*fade*(3-2*fade)
  const zoom = 1+(pose.zoom-1)*smooth
  // Interpolate zoom and translation together. The destination itself stays
  // fixed during a fade instead of easing through a centered zoom first.
  const half = .5 / pose.zoom
  const shift = pose.zoom * smooth / zoom
  return {
    zoom,
    x: .5 + (clamp(pose.x,half,1-half) - .5) * shift,
    y: .5 + (clamp(pose.y,half,1-half) - .5) * shift,
  }
}

// The same camera mapping is used by Fabric and the SVG renderer.
export function zoomTransform(camera, width, height) {
  return [camera.zoom, 0, 0, camera.zoom,
    width * (.5 - camera.x * camera.zoom), height * (.5 - camera.y * camera.zoom)]
}

export const MIN_PLAYBACK_RATE = .01
export const MAX_PROJECT_DURATION = 600

export function trimLayer(layer, edge, delta, documentDuration, fps = 30) {
  const start = layer.timing?.start || 0
  const length = layer.timing?.duration ?? Math.max(0, documentDuration - start)
  const maxTrim = Math.max(0, length - 1 / fps)
  const fromStart = edge === 'start'
  const amount = Math.min(maxTrim, Math.max(0, fromStart ? delta : -delta))
  const offset = layer.timing?.offset || 0
  return {
    ...layer.timing,
    start: start + (fromStart ? amount : 0),
    duration: length - amount,
    offset: offset + (fromStart ? amount * (layer.playbackRate || 1) : 0),
  }
}

export function retimeLimits(layer, documentDuration, fps = 30, start = layer.timing?.start || 0) {
  const layerStart = layer.timing?.start || 0
  const length = layer.timing?.duration ?? Math.max(0, documentDuration - layerStart)
  const sourceDuration = length * (layer.playbackRate || 1)
  const minDuration = Math.min(length, 1 / fps)
  const maxDuration = Math.min(sourceDuration / MIN_PLAYBACK_RATE, MAX_PROJECT_DURATION - start)
  return {
    sourceDuration,
    minDuration,
    maxDuration,
    minRate: maxDuration > 0 ? Math.max(MIN_PLAYBACK_RATE, sourceDuration / maxDuration) : MIN_PLAYBACK_RATE,
    maxRate: minDuration > 0 ? sourceDuration / minDuration : 0,
  }
}

export function speedLayer(layer, rate, documentDuration, fps = 30) {
  const speed = Number(rate)
  const limits = retimeLimits(layer, documentDuration, fps)
  if (!Number.isFinite(speed) || !limits.sourceDuration || speed < MIN_PLAYBACK_RATE || speed > limits.maxRate * (1 + 1e-10)) {
    throw new Error('Speed must be at least 0.01× and leave at least one frame on the timeline.')
  }
  if (speed < limits.minRate * (1 - 1e-10)) {
    throw new Error('The resulting layer exceeds the 600-second project limit.')
  }
  return retimeLayer(layer, limits.sourceDuration / speed, documentDuration, fps, layer.timing?.start || 0, speed)
}

export function retimeLayer(layer, duration, documentDuration, fps = 30, start = layer.timing?.start || 0, exactRate) {
  const limits = retimeLimits(layer, documentDuration, fps, start)
  if (!limits.sourceDuration || !Number.isFinite(duration) || duration <= 0 ||
      duration < limits.minDuration * (1 - 1e-10) || duration > limits.maxDuration * (1 + 1e-10)) {
    throw new Error('Duration must fit between one frame and the maximum length of this clip.')
  }
  const rate = exactRate ?? Math.max(MIN_PLAYBACK_RATE, limits.sourceDuration / duration)
  const factor = (layer.playbackRate || 1) / rate
  const animation = { ...layer.animation }
  for (const key of ['duration', 'enterDuration', 'exitDuration', 'period']) {
    if (animation[key] != null) animation[key] *= factor
  }
  const keyframes = (layer.keyframes || []).map(frame => ({ ...frame, time: frame.time * factor }))
  const motion = layer.model3d?.motion
  return {
    ...layer,
    playbackRate: rate,
    timing: { ...layer.timing, start, duration },
    animation,
    keyframes,
    ...(motion ? {model3d:{...layer.model3d, motion:{...motion, period:motion.period * factor}}} : {}),
  }
}

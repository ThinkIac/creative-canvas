import { layerAtTime } from './time.js'
import { modelPoseAt } from './model3d.js'

export function keyframeAt(layer, time, duration) {
  const start = layer.timing?.start || 0
  const length = layer.timing?.duration ?? Math.max(0, duration - start)
  const localTime = Math.max(0, Math.min(length, time - start))
  const pose = layerAtTime({ ...layer, animation: {} }, start + localTime, duration)
  const existing = (layer.keyframes || []).find(frame => Math.abs(frame.time - localTime) < .001)
  return {
    ...existing,
    time: localTime,
    x: pose.x,
    y: pose.y,
    scale: pose.scale,
    rotation: pose.rotation,
    opacity: pose.opacity,
    ...(layer.type === 'model3d' ? {
      pose: modelPoseAt({ ...layer, model3d: { ...layer.model3d, motion: { type: 'none' } } }, start + localTime),
    } : {}),
  }
}

export function upsertKeyframe(layer, frame) {
  const frames = layer.keyframes || []
  const exists = frames.some(item => Math.abs(item.time - frame.time) < .001)
  if (!exists && frames.length >= 120) throw new Error('This layer already has 120 keyframes.')
  return [...frames.filter(item => Math.abs(item.time - frame.time) >= .001), frame].sort((a, b) => a.time - b.time)
}

// Apply the user's displayed-pose delta to the interpolated keyframe.
export function keyframeFromTransform(layer, transformed, time, duration, opacity) {
  const dx = transformed.x - layer.x
  const dy = transformed.y - layer.y
  const rotation = transformed.rotation - layer.rotation
  const scale = transformed.scale / (layer.scale || 1)
  const changed = Math.abs(dx) > 1e-6 || Math.abs(dy) > 1e-6 ||
    Math.abs(rotation) > 1e-6 || Math.abs(scale - 1) > 1e-6 || opacity !== undefined
  if (!changed) return null
  const frame = keyframeAt(layer, time, duration)
  frame.x += dx
  frame.y += dy
  frame.rotation += rotation
  frame.scale *= scale
  if (opacity !== undefined) frame.opacity = Number(opacity)
  return frame
}

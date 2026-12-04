// The document stores only named, bounded data; no executable animation code.
import { eases } from 'animejs'

export const EASES = Object.freeze(['linear', 'inQuad', 'outQuad', 'inOutQuad', 'inCubic', 'outCubic', 'inOutCubic', 'inSine', 'outSine', 'inOutSine', 'outBack', 'outBounce', 'outElastic'])
export const normalizeEase = value => EASES.includes(value) ? value : 'linear'
export const easeAt = (name, progress) => eases[normalizeEase(name)](Math.max(0, Math.min(1, progress)))

// Effects operate on a frame, not on a running clock, so seeks and exports agree.
export function applyMotion(state, animation, local, enter, exit) {
  let { x, y, scale, rotation, opacity } = state
  const intensity = Math.max(0, Math.min(2, animation.intensity ?? 1))
  for (const [preset, progress] of [[animation.enter, enter], [animation.exit, exit]]) {
    const remaining = 1 - progress
    if (preset === 'rise') { y += .15 * intensity * remaining; opacity *= progress }
    if (preset === 'pop') { scale *= 1 - .5 * intensity * remaining; opacity *= progress }
    if (preset === 'spin') { rotation -= 90 * intensity * remaining; scale *= 1 - .4 * intensity * remaining; opacity *= progress }
  }
  const period = Math.max(Number.EPSILON, animation.period ?? 2)
  const wave = Math.sin(Math.PI * 2 * Math.max(0, local) / period)
  if (animation.continuous === 'float') y += .025 * intensity * wave
  if (animation.continuous === 'pulse') scale *= 1 + .08 * intensity * wave
  if (animation.continuous === 'swing') rotation += 8 * intensity * wave
  return { x, y, scale: Math.max(.001, scale), rotation, opacity }
}

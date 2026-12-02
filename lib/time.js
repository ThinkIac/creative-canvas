import { easeAt, applyMotion } from './animation.js'

// Seconds are the public unit. A still document evaluates all layers at rest.
export function layerAtTime(layer, time, duration) {
  const start = layer.timing?.start || 0
  const length = layer.timing?.duration ?? Math.max(0, duration - start)
  const local = time - start
  const visible = duration === 0 || (local >= 0 && local < length && time < duration)
  let opacity = layer.opacity ?? 1, scale = layer.scale ?? .5, x = layer.x ?? .5, y = layer.y ?? .5, rotation = layer.rotation ?? 0
  const frames = [...(layer.keyframes || [])].sort((a, b) => a.time - b.time)
  if (frames.length) {
    const right = frames.findIndex(frame => frame.time >= local)
    const from = right <= 0 ? frames[0] : frames[right - 1]
    const to = right < 0 ? frames.at(-1) : frames[right]
    const progress = from === to ? 0 : Math.min(1, Math.max(0, (local - from.time) / (to.time - from.time)))
    const eased = easeAt(to.ease, progress)
    const mix = key => (from[key] ?? layer[key]) + ((to[key] ?? layer[key]) - (from[key] ?? layer[key])) * eased
    x=mix('x');y=mix('y');scale=mix('scale');rotation=mix('rotation');opacity=mix('opacity')
  }
  const animation = layer.animation || {}
  const enterSpan = Math.min(animation.enterDuration || animation.duration || 0, length)
  const exitSpan = Math.min(animation.exitDuration || animation.duration || 0, length)
  if (duration > 0) {
    const enter = easeAt(animation.ease, enterSpan ? Math.min(1, Math.max(0, local / enterSpan)) : 1)
    const exit = easeAt(animation.ease, exitSpan ? Math.min(1, Math.max(0, (length - local) / exitSpan)) : 1)
    if (animation.enter === 'fade') opacity *= enter
    if (animation.exit === 'fade') opacity *= exit
    if (animation.enter === 'slide-up') y += .15 * (1 - enter)
    if (animation.exit === 'slide-down') y += .15 * (1 - exit)
    if (animation.enter === 'scale') scale *= .5 + enter / 2
    if (animation.exit === 'scale') scale *= .5 + exit / 2
    ;({ x, y, scale, rotation, opacity } = applyMotion({ x, y, scale, rotation, opacity }, animation, local, enter, exit))
  }
  opacity = Math.max(0, Math.min(1, opacity))
  const factor = scale / (layer.scale || .5)
  return { ...layer, ...(layer.type === 'text' ? {fontSize:layer.fontSize == null ? null : layer.fontSize*factor, textWidth:layer.textWidth == null ? null : layer.textWidth*factor} : {}), opacity, scale, x, y, rotation, visible, mediaTime: Math.max(0, local) + (layer.timing?.offset || 0) }
}

export function splitLayer(layer, time, documentDuration, id) {
  const start = layer.timing?.start || 0
  const duration = layer.timing?.duration ?? documentDuration - start
  if (!(time > start && time < start + duration)) throw new Error('Posicione o cursor dentro do clipe')
  return [
    { ...layer, timing: { ...layer.timing, start, duration: time - start } },
    { ...layer, id, timing: { start: time, duration: start + duration - time, offset: (layer.timing?.offset || 0) + time - start } },
  ]
}

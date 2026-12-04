import { easeAt } from './animation.js'
const number = (value, fallback, min, max) => Math.max(min, Math.min(max, Number.isFinite(Number(value)) ? Number(value) : fallback))
export function normalizePose(value = {}) {
  return Object.fromEntries(['x','y','z','rx','ry','rz','scale'].map(key => [key, number(value[key], key === 'scale' ? 1 : 0, key === 'scale' ? .01 : -36000, key === 'scale' ? 10 : 36000)]))
}
export const MODEL_MOTIONS = Object.freeze(['none','spin','float','swing','orbit'])
export function normalizeModelMotion(value = {}) {
  return { type: MODEL_MOTIONS.includes(value.type) ? value.type : 'none',
    period: number(value.period,4,Number.EPSILON,Number.MAX_SAFE_INTEGER), intensity: number(value.intensity,1,0,2),
    axis: ['x','y','z'].includes(value.axis) ? value.axis : 'z' }
}
export function applyModelMotion(pose, motion, local) {
  const {type, period, intensity, axis} = normalizeModelMotion(motion)
  const phase = Math.PI*2*Math.max(0,local)/period, result = {...pose}
  if(type === 'spin') result['r'+axis] += phase*180/Math.PI*intensity
  if(type === 'float') result.z += Math.sin(phase)*.15*intensity
  if(type === 'swing') result.ry += Math.sin(phase)*15*intensity
  if(type === 'orbit') {result.x += (Math.cos(phase)-1)*.2*intensity;result.y += Math.sin(phase)*.2*intensity}
  return result
}
export function normalizeModel(value) {
  if (!value || !value.document || JSON.stringify(value.document).length > 2000000) throw new Error('Modelo 3D ausente ou maior que 2 MB')
  const publication = value.publication && value.publication.protocol === 'thinkiac.3dp.publication'
    ? { protocol: 'thinkiac.3dp.publication', version: String(value.publication.version || '1.0').slice(0, 12), sourceId: String(value.publication.sourceId || '').slice(0, 80), sourceSha256: String(value.publication.sourceSha256 || '').slice(0, 64), assetSha256: String(value.publication.assetSha256 || '').slice(0, 64), bytes: number(value.publication.bytes, 0, 0, 8000000), format: value.publication.format === 'glb' ? 'glb' : '', glbAssetId: /^[a-f0-9-]{36}$/.test(value.publication.glbAssetId || '') ? value.publication.glbAssetId : '', clipId: String(value.publication.clipId || '').slice(0, 80), clips: Array.isArray(value.publication.clips) ? value.publication.clips.slice(0, 32).map(clip => ({ id: String(clip.id || '').slice(0, 80), duration: number(clip.duration, 0, 0, 600) })) : [] }
    : null
  return { protocol: 'thinkiac.model3d/v1', projectId: String(value.projectId || '').slice(0,80), revision: number(value.revision,1,1,100000), document: structuredClone(value.document), ...(publication ? { publication } : {}), pose: normalizePose(value.pose), motion: normalizeModelMotion(value.motion) }
}
export function modelPoseAt(layer, time) {
  const base = normalizePose(layer.model3d?.pose), local = time - (layer.timing?.start || 0)
  const frames = (layer.keyframes || []).filter(frame => frame.pose).slice().sort((a,b)=>a.time-b.time)
  if (!frames.length) return applyModelMotion(base,layer.model3d?.motion,local)
  const index = frames.findIndex(frame=>frame.time >= local)
  const from = index <= 0 ? (index < 0 ? frames.at(-1) : frames[0]) : frames[index-1]
  const to = index < 0 ? frames.at(-1) : frames[index]
  const a = normalizePose(from.pose), b = normalizePose(to.pose)
  const t = from === to ? 0 : easeAt(to.ease, (local-from.time)/(to.time-from.time))
  return applyModelMotion(Object.fromEntries(Object.keys(base).map(key=>[key,a[key]+(b[key]-a[key])*t])),layer.model3d?.motion,local)
}

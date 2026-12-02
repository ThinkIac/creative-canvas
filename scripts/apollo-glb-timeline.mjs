import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import sharp from 'sharp'
import { ProjectStore } from '../../3d-maker/lib/store.js'
import { threeDExportModel } from '../../3d-maker/index.js'
import { resolveModelPublication } from '../lib/model-publication.js'
import { storeVerifiedGlb, decodePublishedClip } from '../lib/model-glb.js'
import { parseSpec } from '../lib/protocol.js'
import { renderFrame, renderVideo } from '../lib/video-render.js'

const store = new ProjectStore(new URL('../../3d-maker/data/', import.meta.url).pathname)
const project = store.list().find(item => item.name.includes('Traje lunar A7L'))
if (!project) throw new Error('Projeto A7L atual não encontrado no 3D Maker')
const revision = project.versions.at(-1).number
const resolved = await resolveModelPublication({ projectStore: store, exportModel: threeDExportModel, projectId: project.id, sourceId: project.document.id, revision })
const clipId = 'descer_escada'
const clip = decodePublishedClip(resolved.glbBytes, resolved.document, clipId)
const glbAssetId = await storeVerifiedGlb(resolved.glbBytes, resolved.publication)
resolved.publication.glbAssetId = glbAssetId
resolved.publication.clipId = clipId
const spec = parseSpec({ protocol: 'thinkiac.creative-spec', version: '2.1', document: { name: 'Apollo A7L · GLB timeline', width: 512, height: 512, duration: clip.duration, fps: 5 }, canvas: { background: { type: 'solid', color: '#111111' } }, layers: [{ id: 'a7l', type: 'model3d', value: project.name, projectId: project.id, model3d: { projectId: project.id, revision, document: resolved.document, publication: resolved.publication, pose: { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, scale: 1 } }, x: .5, y: .5, scale: .8, opacity: 1, timing: { start: 0, duration: clip.duration } }] })
const out = join(process.cwd(), 'public/creative-canvas/apollo-glb-timeline')
await mkdir(out, { recursive: true })
const samples = [0, clip.duration / 2, clip.duration - 1 / spec.document.fps]
const frames = []
for (const [index, time] of samples.entries()) {
  const image = await renderFrame(spec, time, 512)
  const name = ['start', 'middle', 'end'][index]
  await writeFile(join(out, `${name}.png`), image)
  frames.push({ name, time, sha256: createHash('sha256').update(image).digest('hex'), pixelSha256: createHash('sha256').update(await sharp(image).raw().toBuffer()).digest('hex') })
}
const video = await renderVideo(spec, 'mp4')
await writeFile(join(out, 'apollo-a7l.mp4'), video)
const report = { project: { id: project.id, sourceId: project.document.id, revision }, publication: { ...resolved.publication, glbAssetId, glbSha256: resolved.publication.assetSha256 }, clip: { id: clip.id, duration: clip.duration, channels: clip.tracks.length, nodes: clip.tracks.map(track => track.node), keyTimes: clip.tracks[0].times }, frames, statesDiffer: new Set(frames.map(frame => frame.pixelSha256)).size === frames.length, previewAndExport: { preview: 'renderFrame', video: 'renderVideo', fps: spec.document.fps, mp4Bytes: video.length }, limitations: ['O renderer CPU do 3D Maker anima morph weights; canais glTF de transform/rigid-joint não são suportados nesta integração.'] }
await writeFile(join(out, 'report.json'), JSON.stringify(report, null, 2))
console.log(JSON.stringify(report, null, 2))

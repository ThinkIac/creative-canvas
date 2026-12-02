import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { ProjectStore } from '../../3d-maker/lib/store.js'
import { threeDExportModel } from '../../3d-maker/index.js'
import { resolveModelPublication } from '../lib/model-publication.js'
import { decodePublishedClip, readVerifiedGlb, storeVerifiedGlb } from '../lib/model-glb.js'
import { parseSpec } from '../lib/protocol.js'
import { renderFrame } from '../lib/video-render.js'

test('published A7L GLB clip is decoded, hash checked, and evaluated at timeline times', async () => {
  const store = new ProjectStore(new URL('../../3d-maker/data/', import.meta.url).pathname)
  const project = store.list().find(item => item.name.includes('Traje lunar A7L'))
  assert.ok(project, 'current A7L publication exists')
  const revision = project.versions.at(-1).number
  const resolved = await resolveModelPublication({ projectStore: store, exportModel: threeDExportModel, projectId: project.id, sourceId: project.document.id, revision })
  const clip = decodePublishedClip(resolved.glbBytes, resolved.document, 'descer_escada')
  assert.equal(clip.duration, 2.4)
  assert.equal(clip.tracks.length, 4)
  assert.throws(() => decodePublishedClip(resolved.glbBytes, resolved.document, 'missing'), /Clipe glTF inexistente/)

  const glbAssetId = await storeVerifiedGlb(resolved.glbBytes, resolved.publication)
  const publication = { ...resolved.publication, glbAssetId, clipId: clip.id }
  const bytes = await readVerifiedGlb(publication)
  assert.equal(bytes.length, resolved.publication.bytes)
  await assert.rejects(readVerifiedGlb({ ...publication, glbAssetId: '00000000-0000-4000-8000-000000000000' }), /GLB da publicação indisponível/)
  await assert.rejects(readVerifiedGlb({ ...publication, assetSha256: '0'.repeat(64) }), /Hash ou tamanho/)

  const spec = parseSpec({ protocol: 'thinkiac.creative-spec', version: '2.1', document: { width: 160, height: 160, duration: 2.4, fps: 5 }, canvas: { background: { type: 'solid', color: '#111111' } }, layers: [{ id: 'a7l', type: 'model3d', model3d: { projectId: project.id, revision, document: resolved.document, publication, pose: {} }, x: .5, y: .5, scale: .8, opacity: 1, timing: { start: 0, duration: 2.4 } }] })
  const images = await Promise.all([0, 1.2, 2.2].map(time => renderFrame(spec, time, 160)))
  const pixels = await Promise.all(images.map(image => sharp(image).raw().toBuffer()))
  assert.equal(new Set(pixels.map(data => data.toString('base64'))).size, 3)
})

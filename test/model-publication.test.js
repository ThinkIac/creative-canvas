import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createDocument } from '../../3d-maker/lib/protocol.js'
import { parseSpec } from '../lib/protocol.js'
import { renderCompositionSvg } from '../lib/render.js'
import { resolveModelPublication } from '../lib/model-publication.js'

const digest = value => createHash('sha256').update(value).digest('hex')
function fixture() {
  const document = createDocument({ name: 'Modelo publicado' })
  document.scene.nodes = [{ id: 'body', type: 'box', size: [20, 30, 40], position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] }]
  const bytes = Buffer.from('valid-glb-payload')
  const sourceSha256 = digest(JSON.stringify(document))
  const manifest = { protocol: 'thinkiac.3dp.publication', version: '1.0', source: { id: document.id, revision: 1, sha256: sourceSha256 }, asset: { format: 'glb', bytes: bytes.length, sha256: digest(bytes) }, clips: [] }
  const project = { id: 'project-1', name: document.name, versions: [{ number: 1, document }], document }
  const projectStore = { get: id => id === project.id ? project : null }
  const exportModel = async () => ({ success: true, artifact: { format: 'glb', revision: 1, base64: bytes.toString('base64'), manifest } })
  return { document, manifest, projectStore, exportModel }
}

test('resolves a publication, preserves its verified provenance and renders a static preview', async () => {
  const input = fixture()
  const model = await resolveModelPublication({ ...input, projectId: 'project-1', sourceId: input.document.id, revision: 1 })
  assert.equal(model.publication.assetSha256, input.manifest.asset.sha256)
  assert.equal(model.publication.sourceSha256, input.manifest.source.sha256)
  const spec = parseSpec({ protocol: 'thinkiac.creative-spec', version: '2.0', document: { width: 128, height: 128 }, canvas: { background: { type: 'transparent' } }, layers: [{ id: 'published', type: 'model3d', model3d: { projectId: model.projectId, revision: model.revision, document: model.document, publication: { ...model.publication, sourceId: model.sourceId } } }] })
  const svg = await renderCompositionSvg(spec)
  assert.match(svg, /<image/)
  assert.equal(spec.layers[0].model3d.publication.assetSha256, input.manifest.asset.sha256)
})

test('rejects a GLB whose computed hash differs from its publication manifest', async () => {
  const input = fixture()
  input.manifest.asset.sha256 = '0'.repeat(64)
  await assert.rejects(resolveModelPublication({ ...input, projectId: 'project-1', sourceId: input.document.id, revision: 1 }), /Hash ou tamanho do GLB/)
})

test('rejects unavailable source and a source identity mismatch', async () => {
  const input = fixture()
  await assert.rejects(resolveModelPublication({ ...input, projectId: 'missing', sourceId: input.document.id, revision: 1 }), /projeto não encontrado/)
  await assert.rejects(resolveModelPublication({ ...input, projectId: 'project-1', sourceId: 'wrong-source', revision: 1 }), /source.id não corresponde/)
})

test('rejects a publication revision that the exporter cannot reproduce', async () => {
  const input = fixture()
  await assert.rejects(resolveModelPublication({ ...input, projectId: 'project-1', sourceId: input.document.id, revision: 2 }), /revisão não encontrada/)
})

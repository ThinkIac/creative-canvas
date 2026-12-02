import { createHash } from 'node:crypto'

const sha256 = value => createHash('sha256').update(value).digest('hex')

/** Resolve a current 3D Maker publication and its exact source snapshot. */
export async function resolveModelPublication({ projectStore, exportModel, projectId, sourceId, revision }) {
  if (!projectStore || typeof exportModel !== 'function') throw new TypeError('Project store and exportModel are required')
  if (!projectId || !sourceId || !Number.isInteger(Number(revision)) || Number(revision) < 1) throw new TypeError('projectId, sourceId and revision are required')

  const project = projectStore.get(projectId)
  if (!project) throw new Error('Publicação indisponível: projeto não encontrado')
  const version = project.versions?.find(item => Number(item.number) === Number(revision))
  if (!version) throw new Error('Publicação indisponível: revisão não encontrada')
  const document = version.document
  if (document?.id !== sourceId) throw new Error('Publicação indisponível: source.id não corresponde')

  const sourceSha256 = sha256(JSON.stringify(document))
  const response = await exportModel({ projectId, format: 'glb' })
  if (!response?.success || !response.artifact) throw new Error(`Publicação GLB indisponível: ${response?.error || response?.code || 'falha de exportação'}`)
  const artifact = response.artifact
  const manifest = artifact.manifest
  if (artifact.format !== 'glb' || manifest?.protocol !== 'thinkiac.3dp.publication' || manifest?.version !== '1.0') throw new Error('Manifesto de publicação GLB incompatível')
  if (Number(artifact.revision) !== Number(revision) || Number(manifest.source?.revision) !== Number(revision)) throw new Error('Publicação indisponível: o 3D Maker só exportou outra revisão')
  if (manifest.source?.id !== sourceId || manifest.source?.sha256 !== sourceSha256) throw new Error('Hash ou identidade da fonte diverge do manifesto GLB')

  const bytes = Buffer.from(artifact.base64 || '', 'base64')
  const assetSha256 = sha256(bytes)
  if (!bytes.length || bytes.length !== manifest.asset?.bytes || assetSha256 !== manifest.asset?.sha256) throw new Error('Hash ou tamanho do GLB diverge do manifesto')

  return {
    projectId,
    sourceId,
    revision: Number(revision),
    name: project.name,
    document,
    glbBytes: bytes,
    publication: {
      protocol: manifest.protocol,
      version: manifest.version,
      sourceSha256,
      assetSha256,
      bytes: bytes.length,
      format: 'glb',
      clips: Array.isArray(manifest.clips) ? manifest.clips.map(clip => ({ id: String(clip.id), duration: Number(clip.duration) })) : [],
    },
  }
}

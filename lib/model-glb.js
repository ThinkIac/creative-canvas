import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const directory = join(process.cwd(), 'uploads', 'creative-canvas', 'models3d')
const validId = id => /^[a-f0-9-]{36}$/.test(String(id || ''))
const digest = bytes => createHash('sha256').update(bytes).digest('hex')

export async function storeVerifiedGlb(bytes, publication) {
  const data = Buffer.from(bytes)
  if (data.length !== publication.bytes || digest(data) !== publication.assetSha256) throw new Error('GLB diverge da proveniência antes do armazenamento')
  const id = randomUUID()
  await mkdir(directory, { recursive: true })
  const temporary = join(directory, `${id}.upload`)
  await writeFile(temporary, data, { mode: 0o600, flag: 'wx' })
  await rename(temporary, join(directory, `${id}.glb`))
  return id
}

export async function readVerifiedGlb(publication) {
  if (!validId(publication?.glbAssetId)) throw new Error('GLB da publicação indisponível')
  let bytes
  try { bytes = await readFile(join(directory, `${publication.glbAssetId}.glb`)) }
  catch { throw new Error('GLB da publicação indisponível') }
  if (bytes.length !== publication.bytes || digest(bytes) !== publication.assetSha256) throw new Error('Hash ou tamanho do GLB diverge da publicação armazenada')
  return bytes
}

function parseGlb(bytes) {
  if (bytes.length < 20 || bytes.readUInt32LE(0) !== 0x46546c67 || bytes.readUInt32LE(4) !== 2 || bytes.readUInt32LE(8) !== bytes.length) throw new Error('GLB inválido')
  let offset = 12, json = null, binary = null
  while (offset + 8 <= bytes.length) {
    const length = bytes.readUInt32LE(offset), type = bytes.readUInt32LE(offset + 4), start = offset + 8
    if (start + length > bytes.length) throw new Error('Chunk GLB truncado')
    if (type === 0x4e4f534a) json = JSON.parse(bytes.toString('utf8', start, start + length).trim())
    if (type === 0x004e4942) binary = bytes.subarray(start, start + length)
    offset = start + length
  }
  if (!json || !binary) throw new Error('GLB sem chunks JSON/BIN')
  return { json, binary }
}

function readAccessor(gltf, binary, index) {
  const accessor = gltf.accessors?.[index], view = accessor && gltf.bufferViews?.[accessor.bufferView]
  if (!accessor || !view || accessor.componentType !== 5126) throw new Error('Accessor de animação GLB incompatível')
  const arity = ({ SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 })[accessor.type]
  if (!arity) throw new Error('Tipo de accessor GLB não suportado')
  const stride = view.byteStride || arity * 4, start = (view.byteOffset || 0) + (accessor.byteOffset || 0)
  const out = []
  for (let i = 0; i < accessor.count; i++) {
    const row = []
    for (let k = 0; k < arity; k++) row.push(binary.readFloatLE(start + i * stride + k * 4))
    out.push(row)
  }
  return out
}

/** Decode published GLB morph-weight and rigid-joint rotation channels. */
export function decodePublishedClip(bytes, document, clipId) {
  const { json, binary } = parseGlb(bytes)
  const animation = json.animations?.find(item => item.name === clipId)
  if (!animation) throw new Error(`Clipe glTF inexistente: ${clipId}`)
  const tracks = []
  for (const channel of animation.channels || []) {
    if (!['weights', 'rotation'].includes(channel.target?.path)) throw new Error('Canal glTF não suportado; esperados weights ou rotation')
    const nodeName = json.nodes?.[channel.target.node]?.name
    const sourceNode = document.scene.nodes.find(node => node.id === nodeName)
    const mesh = json.meshes?.[json.nodes?.[channel.target.node]?.mesh]
    const targetCount = mesh?.primitives?.[0]?.targets?.length || 0
    if (channel.target.path === 'weights' && (!sourceNode?.morphTargets?.length || sourceNode.morphTargets.length !== targetCount)) throw new Error(`Canal glTF sem morph targets compatíveis: ${nodeName || 'nó sem nome'}`)
    if (channel.target.path === 'rotation' && !sourceNode?.joint) throw new Error(`Canal rotation sem junta rígida compatível: ${nodeName || 'nó sem nome'}`)
    const sampler = animation.samplers?.[channel.sampler]
    if (!sampler || !['LINEAR', 'STEP'].includes(sampler.interpolation || 'LINEAR')) throw new Error('Sampler glTF incompatível')
    const sourceClip = document.scene.animations?.find(item => item.id === clipId)
    const times = readAccessor(json, binary, sampler.input).map(row => {
      const value = row[0]
      return sourceClip && value > sourceClip.duration && value - sourceClip.duration < .002 ? sourceClip.duration : value
    })
    const flat = readAccessor(json, binary, sampler.output).flat().map(Number)
    const arity = channel.target.path === 'rotation' ? 4 : targetCount
    if (!times.length || flat.length !== times.length * arity) throw new Error('Valores do canal glTF não correspondem aos tempos')
    tracks.push({ node: nodeName, path: channel.target.path, interpolation: sampler.interpolation || 'LINEAR', times, values: times.map((_, i) => flat.slice(i * arity, (i + 1) * arity)) })
  }
  if (!tracks.length) throw new Error(`Clipe glTF sem canais compatíveis: ${clipId}`)
  const declaredDuration = Math.max(...tracks.flatMap(track => track.times))
  const sourceClip = document.scene.animations?.find(item => item.id === clipId)
  const duration = sourceClip?.duration || declaredDuration
  if (Math.abs(declaredDuration - duration) > .002) throw new Error('Duração do canal glTF diverge do clipe validado')
  return { id: clipId, duration, tracks }
}

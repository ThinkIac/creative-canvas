import { link, lstat, mkdir, mkdtemp, readdir, rm, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const ROOTS = { public: 'public/creative-canvas', managed: 'uploads/creative-canvas/exportados' }
const FORMATS = { png: 'image/png', webp: 'image/webp', svg: 'image/svg+xml', zip: 'application/zip', mp4: 'video/mp4', webm: 'video/webm', gif: 'image/gif' }
const EXPORT_NAME = /^(\d{13})-([a-z0-9_-]+)\.(png|webp|svg|zip|mp4|webm|gif)$/
const PROJECT_ID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const root = process.cwd()

export function isExportProjectId(id) {
  return typeof id === 'string' && PROJECT_ID.test(id)
}

export function exportStem(name = '') {
  return name.replace(/[^a-z0-9_-]+/gi, '-').toLowerCase() || 'creative'
}

async function fileInfo(path) {
  try { return await lstat(path) }
  catch (error) { if (error.code !== 'ENOENT') throw error }
}

function relativeDirectory(destination, projectFolder = '') {
  if (!Object.hasOwn(ROOTS, destination) || (projectFolder && !isExportProjectId(projectFolder))) {
    throw new Error('Destino de exportação inválido')
  }
  return projectFolder ? `${ROOTS[destination]}/${projectFolder}` : ROOTS[destination]
}

async function directoryExists(path) {
  const info = await fileInfo(path)
  if (!info) return false
  if (!info.isDirectory()) throw new Error('Diretório de exportação inválido')
  return true
}

function legacyMatch(project, match) {
  const createdAt = Date.parse(project.createdAt)
  return project.legacyStem === match[2] && Number.isFinite(createdAt) && Number(match[1]) >= createdAt
}

function describe(projectId, destination, scope, name, match, size) {
  const folder = scope === 'project' ? projectId : ''
  const path = `${relativeDirectory(destination, folder)}/${name}`
  const isPublic = destination === 'public'
  return {
    name, path, destination, scope, size, public: isPublic, format: match[3], mime: FORMATS[match[3]],
    createdAt: new Date(Number(match[1])).toISOString(),
    url: isPublic ? `/${path.slice('public/'.length)}` : `/creative-canvas/api/projects/${projectId}/exports/${destination}/${scope}/${name}`,
  }
}

export async function saveExport({ projectId = '', destination, name, buffer }, workspace = root) {
  const relative = relativeDirectory(destination, projectId)
  const directory = join(workspace, relative)
  await mkdir(directory, { recursive: true })
  await directoryExists(directory)
  // Publish only the completed file and reserve its name without overwriting a
  // simultaneous export with the same timestamp and project name.
  const staging = await mkdtemp(join(directory, '.export-'))
  const temporary = join(staging, 'file')
  try {
    await writeFile(temporary, buffer, { mode: destination === 'public' ? 0o644 : 0o600 })
    for (let stamp = Date.now(); ; stamp++) {
      const stamped = `${stamp}-${name}`
      const match = EXPORT_NAME.exec(stamped)
      if (!match) throw new Error('Nome de exportação inválido')
      try {
        await link(temporary, join(directory, stamped))
        return describe(projectId, destination, projectId ? 'project' : 'legacy', stamped, match, buffer.length)
      } catch (error) {
        if (error.code !== 'EEXIST') throw error
      }
    }
  } finally { await rm(staging, { recursive: true, force: true }) }
}

export async function listProjectExports(project, workspace = root) {
  if (!isExportProjectId(project.id)) throw new Error('Projeto inválido')
  const scopes = project.legacyStem ? ['project', 'legacy'] : ['project']
  const entries = await Promise.all(Object.keys(ROOTS).flatMap(destination => scopes.map(async scope => {
    const directory = join(workspace, relativeDirectory(destination, scope === 'project' ? project.id : ''))
    if (!await directoryExists(directory)) return []
    const files = await readdir(directory, { withFileTypes: true })
    return files.flatMap(file => {
      const match = file.isFile() && EXPORT_NAME.exec(file.name)
      if (!match || (scope === 'legacy' && !legacyMatch(project, match))) return []
      return [{ destination, scope, name: file.name, match }]
    })
  })))
  const recent = entries.flat().sort((a, b) => Number(b.match[1]) - Number(a.match[1]) || a.name.localeCompare(b.name))
  const exports = []
  for (const { destination, scope, name, match } of recent) {
    const item = describe(project.id, destination, scope, name, match)
    const info = await fileInfo(join(workspace, item.path))
    if (!info?.isFile()) continue
    exports.push({ ...item, size: info.size })
    if (exports.length === 20) break
  }
  return exports
}

export async function findProjectExport(project, { destination, scope, name }, workspace = root) {
  const match = EXPORT_NAME.exec(name || '')
  if (!isExportProjectId(project.id) || !match || !Object.hasOwn(ROOTS, destination)
      || (scope !== 'project' && !(scope === 'legacy' && legacyMatch(project, match)))) return null
  const directory = join(workspace, relativeDirectory(destination, scope === 'project' ? project.id : ''))
  if (!await directoryExists(directory)) return null
  const file = join(directory, name)
  const info = await fileInfo(file)
  return info?.isFile() ? { file, ...describe(project.id, destination, scope, name, match, info.size) } : null
}

export async function deleteProjectExport(project, selection, workspace = root) {
  const item = await findProjectExport(project, selection, workspace)
  if (!item) return false
  try { await unlink(item.file) }
  catch (error) { if (error.code !== 'ENOENT') throw error }
  return true
}

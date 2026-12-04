import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { composeExportSpec } from '../index.js'
import { defaultSpec, parseSpec } from '../lib/protocol.js'
import { renderSvg } from '../lib/render.js'
import { deleteProjectExport, findProjectExport, listProjectExports, saveExport } from '../lib/export-history.js'

function spec(name, duration = 0, id = name) {
  const value = defaultSpec()
  value.document.name = name
  value.document.duration = duration
  value.metadata.name = name
  value.layers = [{ id, type: 'shape', shape: 'square', color: '#ffffff', scale: 1, x: .5, y: .5, rotation: 0, opacity: 1 }]
  value.pages[0].layers = value.layers
  return parseSpec(value)
}

test('exportação sem projetos adicionais preserva a composição', () => {
  const current = spec('Atual')
  const result = composeExportSpec(current)
  assert.equal(result.document.duration, 0)
  assert.equal(result.layers[0].id, 'Atual')
})

test('exportação coloca introdução e fim em sequência e evita IDs duplicados', () => {
  const result = composeExportSpec(spec('Atual', 4), {
    introSpec: spec('Intro'),
    outroSpec: spec('Fim'),
    introDuration: 1.5,
    outroDuration: 2,
  })
  assert.equal(result.document.duration, 7.5)
  assert.deepEqual(result.layers.map(layer => layer.id), ['intro-Intro', 'main-Atual', 'outro-Fim'])
  assert.deepEqual(result.layers.map(layer => layer.timing.start), [0, 1.5, 5.5])
})

test('exportação aceita vários projetos antes e depois, inclusive repetidos, na ordem escolhida', () => {
  const one = spec('Um', 1), two = spec('Dois', 2), current = spec('Atual', 3)
  const result = composeExportSpec(current, { beforeSpecs: [one, two], afterSpecs: [one, two] })
  assert.equal(result.document.duration, 9)
  assert.deepEqual(result.layers.map(layer => layer.id), ['before-0-Um', 'before-1-Dois', 'main-Atual', 'after-0-Um', 'after-1-Dois'])
  assert.deepEqual(result.layers.map(layer => layer.timing.start), [0, 1, 3, 6, 7])
})

test('exportação limita clipes adicionais ao intervalo reservado', () => {
  const intro = spec('Intro', 0)
  intro.layers[0].timing = { start: 1, duration: 8, offset: 0 }
  intro.pages[0].layers = intro.layers
  const result = composeExportSpec(spec('Atual', 3), { introSpec: intro, introDuration: 2 })
  assert.equal(result.layers[0].timing.start, 1)
  assert.equal(result.layers[0].timing.duration, 1)
})

test('vídeo widescreen usa contain e não é cortado no canvas', () => {
  const value = defaultSpec()
  value.layers = [{
    id: 'video', type: 'image', fit: 'contain', src: 'data:image/jpeg;base64,AAAA',
    scale: 1, x: .5, y: .5, rotation: 0, opacity: 1,
  }]
  const svg = renderSvg(value, 0, { resolvedLayers: true })
  assert.match(svg, /preserveAspectRatio="xMidYMid meet"/)
})

test('histórico mantém exportações no projeto de origem e apaga somente o arquivo escolhido', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'creative-exports-'))
  const project = { id: '3af07b3e-09a1-4155-8387-7518cfcf4f01', createdAt: new Date(Date.now()-60000), legacyStem: 'showcase' }
  const other = { id: '3af07b3e-09a1-4155-8387-7518cfcf4f02' }
  const content = Buffer.from('video')
  try {
    const options = { projectId: project.id, destination: 'public', name: 'showcase.mp4', buffer: content }
    const [first, second] = await Promise.all([saveExport(options, directory), saveExport(options, directory)])
    assert.notEqual(first.path, second.path)
    const third = await saveExport({ ...options, projectId: other.id, destination: 'managed' }, directory)
    assert.equal(await findProjectExport(project, third, directory), null)
    assert.equal(await deleteProjectExport(project, third, directory), false)
    assert.equal(await readFile(join(directory, third.path), 'utf8'), 'video')

    const legacy = { name: `${Date.now()-1000}-showcase.mp4`, destination: 'managed', scope: 'legacy' }
    const managed = join(directory, 'uploads/creative-canvas/exportados')
    await writeFile(join(managed, legacy.name), content)
    await writeFile(join(managed, `${Date.now()-120000}-showcase.mp4`), content)
    await writeFile(join(managed, `${Date.now()-1000}-another-project.mp4`), content)
    const history = await listProjectExports(project, directory)
    assert.equal(history.length, 3)
    assert.equal(history[2].name, legacy.name)
    assert.equal(history[2].size, content.length)
    assert.equal((await listProjectExports(other, directory)).length, 1)
    assert.equal(await deleteProjectExport(project, { ...first, name: '../' + first.name }, directory), false)

    const directoryOfFirst = join(directory, 'public/creative-canvas', project.id)
    const alias = { ...first, name: `${Date.now()}-symlink.mp4` }
    await symlink(join(directory, third.path), join(directoryOfFirst, alias.name))
    assert.equal(await deleteProjectExport(project, alias, directory), false)
    assert.equal(await deleteProjectExport(project, first, directory), true)
    assert.equal(await deleteProjectExport(project, legacy, directory), true)
    await assert.rejects(readFile(join(directory, first.path)), { code: 'ENOENT' })
    assert.equal(await readFile(join(directory, second.path), 'utf8'), 'video')
    assert.deepEqual((await listProjectExports(project, directory)).map(item=>item.path), [second.path])
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

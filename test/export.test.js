import test from 'node:test'
import assert from 'node:assert/strict'
import { composeExportSpec } from '../index.js'
import { defaultSpec, parseSpec } from '../lib/protocol.js'
import { renderSvg } from '../lib/render.js'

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

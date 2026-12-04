import test from 'node:test'
import assert from 'node:assert/strict'
import { projectSnapshot, restoreProjectSnapshot } from '../lib/project-snapshot.js'

test('o histórico compartilha camadas intactas e restaura cópias editáveis', () => {
  const photo = { id: 'photo', src: `data:image/png;base64,${'A'.repeat(1024 * 1024)}` }
  const title = { id: 'title', value: 'First title' }
  const layers = [photo, title]
  const canvas = { background: { color: '#ffffff' } }
  const metadata = { projectId: 'current-project', revision: 9 }
  const spec = { pages: [{ layers, canvas }], layers, canvas, metadata }

  const first = projectSnapshot(spec)
  assert.equal(projectSnapshot(spec, first), first)
  assert.equal(Object.hasOwn(first, 'layers'), false)
  assert.equal(Object.hasOwn(first, 'canvas'), false)
  title.value = 'Edited title'
  const second = projectSnapshot(spec, first)
  assert.equal(second.pages[0].layers[0], first.pages[0].layers[0])
  assert.equal(second.pages[0].canvas, first.pages[0].canvas)

  const restored = restoreProjectSnapshot(first, metadata)
  assert.equal(restored.layers, restored.pages[0].layers)
  assert.equal(restored.canvas, restored.pages[0].canvas)
  assert.equal(restored.metadata, metadata)
  assert.equal(restored.layers[1].value, 'First title')
  restored.layers[0].src = 'changed after undo'
  assert.equal(second.pages[0].layers[0].src, photo.src)
  assert.equal(restoreProjectSnapshot(second, metadata).layers[1].value, 'Edited title')
})

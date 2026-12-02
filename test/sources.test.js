import test from 'node:test'
import assert from 'node:assert/strict'
import { CREATIVE_CANVAS_SOURCE_PROTOCOL, creativeCanvasSources, normalizeCreativeSources } from '../lib/sources.js'

test('normaliza somente fontes de áudio com endpoints internos completos', () => {
  const result = normalizeCreativeSources({
    protocol: CREATIVE_CANVAS_SOURCE_PROTOCOL, version: '1.0', sources: [
      { id: 'memes', package: 'myinstants', kind: 'audio', label: 'Memes', searchEndpoint: '/myinstants/api/canvas/search', importEndpoint: '/myinstants/api/canvas/audio' },
      { id: 'unsafe', package: 'x', kind: 'audio', searchEndpoint: 'https://outside.example/search', importEndpoint: '/x/import' },
    ],
  })
  assert.deepEqual(result, [{ id: 'memes', package: 'myinstants', kind: 'audio', label: 'Memes', description: '', searchEndpoint: '/myinstants/api/canvas/search', importEndpoint: '/myinstants/api/canvas/audio', order: 100 }])
})

test('descobre o Myinstants declarado pelo pacote', async () => {
  const sources = await creativeCanvasSources()
  assert.ok(sources.some(source => source.package === 'myinstants' && source.id === 'myinstants-sounds'))
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { configuredProviders } from '../index.js'

test('lista pools configurados, inclusive desativados, sem expor segredos', () => {
  const providers = configuredProviders({ llm: { pools: [
    { id: 'active', label: 'Ativo', provider: 'openrouter', model: 'vendor/a', enabled: true, api_keys: ['secret'] },
    { name: 'sleeping', provider: 'custom', model: 'vendor/b', models: [{ id: 'vendor/c', name: 'C' }], enabled: false, api_key: 'secret-2' },
  ] } })

  assert.deepEqual(providers, [
    { id: 'active', label: 'Ativo', provider: 'openrouter', enabled: true, models: [{ id: 'vendor/a', name: 'vendor/a' }] },
    { id: 'sleeping', label: 'sleeping', provider: 'custom', enabled: false, models: [{ id: 'vendor/b', name: 'vendor/b' }, { id: 'vendor/c', name: 'C' }] },
  ])
  assert.doesNotMatch(JSON.stringify(providers), /secret/)
})

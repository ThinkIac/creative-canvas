import test from 'node:test'
import assert from 'node:assert/strict'
import { searchIcons, getIcon, resolveIconId } from '../lib/catalog.js'

test('pesquisa Lucide e Simple Icons e resolve SVG seguro', () => {
  const results = searchIcons('rocket', 20)
  assert.ok(results.some(item => item.id === 'lucide:rocket'))
  const icon = getIcon('lucide:rocket')
  assert.ok(icon?.body.includes('<path'))
  assert.doesNotMatch(icon.body, /script|onload|javascript:/i)
})

test('substitui ids inexistentes por um símbolo real e estável', () => {
  assert.equal(resolveIconId('lucide:not-a-real-icon'), 'lucide:shapes')
  assert.equal(resolveIconId('lucide:rocket'), 'lucide:rocket')
})

test('resolve um ícone exato sem depender dos resultados da busca', () => {
  const icon = getIcon('lucide:rocket')
  assert.ok(icon.body.includes('<path'))
  assert.equal(icon.width, 24)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { defaultSpec } from '../lib/protocol.js'
import { renderSvg, renderPng, renderWebp, exportBundle, contrastReport } from '../lib/render.js'

test('renderiza SVG e PNG', async () => {
  const svg = renderSvg(defaultSpec())
  assert.match(svg, /^<svg/)
  assert.doesNotMatch(svg, /<script|javascript:/i)
  const png = await renderPng(defaultSpec(), 64)
  assert.deepEqual([...png.subarray(1, 4)], [80, 78, 71])
})

test('renderiza WebP e reporta contraste de primeiro plano', async () => {
  const webp = await renderWebp(defaultSpec(), 64)
  assert.equal(webp.subarray(0, 4).toString(), 'RIFF')
  assert.ok(contrastReport(defaultSpec()).ratio >= 4.5)
})

test('renderiza gradiente linear no fundo do ícone', () => {
  const svg = renderSvg({ ...defaultSpec(), canvas: { ...defaultSpec().canvas, background: { type: 'gradient', color: '#112233', color2: '#445566', angle: 45 } }, layers: [] })
  assert.match(svg, /linearGradient id="tk-background"/)
  assert.match(svg, /stop-color="#112233"/)
  assert.match(svg, /fill="url\(#tk-background\)"/)
})

test('renderiza canvas retangular e forma com raio editável', () => {
  const spec = normalizeCreative({ width: 1080, height: 1920, layers: [{ type: 'shape', shape: 'rounded-square', radius: .4, scale: .5 }] })
  const svg = renderSvg(spec)
  assert.match(svg, /viewBox="0 0 1080 1920"/)
  assert.match(svg, /rx="409\.6"/)
})

test('exporta retângulos com a largura, altura e raio do documento', () => {
  const spec = normalizeCreative({
    width: 720, height: 1280,
    layers: [{ type: 'shape', shape: 'square', scale: .5, width: .75, height: .125, radius: .2, color: '#111111' }],
  })
  assert.match(renderSvg(spec), /<rect width="540" height="160" rx="32" fill="#111111"/)
})

function normalizeCreative({ width, height, layers }) {
  const spec = defaultSpec()
  spec.document.width = width
  spec.document.height = height
  spec.pages[0].layers = layers
  spec.layers = layers
  return spec
}

test('gera ZIP com famílias web, android, ios, macos e windows', async () => {
  const zip = await exportBundle(defaultSpec(), ['web', 'android', 'ios', 'macos', 'windows'])
  assert.ok(zip.length > 1000)
  assert.equal(zip.subarray(0, 2).toString(), 'PK')
})

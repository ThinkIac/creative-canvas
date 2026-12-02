import test from 'node:test'
import assert from 'node:assert/strict'
import { TEMPLATES, createFromTemplate, defaultSpec, normalizeSpec, validateSpec } from '../lib/protocol.js'
import { CREATIVE_CANVAS_FORMAT_PROTOCOL, generationEndpoint, normalizeCreativeFormats } from '../lib/formats.js'

test('normaliza um documento mínimo no CreativeSpec público', () => {
  const spec = normalizeSpec({ protocol: 'thinkiac.icon-spec', version: '1.0', canvas: { background: { color: '#2563eb' } }, layers: [{ type: 'text', value: 'AI' }] })
  assert.equal(spec.protocol, 'thinkiac.creative-spec')
  assert.equal(spec.version, '1.0')
  assert.equal(spec.document.width, 1024)
  assert.equal(spec.pages[0].layers, spec.layers)
  assert.equal(spec.layers[0].x, 0.5)
  assert.equal(validateSpec(spec).valid, true)
})

test('migra IconSpec sem perder canvas, camadas ou nome', () => {
  const spec = normalizeSpec({ protocol: 'thinkiac.icon-spec', version: '1.0', canvas: { shape: 'circle', background: { color: '#112233' } }, layers: [{ type: 'text', value: 'Old' }], metadata: { name: 'Legacy' } })
  assert.equal(spec.metadata.migratedFrom, 'thinkiac.icon-spec')
  assert.equal(spec.metadata.template, 'icon')
  assert.equal(spec.canvas.shape, 'circle')
  assert.equal(spec.layers[0].value, 'Old')
  assert.equal(spec.document.name, 'Legacy')
})

test('catálogo cria formatos sociais e tamanho personalizado', () => {
  assert.deepEqual(TEMPLATES.story.size, [1080, 1920])
  const story = createFromTemplate('story')
  assert.deepEqual([story.document.width, story.document.height], [1080, 1920])
  const custom = createFromTemplate('custom', { width: 777, height: 333, name: 'Banner' })
  assert.deepEqual([custom.document.width, custom.document.height, custom.document.name], [777, 333, 'Banner'])
})

test('limita valores geométricos, conteúdo e cores inválidas', () => {
  const spec = normalizeSpec({ canvas: { background: { color: 'javascript:alert(1)' } }, layers: [{ type: 'text', value: '<script>x</script>', scale: 5, x: -2 }] })
  assert.equal(spec.canvas.background.color, '#2563eb')
  assert.equal(spec.layers[0].scale, 1)
  assert.equal(spec.layers[0].x, 0)
  assert.ok(!spec.layers[0].value.includes('<'))
})

test('o documento padrão é renderizável e o template ícone nasce vazio', () => {
  const spec = defaultSpec()
  assert.equal(validateSpec(spec).valid, true)
  assert.deepEqual(spec.layers, [])
})

test('aceita projetos vazios e fundos em gradiente', () => {
  const spec = normalizeSpec({ layers: [], canvas: { background: { type: 'gradient', color: '#112233', color2: '#445566', angle: 210 } } })
  assert.equal(validateSpec(spec).valid, true)
  assert.deepEqual(spec.layers, [])
  assert.deepEqual(spec.canvas.background, { type: 'gradient', color: '#112233', color2: '#445566', angle: 210 })
})

test('preserva extensões de protocolo pertencentes a outros pacotes', () => {
  const spec = normalizeSpec({ document:{width:100,height:100,duration:4}, metadata:{extensions:{'thinkiac.scene-bundle':{protocol:'thinkiac.scene-bundle'}}} })
  assert.equal(spec.metadata.extensions['thinkiac.scene-bundle'].protocol, 'thinkiac.scene-bundle')
})

test('preserva opções avançadas seguras do protocolo', () => {
  const spec = normalizeSpec({ canvas: { pattern: { type: 'dots', color: '#ffffff', opacity: .2, scale: .8 } }, layers: [{ type: 'shape', shape: 'rounded-square', radius: .38, color: '#ffffff', letterSpacing: .08, stroke: { width: .02, color: '#111111' } }] })
  assert.equal(spec.canvas.pattern.type, 'dots')
  assert.equal(spec.layers[0].radius, .38)
  assert.equal(spec.layers[0].stroke.width, .02)
})

test('preserva uma composição Motion Canvas declarativa e suas dependências', () => {
  const spec = normalizeSpec({
    document: { width: 1920, height: 1080, duration: 5 },
    packages: [{ name: 'motion-canvas', version: '^0.1.0', required: true }],
    layers: [{ type: 'composition', renderer: 'motion-canvas', composition: { template: 'line-chart', params: { values: [2, 5, 3] } }, x: .5, y: .5, scale: .8 }],
  })
  assert.deepEqual(spec.packages, [{ name: 'motion-canvas', version: '^0.1.0', required: true }])
  assert.equal(spec.version, '2.1')
  assert.equal(spec.layers[0].renderer, 'motion-canvas')
  assert.equal(spec.layers[0].composition.template, 'line-chart')
  assert.deepEqual(spec.layers[0].composition.params, { values: [2, 5, 3] })
  assert.equal(validateSpec(spec).valid, true)
})

test('aceita declarações de formatos externos sem executar código do pacote', () => {
  const formats = normalizeCreativeFormats({ protocol: CREATIVE_CANVAS_FORMAT_PROTOCOL, version: '1.0', formats: [
    { id: 'motion-video', package: 'canvas-generator', kind: 'motion-canvas', label: 'Gerar Motion', endpoint: '/canvas-generator/api/motion-project', capabilities: ['video', 'mp4'] },
    { id: '', package: 'invalido', kind: 'unsafe' },
  ] })
  assert.equal(formats.length, 1)
  assert.equal(formats[0].endpoint, '/canvas-generator/api/motion-project')
})

test('geração em Novo usa o endpoint anunciado pelo formato', () => {
  assert.equal(generationEndpoint({ id: 'ai-video', endpoint: '/video-ai/api/create' }), '/video-ai/api/create')
  assert.equal(generationEndpoint({ id: 'motion-video' }), '/canvas-generator/api/motion-project')
  assert.equal(generationEndpoint({ id: 'tiktok-video' }), '/canvas-generator/api/generate')
})

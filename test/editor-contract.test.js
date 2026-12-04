import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = new URL('..', import.meta.url).pathname
const stage = readFileSync(join(root, 'views/CanvasStage.svelte'), 'utf8')
const index = readFileSync(join(root, 'views/Index.svelte'), 'utf8')

test('canvas usa a página canônica do CreativeSpec ao montar e recarregar', () => {
  assert.match(stage, /const page = spec\.pages\?\.\[0\]/)
  assert.match(stage, /page\.canvas\?\.background/)
  assert.match(stage, /page\.layers \|\| \[\]/)
  assert.doesNotMatch(stage, /spec\.canvas\.background/)
  assert.doesNotMatch(stage, /for \(const layer of spec\.layers\)/)
})

test('criação abre imediatamente, salva depois do mount e camadas são clicáveis', () => {
  assert.match(index, /screen='editor'.*setTimeout\(\(\)=>\{stage\?\.reload\(\);void persist\(true\)\}/s)
  assert.match(index, /on:click=\{e=>toggleLayerSelection\(e,layer\.id\)\}/)
  assert.doesNotMatch(index, /background:\{type:'solid',color:'#2563eb'/)
})

test('botão principal abre o seletor de formato antes de criar', () => {
  const home = readFileSync(join(root, 'views/ProjectHome.svelte'), 'utf8')
  assert.match(home, /function openPicker\(\)/)
  assert.match(home, /class="new-project[^"]*" on:click=\{openPicker\}/)
  assert.match(home, /dispatch\('create', \{ template, \.\.\.dimensions \}\)/)
})

test('Canvas Generator aparece na lista de formatos e abre o formulário', () => {
  const home = readFileSync(join(root, 'views/ProjectHome.svelte'), 'utf8')
  assert.match(home, /function openGenerator\(\) \{ picker = true; custom = false; generatorSelected = true/)
  assert.match(home, /class="generator-action" on:click=\{openGenerator\}/)
  assert.match(home, /Generate with Canvas Generator/)
})

test('Novo coloca formatos declarados por pacotes em Addons e abre TikTok e Motion no mesmo gerador', () => {
  const home = readFileSync(join(root, 'views/ProjectHome.svelte'), 'utf8')
  assert.match(home, /openExternalFormat/)
  assert.match(home, /#each formats as format/)
  assert.match(home, /Addons/)
  assert.match(home, /class="addon-grid"/)
  assert.match(home, /format=\{selectedFormat\}/)
  assert.match(index, /CreativeCanvasFormats/)
})

test('Adicionar descobre fontes de áudio e as insere na marcação atual', () => {
  assert.match(index, /api\/sources/)
  assert.match(index, /sourceQuery/)
  assert.match(index, /sourcePreview/)
  assert.match(index, /timing:\{start,\s*duration,\s*offset:0\}/)
  assert.match(index, /assetId:asset\.id/)
  assert.match(index, /Myinstants/)
})

test('TikTok mantém apenas o fluxo padrão de vídeo com roteiro', () => {
  const form = readFileSync(join(root, 'views/GeneratorForm.svelte'), 'utf8')
  assert.doesNotMatch(form, /Modo de criação/)
  assert.doesNotMatch(form, /Cena animada 2D/)
  assert.doesNotMatch(form, /generationMode/)
})

test('prévia Motion acompanha o tempo da timeline sem aceitar respostas atrasadas', () => {
  const stage = readFileSync(new URL('../views/CanvasStage.svelte', import.meta.url), 'utf8')
  assert.match(stage, /async function refreshCompositionPreview/)
  assert.match(stage, /previewRequest !== request/)
  assert.match(stage, /refreshCompositionPreview\(object, layer, time\)/)
})

test('timeline apresenta composição Motion como Motion e orienta a prévia', () => {
  const timeline = readFileSync(join(root, 'views/Timeline.svelte'), 'utf8')
  assert.match(timeline, /layer\.type === 'composition'.*'Motion'/)
  assert.match(timeline, /Play or scrub to preview the animation/)
  assert.doesNotMatch(timeline, />\{layer\.type\} ·/)
})

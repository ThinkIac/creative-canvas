import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const logosRoot = path.dirname(path.resolve(path.dirname(require.resolve('logos')), '../../package.json'))
const engineUrl = pathToFileURL(path.join(logosRoot, 'dist/src/modules/views/engine.js')).href
const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const packagesRoot = path.dirname(packageRoot)
const workspaceRoot = path.dirname(packagesRoot)

test('renderiza a entrada no SSR sem globais do navegador', async () => {
  const cacheDir = mkdtempSync(path.join(tmpdir(), 'creative-canvas-ssr-'))
  const originalCwd = process.cwd()

  try {
    process.chdir(workspaceRoot)
    const engineModule = await import(engineUrl)
    const { SvelteEngine } = engineModule.default ?? engineModule
    const engine = new SvelteEngine(cacheDir)
    const html = await engine.render(
      path.join(packageRoot, 'views/Index.svelte'),
      'creative-canvas__Index_ssr',
      {},
      packagesRoot,
    )

    assert.match(html, /Creative Canvas/)
    assert.match(html, /<main data-theme="dark"[^>]*>/)
    const source = readFileSync(path.join(packageRoot, 'views/Index.svelte'), 'utf8')
    assert.match(source, /Story \/ Reels/)
    assert.match(source, /Custom size/)
    assert.match(html, /Search projects/)
    assert.match(source, /CanvasStage/)
    assert.match(source, /ProjectHome/)
    assert.match(source, /api\/projects/)
    assert.match(source, /creative-canvas:projects/)
    assert.match(source, /api\/export/)
    assert.doesNotMatch(source, /selectionWidth|selectionHeight|\{@html preview\}/)
  } finally {
    process.chdir(originalCwd)
    rmSync(cacheDir, { recursive: true, force: true })
  }
})

import { readdir, readFile } from 'node:fs/promises'
import { LAYER_EDITOR_PROTOCOL } from './layer-editor-contract.js'
export { LAYER_EDITOR_PROTOCOL } from './layer-editor-contract.js'
const packages = new URL('../../', import.meta.url)

export async function discoverLayerEditors(root = packages) {
  const entries = await readdir(root, { withFileTypes: true }).catch(() => [])
  const editors = await Promise.all(entries.map(async entry => {
    const id = entry.name
    if (!entry.isDirectory() || !/^[a-z0-9][a-z0-9._-]{0,79}$/i.test(id)) return null
    try {
      const pkg = JSON.parse(await readFile(new URL(`${id}/package.json`, root), 'utf8'))
      const editor = pkg.manifest?.creativeCanvasLayerEditor
      if (editor?.protocol !== LAYER_EDITOR_PROTOCOL ||
          !/^api\/[a-z0-9][a-z0-9/_-]*$/i.test(editor.route) ||
          typeof editor.label !== 'string' || !editor.label.trim()) return null
      return { id, url: `/${id}/${editor.route}`, label: editor.label.trim().slice(0, 80) }
    } catch { return null }
  }))
  return editors.filter(Boolean).sort((a, b) => a.label.localeCompare(b.label))
}

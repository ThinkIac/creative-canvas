import { normalizeLayerExtensions } from './layer-extensions.js'

export const LAYER_EDITOR_PROTOCOL = 'thinkiac.creative-canvas.layer-editor/v1'

export function layerEditorResult(editor, message) {
  if (typeof message?.image !== 'string' || message.image.length > 4_000_000 ||
      !/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(message.image)) {
    throw new Error('The editor did not return a valid PNG.')
  }
  const extensions = normalizeLayerExtensions({ [editor.id]: message.data })
  if (!extensions || !Object.hasOwn(extensions, editor.id)) throw new Error('Invalid layer editor data.')
  return { src: message.image, extensions }
}

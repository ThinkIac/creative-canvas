// Small, declarative extension point for actions shown in the editor header.
// A host or a plugin can register the same shape in the browser via
// window.CreativeCanvasHeader.register(action). Keeping this contract data-only
// prevents third-party code from being executed by the editor.
export const CREATIVE_CANVAS_HEADER_PROTOCOL = 'thinkiac.creative-canvas.header-actions/v1'

export function normalizeHeaderAction(action = {}) {
  const id = String(action.id || '').replace(/[^a-z0-9._-]/gi, '').slice(0, 80)
  if (!id) throw new Error('Ação de cabeçalho sem id')
  const label = String(action.label || id).replace(/[<>\u0000-\u001f]/g, '').slice(0, 80)
  const endpoint = String(action.endpoint || '').trim()
  if (endpoint && !endpoint.startsWith('/creative-canvas/api/')) throw new Error('Endpoint da ação deve pertencer ao Creative Canvas')
  return { id, label, title: String(action.title || label).slice(0, 160), endpoint, method: action.method === 'GET' ? 'GET' : 'POST', order: Number.isFinite(Number(action.order)) ? Number(action.order) : 100, requiresAudio: action.requiresAudio === true }
}

export function builtinHeaderActions() {
  return [normalizeHeaderAction({ id: 'audio-transcript', label: 'Analyze audio', title: 'Transcribe and timestamp words', endpoint: '/creative-canvas/api/transcript', requiresAudio: true, order: 40 })]
}

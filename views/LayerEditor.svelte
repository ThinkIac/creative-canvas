<script>
  import { createEventDispatcher } from 'svelte'
  import { LAYER_EDITOR_PROTOCOL, layerEditorResult } from '../lib/layer-editor-contract.js'

  export let editor
  export let layer
  export let documentSize
  export let theme

  const dispatch = createEventDispatcher()
  let frame, error = '', ready = false

  function show(dialog) {
    dialog.showModal()
    const timeout = setTimeout(() => {
      if (!ready) error = 'The editor could not load. Close and try again.'
    }, 15000)
    return { destroy() { clearTimeout(timeout); dialog.close() } }
  }

  function sendInit() {
    frame?.contentWindow?.postMessage({
      protocol: LAYER_EDITOR_PROTOCOL, type: 'init', data: layer?.extensions?.[editor.id],
      width: documentSize.width, height: documentSize.height, theme,
    }, '*')
  }

  function receive(event) {
    if (event.source !== frame?.contentWindow || event.origin !== 'null') return
    const message = event.data
    if (message?.protocol !== LAYER_EDITOR_PROTOCOL) return
    if (message.type === 'ready') {
      ready = true
      error = ''
      sendInit()
    } else if (message.type === 'error') {
      error = String(message.message || 'The editor could not start.').slice(0, 300)
    } else if (ready && message.type === 'apply') {
      try { dispatch('apply', layerEditorResult(editor, message)) }
      catch (cause) { error = cause.message }
    }
  }
  $: if (ready && theme) frame?.contentWindow?.postMessage({ protocol: LAYER_EDITOR_PROTOCOL, type: 'theme', theme }, '*')
</script>

<svelte:window on:message={receive}/>
<dialog data-theme={theme} use:show aria-label={editor.label} on:cancel|preventDefault={() => dispatch('close')}>
  <header>
    <strong>{editor.label}</strong>
    <button type="button" on:click={() => dispatch('close')}>Close</button>
  </header>
  {#if error}<p role="alert">{error}</p>{:else if !ready}<p role="status">Loading editor…</p>{/if}
  <iframe bind:this={frame} src={editor.url} title={editor.label} sandbox="allow-scripts" referrerpolicy="no-referrer"></iframe>
</dialog>

<style>
  dialog{box-sizing:border-box;width:min(96vw,1100px);height:min(92dvh,850px);max-width:none;max-height:none;padding:0;border:1px solid var(--tk-border);border-radius:var(--tk-radius-lg,14px);background:var(--tk-bg);color:var(--tk-text);overflow:hidden}
  dialog[open]{display:flex;flex-direction:column}
  dialog::backdrop{background:rgba(0,0,0,.6)}
  header{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:8px 14px;border-bottom:1px solid var(--tk-border)}
  button{font:inherit;padding:7px 12px;border:1px solid var(--tk-border);border-radius:8px;background:var(--tk-surface);color:inherit;cursor:pointer}
  iframe{flex:1;min-height:0;width:100%;border:0}
  p{margin:8px 14px}
  @media(max-width:600px){dialog{width:100vw;height:100dvh;border-radius:0}}
</style>

<script>
  import { createEventDispatcher } from 'svelte'
  export let format = {}
  const dispatch = createEventDispatcher()
  let topic = '', duration = 5, busy = false, error = ''

  async function submit() {
    if (busy || topic.trim().length < 4) return
    busy = true; error = ''
    try {
      const response = await fetch(format.endpoint || '/canvas-generator/api/motion-element', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic: topic.trim(), duration: Number(duration) }),
      })
      const result = await response.json()
      if (!response.ok || !result.success || !result.scene) throw new Error(result.error || 'Could not generate the Motion element.')
      dispatch('generated', { scene: result.scene, topic: topic.trim(), duration: Number(duration) })
    } catch (cause) { error = cause.message }
    finally { busy = false }
  }
</script>

<form on:submit|preventDefault={submit} aria-label="Generate elemento Motion Canvas">
  <p>Create an animated vector composition and add it at the playhead.</p>
  <label>Animation description<textarea bind:value={topic} required minlength="4" maxlength="2000" rows="6" placeholder="e.g. A circle becomes a chart and the title fades in"></textarea></label>
  <label>Duration (seconds)<input type="number" bind:value={duration} min="1" max="120" step="1" required></label>
  <button class="primary" disabled={busy || topic.trim().length < 4}>{busy ? 'Generating…' : 'Generate and add'}</button>
  {#if error}<p class="error" role="alert">{error}</p>{/if}
</form>

<style>
  form{display:grid;gap:10px}p{margin:0;color:var(--tk-muted);font-size:12px;line-height:1.45}label{display:grid;gap:5px;font-size:12px}textarea,input{box-sizing:border-box;width:100%;background:var(--tk-bg);color:var(--tk-text);border:1px solid var(--tk-border);border-radius:var(--tk-radius-md);padding:9px;font:inherit}.primary{padding:10px;border:0;border-radius:var(--tk-radius-md);background:var(--tk-accent);color:var(--tk-on-accent);cursor:pointer}.primary:disabled{opacity:.55;cursor:wait}.error{color:#d94b4b}
</style>

<script>
  import { createEventDispatcher, onDestroy, onMount } from 'svelte'

  export let busy = false
  const dispatch = createEventDispatcher()
  let topic = '', durationSeconds = 15, format = 'horizontal', captions = true, error = '', status = '', poller
  $: dimensions = format === 'vertical' ? { width: 720, height: 1280 } : format === 'square' ? { width: 1080, height: 1080 } : { width: 1280, height: 720 }

  let modelAccess = '', modelGroups = [], modelsLoading = true, modelsError = ''
  onMount(async () => {
    try {
      const response = await fetch('/agent/models')
      if (!response.ok) throw new Error()
      const payload = await response.json()
      const catalog = payload.data ?? payload
      if (!Array.isArray(catalog.accesses)) throw new Error()
      const groups = new Map()
      for (const access of catalog.accesses) {
        const text = access.capabilities?.modalities?.text
        if (!access.enabled || !access.authenticated || !access.available || text?.input === false || text?.output === false) continue
        const provider = access.provider
        const pool = access.metadata?.poolLabel || access.accessId
        const label = pool && pool !== provider ? `${access.name} · ${pool}` : access.name
        if (!groups.has(provider)) groups.set(provider, [])
        groups.get(provider).push({ id: access.id, label })
      }
      modelGroups = [...groups].sort(([a], [b]) => a.localeCompare(b))
    } catch {
      modelsError = 'Could not load models. Close and reopen the form to try again.'
    } finally {
      modelsLoading = false
    }
  })

  async function request(path, body) {
    const response = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const result = await response.json().catch(() => null)
    if (!response.ok || !result?.success) throw new Error(result?.error || `Code Cinema failed (HTTP ${response.status}).`)
    return result
  }
  async function waitForJob(id) {
    const response = await fetch(`/creative-code/api/jobs/${encodeURIComponent(id)}`)
    const result = await response.json().catch(() => null)
    if (!response.ok || !result?.success) throw new Error(result?.error || 'Could not check render progress.')
    const job = result.job
    status = job.status === 'authoring' ? 'Writing the script and scene code…' : job.status === 'queued' ? 'Waiting in queue…' : job.status === 'rendering' ? `Rendering: ${job.progress || 0}%` : job.status === 'composing' ? 'Building the timeline…' : job.status === 'validating' ? 'Validating the video…' : 'Preparing scenes…'
    if (job.status === 'completed') return result.project
    if (job.status === 'failed' || job.status === 'cancelled') throw new Error(job.error || 'Render canceled.')
    return null
  }
  async function submit() {
    if (busy) return
    busy = true; error = ''; status = 'Sending to the queue…'
    try {
      const started = await request('/creative-code/api/generate', { topic, durationSeconds: Number(durationSeconds), ...dimensions, fps: 24, captions, ...(modelAccess ? { modelAccess } : {}) })
      const project = await new Promise((resolve, reject) => {
        const poll = async () => {
          try {
            const done = await waitForJob(started.job.id)
            if (done) resolve(done)
            else if (!destroyed) poller = setTimeout(poll, 1000)
          } catch (cause) { reject(cause) }
        }
        void poll()
      })
      dispatch('generated', { project })
    } catch (cause) { error = cause.message } finally { busy = false; status = '' }
  }
  let destroyed = false
  onDestroy(() => { destroyed = true; clearTimeout(poller) })
</script>

<form on:submit|preventDefault={submit} aria-label="Generate video with Code Cinema">
  <p>Create Three.js scenes from code, review the frames, and edit the video in the timeline.</p>
  <fieldset disabled={busy}>
    <label>Briefing<input bind:value={topic} required minlength="4" maxlength="2000" placeholder="e.g. A cinematic journey inside a CPU"></label>
    <div class="row"><label>Duration<input type="number" bind:value={durationSeconds} min="3" max="120" required></label><label>Format<select bind:value={format}><option value="horizontal">Horizontal 16:9</option><option value="vertical">Vertical 9:16</option><option value="square">Square</option></select></label></div>
    <label>Authoring model
      <select bind:value={modelAccess} disabled={modelsLoading}>
        <option value="">{modelsLoading ? 'Loading models…' : 'Automatic (Runtime)'}</option>
        {#each modelGroups as [provider, models] (provider)}
          <optgroup label={provider}>
            {#each models as model (model.id)}
              <option value={model.id}>{model.label}</option>
            {/each}
          </optgroup>
        {/each}
      </select>
    </label>
    {#if modelsError}<small role="status">{modelsError}</small>{/if}
    <label class="check"><input type="checkbox" bind:checked={captions}>Add captions to the timeline</label>
    <small>The video renders in an isolated job. You can edit the composition and captions and render it again in Canvas.</small>
    <button class="primary" type="submit">Generate video from code</button>
  </fieldset>
  {#if status}<p role="status">{status}</p>{/if}
  {#if error}<p role="alert">{error}</p>{/if}
</form>

<style>
  form{max-height:65dvh;overflow:auto}p,small{font-size:12px;color:var(--tk-muted);line-height:1.5}fieldset{border:0;padding:0;display:grid;gap:12px;min-width:0}label{display:grid;gap:5px;font-size:12px}.row{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}input,select{box-sizing:border-box;width:100%;min-width:0;background:var(--tk-bg);color:var(--tk-text);border:1px solid var(--tk-border);border-radius:var(--tk-radius-md);padding:9px;font:inherit}.check{display:flex;align-items:center}.check input{width:auto}.primary{padding:12px;border:0;border-radius:var(--tk-radius-md);background:var(--tk-accent);color:var(--tk-on-accent);cursor:pointer}fieldset:disabled{opacity:.6}@media(max-width:420px){.row{grid-template-columns:1fr}}
</style>

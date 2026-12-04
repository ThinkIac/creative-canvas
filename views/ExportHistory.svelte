<script>
  import { createEventDispatcher, onMount } from 'svelte'

  export let projectId = ''
  export let version = 0
  export let busy = false

  const dispatch = createEventDispatcher()
  const dates = new Intl.DateTimeFormat(undefined, { dateStyle: 'short', timeStyle: 'short' })
  let items = [], loading = false, error = '', deleting = '', request = 0, mounted = false
  let base
  $: base = `/creative-canvas/api/projects/${encodeURIComponent(projectId)}/exports`
  $: if (mounted && projectId) void refresh(base, version)

  onMount(() => {
    mounted = true
    return () => { request++; mounted = false }
  })

  async function read(url, options) {
    const response = await fetch(url, { cache: 'no-store', ...options })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const data = await response.json()
    if (!data.success) throw new Error(data.error || 'Export history is unavailable.')
    return data
  }

  async function refresh(url, _version) {
    const current = ++request
    loading = true
    error = ''
    try {
      const data = await read(url)
      if (current === request) items = data.exports
    } catch (cause) {
      if (current === request) error = cause.message
    } finally {
      if (current === request) loading = false
    }
  }

  async function remove(item) {
    const match = item.scope === 'legacy' ? '\nThis older export was matched by name and date.' : ''
    if (!window.confirm(`Permanently delete “${item.name}”?${match}`)) return
    deleting = item.path
    error = ''
    try {
      await read(`${base}/${item.destination}/${item.scope}/${encodeURIComponent(item.name)}`, { method: 'DELETE' })
      if (!mounted) return
      items = items.filter(file => file.path !== item.path)
      dispatch('deleted', item)
      void refresh(base, version)
    } catch (cause) {
      if (mounted) error = cause.message
    } finally { deleting = '' }
  }

  function sizeLabel(bytes) {
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1024 ** 2) return `${Math.round(bytes / 1024)} KB`
    return `${(bytes / 1024 ** 2).toFixed(1)} MB`
  }
</script>

<section aria-label="Recent exports">
  <h3>Recent exports</h3>
  {#if !projectId}
    <p>Save the project to keep its export history.</p>
  {:else if loading && !items.length}
    <p role="status">Loading exports…</p>
  {:else if !items.length && !error}
    <p>No exports for this project yet.</p>
  {/if}
  {#if error}
    <div class="feedback"><p role="alert">{error}</p><button on:click={()=>refresh(base,version)}>Retry</button></div>
  {/if}
  {#if items.length}
    <ul aria-busy={loading}>
      {#each items as item (item.path)}
        <li>
          <div class="file">
            <strong>{item.name}</strong>
            <small>{dates.format(new Date(item.createdAt))} · {sizeLabel(item.size)}{item.scope === 'legacy' ? ' · Matched by name' : ''}</small>
          </div>
          <div class="actions">
            {#if /\.gif$/i.test(item.name)}
              <a href={item.url} download={item.name} aria-label={`Download ${item.name}`}>Download</a>
            {:else}
              <a href={item.url} target="_blank" rel="noreferrer" aria-label={`Open ${item.name}`}>Open</a>
            {/if}
            <button disabled={busy || !!deleting} aria-label={`Delete ${item.name}`} on:click={()=>remove(item)}>{deleting === item.path ? 'Deleting…' : 'Delete'}</button>
          </div>
        </li>
      {/each}
    </ul>
  {/if}
</section>

<style>
  section { display: grid; gap: 8px; margin-top: 16px; padding-top: 12px; border-top: 1px solid var(--tk-border) }
  h3, p { margin: 0 }
  h3 { font-size: 13px }
  p, small { color: var(--tk-muted); font-size: 12px; overflow-wrap: anywhere }
  ul { display: grid; gap: 6px; margin: 0; padding: 0; list-style: none }
  li, .feedback { display: flex; align-items: center; flex-wrap: wrap; gap: 8px }
  li { padding: 8px; border: 1px solid var(--tk-border); border-radius: var(--tk-radius-md); background: var(--tk-bg) }
  .file { display: grid; gap: 3px; min-width: 0; flex: 1 1 150px; overflow-wrap: anywhere }
  .file strong { font-size: 12px }
  .actions { display: flex; gap: 5px; flex-wrap: wrap }
  button, a { display: inline-flex; align-items: center; min-height: 36px; padding: 5px 8px; border: 1px solid var(--tk-border); border-radius: var(--tk-radius-md); background: var(--tk-surface); color: var(--tk-text); font: inherit; text-decoration: none; cursor: pointer }
  button:disabled { opacity: .55; cursor: default }
  button:focus-visible, a:focus-visible { outline: 2px solid var(--tk-accent); outline-offset: -2px }
  @media (pointer: coarse) { button, a { min-height: 44px } }
</style>

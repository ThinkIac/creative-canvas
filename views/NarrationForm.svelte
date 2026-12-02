<script>
  import { createEventDispatcher } from 'svelte'
  export let generator = {}
  export let format = {}
  const dispatch = createEventDispatcher()
  let values = { captions: true }, provider = '', providerOptions = {}, busy = false, error = '', loadingOptions = {}
  $: schema = format.uiSchema?.properties || {}
  $: providers = (generator.voiceProviders || []).filter(item => item?.available)
  $: if (!providers.some(item => item.id === provider)) provider = providers[0]?.id || ''
  $: selectedProvider = providers.find(item => item.id === provider)
  $: providerSchema = selectedProvider?.uiSchema?.properties || {}
  $: if (selectedProvider) prepareProvider(selectedProvider)
  async function prepareProvider(item) {
    const defaults = {}
    for (const [key, field] of Object.entries(item.uiSchema?.properties || {})) {
      if (field.default !== undefined && providerOptions[key] === undefined) defaults[key] = field.default
      if (field.enumSource && !field.enum && providerOptions[`__choices_${key}`] === undefined) await loadChoices(item.id, key, field)
    }
    if (Object.keys(defaults).length) providerOptions = { ...defaults, ...providerOptions }
  }
  async function loadChoices(providerId, key, field) {
    const token = `${providerId}:${key}`
    if (loadingOptions[token]) return
    loadingOptions = { ...loadingOptions, [token]: true }
    try {
      const response = await fetch(field.enumSource.url), data = await response.json()
      const items = field.enumSource.path.split('.').reduce((value, part) => value?.[part], data) || []
      const choices = Array.isArray(items) ? items.map(item => ({ value: String(item?.[field.enumSource.value] ?? ''), label: String(item?.[field.enumSource.label] ?? item?.[field.enumSource.value] ?? '') })).filter(item => item.value) : []
      providerOptions = { ...providerOptions, [`__choices_${key}`]: choices }
    } catch { providerOptions = { ...providerOptions, [`__choices_${key}`]: [] } }
    finally { loadingOptions = { ...loadingOptions, [token]: false } }
  }
  const setValue = (key, value) => values = { ...values, [key]: value }
  const setProviderOption = (key, value) => providerOptions = { ...providerOptions, [key]: value }
  const choices = (field, key) => field.enum || providerOptions[`__choices_${key}`] || []
  async function submit() {
    if (busy || !String(values.text || '').trim() || !provider) return
    busy = true; error = ''
    try {
      const options = Object.fromEntries(Object.entries(providerOptions).filter(([key]) => !key.startsWith('__')))
      const response = await fetch(format.endpoint || '/canvas-generator/api/narration', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ ...values, voiceProvider: provider, providerOptions: options }) })
      const result = await response.json()
      if (!response.ok || !result.success) throw new Error(result.error || 'Could not generate the voice.')
      dispatch('generated', result)
    } catch (e) { error = e.message } finally { busy = false }
  }
</script>

<form on:submit|preventDefault={submit} aria-label="Generate voice">
  <p>Insert audio at the playhead.</p>
  {#each Object.entries(schema) as [key, field]}
    {#if key === 'voiceProvider'}
      <label>{field.title}<select bind:value={provider} disabled={!providers.length}>{#each providers as item}<option value={item.id}>{item.label}</option>{/each}</select></label>
    {:else if field.type === 'boolean'}
      <label class="check"><input type="checkbox" checked={values[key] ?? field.default ?? false} on:change={event=>setValue(key,event.currentTarget.checked)}>{field.title}</label>
    {:else if field.widget === 'textarea'}
      <label>{field.title}<textarea value={values[key] || ''} on:input={event=>setValue(key,event.currentTarget.value)} maxlength={field.maxLength} rows="6" placeholder="Enter the narration text." required={field.required}></textarea></label>
    {:else}<label>{field.title}<input value={values[key] || ''} on:input={event=>setValue(key,event.currentTarget.value)} maxlength={field.maxLength} required={field.required}></label>
    {/if}
  {/each}
  {#if selectedProvider}<fieldset><legend>Settings for {selectedProvider.label}</legend>{#each Object.entries(providerSchema) as [key, field]}
    {#if field.widget === 'textarea'}<label>{field.title}<textarea value={providerOptions[key] || ''} on:input={event=>setProviderOption(key,event.currentTarget.value)} maxlength={field.maxLength} rows="3"></textarea></label>
    {:else if field.widget === 'select'}<label>{field.title}<select value={providerOptions[key] || ''} on:change={event=>setProviderOption(key,event.currentTarget.value)} required={!field.optional}><option value="">{loadingOptions[`${provider}:${key}`] ? 'Loading…' : 'Use default'}</option>{#each choices(field,key) as choice}<option value={choice.value ?? choice}>{choice.label ?? choice}</option>{/each}</select></label>
    {:else}<label>{field.title}<input type={field.type === 'number' ? 'number' : 'text'} value={providerOptions[key] ?? ''} min={field.minimum} max={field.maximum} step={field.step} maxlength={field.maxLength} on:input={event=>setProviderOption(key,field.type === 'number' ? Number(event.currentTarget.value) : event.currentTarget.value)}></label>
    {/if}
  {/each}</fieldset>{/if}
  {#if !providers.length}<small>Set up a voice provider before generating.</small>{/if}
  <button class="primary" disabled={busy || !providers.length}>{busy?'Generating…':'Generate voice'}</button>
  {#if error}<p class="error" role="alert">{error}</p>{/if}
</form>
<style>form,fieldset{display:grid;gap:10px}fieldset{margin:0;padding:10px;border:1px solid var(--tk-border);border-radius:var(--tk-radius-md)}legend,p,small{font-size:12px;color:var(--tk-muted);line-height:1.45}label{display:grid;gap:5px;font-size:12px}textarea,select,input{box-sizing:border-box;width:100%;background:var(--tk-bg);color:var(--tk-text);border:1px solid var(--tk-border);border-radius:var(--tk-radius-md);padding:9px;font:inherit}.check{display:flex;align-items:center}.check input{width:auto}.primary{padding:10px;border:0;border-radius:var(--tk-radius-md);background:var(--tk-accent);color:var(--tk-on-accent);cursor:pointer}.error{color:#d94b4b}</style>

<script>
  import { createEventDispatcher, onMount } from 'svelte'
  export let format = {}
  export let generator = {}
  export let busy = false
  const dispatch = createEventDispatcher()
  let topic = '', duration = 20, error = '', narratedCaptions = false, voiceProvider = '', providerOptions = {}, loadingOptions = {}
  $: isRemotion = format.id === 'remotion-video'
  $: isMotionCanvas = format.id === 'motion-video'
  $: voiceProviders = (generator.voiceProviders || []).filter(item => item?.available)
  $: narrationAvailable = isRemotion && voiceProviders.length > 0
  $: if (!voiceProviders.some(item => item.id === voiceProvider)) voiceProvider = voiceProviders[0]?.id || ''
  $: selectedProvider = voiceProviders.find(item => item.id === voiceProvider)
  $: providerSchema = selectedProvider?.uiSchema?.properties || {}
  $: if (selectedProvider) prepareProvider(selectedProvider)
  onMount(async () => {
    if (!isRemotion) return
    try {
      const response = await fetch('/canvas-generator/api/info')
      const info = await response.json()
      if (response.ok && info.success && info.id === 'canvas-generator') generator = info
    } catch { /* Canvas Generator é opcional. */ }
  })
  async function prepareProvider(provider) {
    const defaults = {}
    for (const [key, field] of Object.entries(provider.uiSchema?.properties || {})) {
      if (field.default !== undefined && providerOptions[key] === undefined) defaults[key] = field.default
      if (field.enumSource && !field.enum && providerOptions[`__choices_${provider.id}_${key}`] === undefined) loadChoices(provider.id, key, field)
    }
    if (Object.keys(defaults).length) providerOptions = { ...defaults, ...providerOptions }
  }
  async function loadChoices(providerId, key, field) {
    const token = `${providerId}:${key}`
    loadingOptions = { ...loadingOptions, [token]: true }
    providerOptions = { ...providerOptions, [`__choices_${providerId}_${key}`]: [] }
    try {
      const response = await fetch(field.enumSource.url)
      const payload = await response.json()
      const raw = field.enumSource.path.split('.').reduce((value, part) => value?.[part], payload)
      const choices = (Array.isArray(raw) ? raw : []).map(item => ({ value: item?.[field.enumSource.value], label: item?.[field.enumSource.label] })).filter(item => item.value)
      providerOptions = { ...providerOptions, [`__choices_${providerId}_${key}`]: choices }
    } catch { providerOptions = { ...providerOptions, [`__choices_${providerId}_${key}`]: [] } }
    finally { loadingOptions = { ...loadingOptions, [token]: false } }
  }
  const setProviderOption = (key, value) => providerOptions = { ...providerOptions, [key]: value }
  const choices = (field, key) => field.enum || providerOptions[`__choices_${voiceProvider}_${key}`] || []
  async function submit() {
    if (busy) return
    busy = true; error = ''
    try {
      const cleanOptions = Object.fromEntries(Object.entries(providerOptions).filter(([key]) => !key.startsWith('__')))
      const response = await fetch(format.endpoint || '/canvas-generator/api/motion-project', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ topic, duration, mode: isRemotion ? 'remotion' : isMotionCanvas ? 'motion-canvas' : 'free', narratedCaptions: narrationAvailable && narratedCaptions, voiceProvider, providerOptions: cleanOptions }) })
      const result = await response.json()
      if (!response.ok || !result.success) throw new Error(result.error || `Could not generate the project ${isRemotion ? 'Remotion' : isMotionCanvas ? 'Motion' : 'HTML Animation'}.`)
      dispatch('generated', result)
    } catch (cause) { error = cause.message } finally { busy = false }
  }
</script>

<form on:submit|preventDefault={submit} aria-label={isRemotion ? 'Generate Remotion' : isMotionCanvas ? 'Generate Motion' : 'Generate HTML Animation'}>
  <p>{isRemotion ? 'Describe the script and style. AI builds Remotion scenes in an editable timeline with preview and export.' : isMotionCanvas ? 'Describe the vector animation, its scenes, and visual style. AI creates editable Motion elements in the timeline.' : 'Describe the animation, scenes, and visual style you want.'}</p>
  <fieldset disabled={busy}>
    <label>Animation description<textarea bind:value={topic} required minlength="4" maxlength="2000" rows="5" placeholder="Describe what appears, how it moves, and how it should look"></textarea></label>
    <label>Duration (seconds)<input type="number" bind:value={duration} min="1" max="120" required></label>
    {#if narrationAvailable}<label class="check"><input type="checkbox" bind:checked={narratedCaptions}>Generate narration and captions</label>{/if}
    {#if narrationAvailable && narratedCaptions}
      <label>Voice provider<select bind:value={voiceProvider}>{#each voiceProviders as provider}<option value={provider.id}>{provider.label}</option>{/each}</select></label>
      {#each Object.entries(providerSchema) as [key, field]}
        {#if field.widget === 'select'}<label>{field.title}<select value={providerOptions[key] || ''} on:change={event=>setProviderOption(key,event.currentTarget.value)} required={!field.optional}><option value="">{loadingOptions[`${voiceProvider}:${key}`] ? 'Updating…' : 'Use default'}</option>{#each choices(field,key) as choice}<option value={choice.value ?? choice}>{choice.label ?? choice}</option>{/each}</select></label>
        {:else}<label>{field.title}<input type={field.type === 'number' ? 'number' : 'text'} value={providerOptions[key] ?? ''} on:input={event=>setProviderOption(key,field.type === 'number' ? Number(event.currentTarget.value) : event.currentTarget.value)}></label>{/if}
      {/each}
    {/if}
    <small>{isRemotion ? 'The project keeps the Remotion storyboard and creates layers you can adjust in the timeline.' : isMotionCanvas ? 'AI creates a Motion composition you can preview and export as MP4.' : 'AI creates 2D scenes in the timeline that you can preview and export as MP4.'}</small>
    <button class="primary" type="submit">{busy ? `Generating ${isRemotion ? 'Remotion' : isMotionCanvas ? 'Motion' : 'HTML Animation'}…` : `Generate ${isRemotion ? 'Remotion' : isMotionCanvas ? 'Motion' : 'HTML Animation'}`}</button>
  </fieldset>
  {#if error}<p role="alert">{error}</p>{/if}
</form>

<style>
  form{max-height:65dvh;overflow:auto}p,small{font-size:12px;color:var(--tk-muted);line-height:1.5}fieldset{border:0;padding:0;display:grid;gap:12px;min-width:0}label{display:grid;gap:5px;font-size:12px}input,textarea,select{box-sizing:border-box;width:100%;min-width:0;background:var(--tk-bg);color:var(--tk-text);border:1px solid var(--tk-border);border-radius:var(--tk-radius-md);padding:9px;font:inherit}.check{display:flex;align-items:center;gap:8px}.check input{width:auto}button{padding:12px;border:0;border-radius:var(--tk-radius-md);background:var(--tk-accent);color:var(--tk-on-accent);cursor:pointer}fieldset:disabled{opacity:.6}
</style>

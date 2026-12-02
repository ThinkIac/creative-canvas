<script>
  import { createEventDispatcher } from 'svelte'
  import { generationEndpoint } from '../lib/formats.js'
  export let generator
  export let format = null
  export let busy = false
  const dispatch = createEventDispatcher()
  let topic = '', text = '', durationSeconds = 30, aspectFormat = 'story', captionPosition = 'bottom', captionMode = 'blocks', wordsPerCaption = 4, animation = 'fade', motionTemplate = 'flow', narration = false, voice = '', voiceProvider = 'local', elevenVoiceId = '', elevenModelId = '', elevenVoices = [], elevenModels = [], elevenLoading = false, elevenLoaded = false, files = [], filePreviews = [], audioFile, error = '', progress = '', imageProvider = 'none', providerQuery = '', providerItems = [], providerSelected = [], autoProviderMedia = [], autoProviderLoading = false, providerLoading = false, voiceProviderInitialized = false, scriptDraft = null, scriptLoading = false
  $: isMotion = format?.id === 'motion-video'
  $: {
    const voiceAvailable = generator?.narrationAvailable || generator?.elevenlabsConfigured
    if (!voiceAvailable) voiceProviderInitialized = false
    else if (!voiceProviderInitialized) {
      voiceProvider = generator?.narrationAvailable ? 'local' : 'elevenlabs'
      voiceProviderInitialized = true
    } else if (voiceProvider === 'local' && !generator?.narrationAvailable) voiceProvider = 'elevenlabs'
    else if (voiceProvider === 'elevenlabs' && !generator?.elevenlabsConfigured) voiceProvider = generator?.narrationAvailable ? 'local' : 'elevenlabs'
  }
  async function request(url, body) {
    const response = await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
    const result = await response.json().catch(()=>null)
    if (!response.ok) throw new Error(result?.error || `Generation failed (HTTP ${response.status}).`)
    if (!result.success) throw new Error(result.error || 'Generation failed.')
    return result
  }
  const list = (data, key) => Array.isArray(data) ? data : (Array.isArray(data?.[key]) ? data[key] : [])
  async function loadElevenLabsCatalog() {
    if (elevenLoading || elevenLoaded || !generator?.elevenlabsConfigured) return
    elevenLoading = true
    try {
      const [voicesResponse, modelsResponse] = await Promise.all([fetch('/elevenlabs/v1/voices'), fetch('/elevenlabs/v1/models')])
      const [voicesData, modelsData] = await Promise.all([voicesResponse.json(), modelsResponse.json()])
      if (!voicesResponse.ok || !modelsResponse.ok) throw new Error(voicesData.error || modelsData.error || 'Could not load ElevenLabs options.')
      elevenVoices = list(voicesData, 'voices')
      elevenModels = list(modelsData, 'models')
      if (!elevenVoiceId && elevenVoices[0]) elevenVoiceId = elevenVoices[0].voice_id || elevenVoices[0].id || ''
      if (!elevenModelId && elevenModels[0]) elevenModelId = elevenModels[0].model_id || elevenModels[0].id || ''
      elevenLoaded = true
    } catch (e) { error = e.message } finally { elevenLoading = false }
  }
  $: if (voiceProvider === 'elevenlabs' && generator?.elevenlabsConfigured && !elevenLoaded && !elevenLoading) void loadElevenLabsCatalog()
  function dataUrl(file) { return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(new Error('Could not read the file.'));reader.readAsDataURL(file)}) }
  async function upload(file) {
    if(file.size > 24*1024*1024) throw new Error('Use video or audio up to 24 MB.')
    const src = await dataUrl(file)
    return (await request('/creative-canvas/api/media',{name:file.name,base64:src.split(',')[1]})).asset
  }
  $: providerName = imageProvider.startsWith('pixabay-') ? 'Pixabay' : 'Pexels'
  $: providerPath = imageProvider.startsWith('pixabay-') ? 'pixabay' : 'pexels'
  async function findProvider() {
    if (!providerQuery.trim()) return
    providerLoading=true; error=''
    try { const response=await fetch(`/${providerPath}/search?query=${encodeURIComponent(providerQuery)}`); const result=await response.json(); if(!response.ok||!result.success) throw new Error(result.error||'Could not search for images.'); providerItems=result.items||[]; providerSelected=[] } catch(e) { error=e.message } finally { providerLoading=false }
  }
  async function chooseAutomaticMedia() {
    if (!scriptDraft || autoProviderLoading) return
    autoProviderLoading = true; error = ''
    try {
      const result = await request('/canvas-generator/api/suggest-media', { script: scriptDraft, imageProvider })
      autoProviderMedia = result.items || []
      if (!autoProviderMedia.length) throw new Error('AI did not find images for this script.')
    } catch (e) { error = e.message } finally { autoProviderLoading = false }
  }
  function toggleProvider(item) { providerSelected=providerSelected.some(selected=>selected.id===item.id) ? providerSelected.filter(selected=>selected.id!==item.id) : [...providerSelected,item].slice(0,8) }
  function invalidateScript() { scriptDraft=null }
  function selectFiles(event) {
    filePreviews.forEach(item=>URL.revokeObjectURL(item.src))
    files=Array.from(event.currentTarget.files||[])
    filePreviews=files.filter(file=>file.type.startsWith('image/')).map(file=>({name:file.name,src:URL.createObjectURL(file)}))
  }
  async function buildScript() {
    if (busy || scriptLoading) return
    scriptLoading=true;error='';progress='Generating script…'
    try {
      const result=await request('/canvas-generator/api/script',{topic,durationSeconds,...(text.trim()?{script:{title:topic,narration:text,durationSeconds}}:{})})
      scriptDraft=result.script
    } catch(e) { error=e.message } finally { scriptLoading=false;progress='' }
  }
  async function submit() {
    if (busy) return
    busy=true;error='';progress='Importing media…'
    try {
      if (!scriptDraft) throw new Error('Generate and review the script before creating the project.')
      if(files.length>8) throw new Error('Select up to eight media files.')
      if(imageProvider.endsWith('-manual')&&files.length) throw new Error(`Choose either ${providerName} images or uploaded files.`)
      const media=[]
      for(const file of files) {
        if(file.type.startsWith('image/')) {
          if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>6*1024*1024) throw new Error('Use JPG, PNG, or WebP images up to 6 MB.')
          media.push({type:'image',name:file.name,src:await dataUrl(file)})
        } else media.push(await upload(file))
      }
      const audio=audioFile?await upload(audioFile):null
      progress='Generating and saving the project…'
      if (imageProvider.endsWith('-auto') && !autoProviderMedia.length) throw new Error('Ask AI to pick images and review them before generating.')
      const endpoint = generationEndpoint(format || {})
      const result=await request(endpoint,{topic,durationSeconds,format:aspectFormat,captionPosition,captionMode,wordsPerCaption,animation,motionTemplate,media,audioId:audio?.id,narration,voice:voice|| (voiceProvider==='local'?'rafael':''),voiceId:elevenVoiceId,modelId:elevenModelId,voiceProvider,imageProvider,providerMedia:providerSelected,autoProviderMedia,script:{...scriptDraft,title:scriptDraft.title||topic,durationSeconds}})
      dispatch('generated',result)
    } catch(e) { error=e.message } finally {busy=false;progress=''}
  }
</script>
<form on:submit|preventDefault={submit} aria-label={isMotion ? 'Generate Motion' : 'Canvas Generator'}>
  <p>{isMotion ? 'Create an editable video with Motion scenes, narration, and captions.' : 'Create an editable project with scenes and captions.'}</p>
  <button class="refresh" type="button" on:click={()=>dispatch('refresh')}>Refresh integrations</button>
  <fieldset disabled={busy}>
    <label>Topic / title<input bind:value={topic} on:input={invalidateScript} required minlength="4" maxlength="90" placeholder="What is the video about?"></label>
    <label>Reference script (optional)<textarea bind:value={text} on:input={invalidateScript} maxlength="4000" rows="3" placeholder="Paste a script or leave blank to generate one with AI."></textarea></label>
    <div class="row"><label>Duration (seconds)<input type="number" bind:value={durationSeconds} on:input={invalidateScript} min="1" max="120" required></label>{#if isMotion}<label>Motion style<select bind:value={motionTemplate}><option value="flow">Animated flow</option><option value="line-chart">Animated line</option><option value="bar-chart">Animated bars</option><option value="code-highlight">Animated code</option></select></label>{:else}<label>Format<select bind:value={aspectFormat}><option value="story">Reels / Story</option><option value="post">Square</option><option value="thumbnail">Horizontal</option></select></label>{/if}</div>
    <button type="button" class="secondary" on:click={buildScript} disabled={scriptLoading}>{scriptLoading?'Generating script…':'Generate script'}</button>
    {#if scriptDraft}<section class="review" aria-label="Script review"><strong>Review your script</strong><label>Title<input bind:value={scriptDraft.title}></label><label>Narration<textarea bind:value={scriptDraft.narration} maxlength="4000" rows="5"></textarea></label>{#if scriptDraft.scenes?.length}<small>{scriptDraft.scenes.length} planned scenes</small>{/if}</section>{/if}
    {#if !isMotion && (generator.pexelsConfigured || generator.pixabayConfigured)}
      <label>Images<select bind:value={imageProvider}><option value="none">Upload files</option>{#if generator.pexelsConfigured}<option value="pexels-auto">Pexels: AI selection</option><option value="pexels-manual">Pexels: Choose images</option>{/if}{#if generator.pixabayConfigured}<option value="pixabay-auto">Pixabay: AI selection</option><option value="pixabay-manual">Pixabay: Choose images</option>{/if}</select></label>
      {#if imageProvider.endsWith('-manual')}<div class="search"><input bind:value={providerQuery} placeholder={`Search ${providerName}`}><button type="button" on:click={findProvider} disabled={providerLoading}>{providerLoading?'Searching…':'Search'}</button></div>{#if providerItems.length}<div class="pexels">{#each providerItems as item}<button type="button" class:selected={providerSelected.some(selected=>selected.id===item.id)} on:click={()=>toggleProvider(item)} aria-label={`Select ${item.title}`}><img src={item.previewUrl} alt=""><small>{item.title}</small></button>{/each}</div><small>{providerSelected.length}/8 selected</small>{/if}{:else if imageProvider.endsWith('-auto')}<button type="button" class="secondary" on:click={chooseAutomaticMedia} disabled={!scriptDraft||autoProviderLoading}>{autoProviderLoading?'Choosing images…':'Let AI choose images'}</button>{#if !scriptDraft}<small>Gere o roteiro primeiro.</small>{/if}{/if}
    {/if}
    {#if !isMotion && !imageProvider.endsWith('-manual')}<label>Images and videos (up to 8)<input type="file" multiple accept="image/jpeg,image/png,image/webp,video/mp4,video/webm" on:change={selectFiles}></label>{/if}
    {#if filePreviews.length || providerSelected.length || autoProviderMedia.length}<section class="review images-review" aria-label="Selected images"><strong>Selected images</strong><div class="selected-images">{#each filePreviews as item}<figure><img src={item.src} alt={item.name}><figcaption>{item.name}</figcaption></figure>{/each}{#each providerSelected as item}<figure><img src={item.previewUrl || item.url} alt={item.title}><figcaption>{item.title}</figcaption></figure>{/each}{#each autoProviderMedia as item}<figure><img src={item.previewUrl || item.url} alt={item.title}><figcaption>{item.title}</figcaption></figure>{/each}</div></section>{/if}
    <label>Audio / narration (optional)<input type="file" accept="audio/*" on:change={e=>audioFile=e.currentTarget.files?.[0]}></label>
    {#if generator.narrationAvailable||generator.elevenlabsConfigured}<label class="check"><input type="checkbox" bind:checked={narration} disabled={!!audioFile}>Generate narration</label>{#if narration&&!audioFile}<label>Provider<select bind:value={voiceProvider}>{#if generator.narrationAvailable}<option value="local">Local Pocket TTS</option>{/if}{#if generator.elevenlabsConfigured}<option value="elevenlabs">ElevenLabs</option>{/if}</select></label>{#if voiceProvider==='elevenlabs'}<div class="row"><label>Voice<select bind:value={elevenVoiceId} disabled={elevenLoading}><option value="">{elevenLoading?'Loading voices…':'Select a voice'}</option>{#each elevenVoices as item}<option value={item.voice_id||item.id}>{item.name||item.voice_id||item.id}</option>{/each}</select></label><label>Model<select bind:value={elevenModelId} disabled={elevenLoading}><option value="">{elevenLoading?'Loading models…':'Select a model'}</option>{#each elevenModels as item}<option value={item.model_id||item.id}>{item.name||item.model_id||item.id}</option>{/each}</select></label></div>{:else}<label>Voice<input bind:value={voice} placeholder="rafael"></label>{/if}{/if}{:else}<small>Set up ElevenLabs or install Pocket TTS to generate narration. You can also import audio.</small>{/if}
    <div class="row"><label>Captions<select bind:value={captionPosition}><option value="bottom">Bottom</option><option value="center">Center</option><option value="top">Top</option></select></label><label>Display<select bind:value={captionMode}><option value="blocks">Short phrases</option><option value="word">Word by word</option></select></label></div>
    {#if captionMode === 'blocks'}<label>Words per caption<input type="number" bind:value={wordsPerCaption} min="3" max="6"></label>{/if}
    <label>Animation<select bind:value={animation}><option value="fade">Fade</option><option value="slide-up">Slide up</option><option value="scale">Scale</option><option value="none">None</option></select></label>
    <small>Caption timing is estimated and can be adjusted in the editor.</small>
    <button class="primary" type="submit" disabled={!scriptDraft}>{isMotion ? 'Generate Motion' : 'Generate project'}</button>
  </fieldset>
  {#if busy}<p role="status">{progress}</p>{/if}
  {#if error}<p role="alert">{error}</p>{/if}
</form>
<style>
  form{max-height:65dvh;overflow:auto}p,small{font-size:12px;color:var(--tk-muted);line-height:1.5}fieldset{border:0;padding:0;display:grid;gap:12px;min-width:0}label{display:grid;gap:5px;font-size:12px}.row,.search{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}input,textarea,select{box-sizing:border-box;width:100%;min-width:0;background:var(--tk-bg);color:var(--tk-text);border:1px solid var(--tk-border);border-radius:var(--tk-radius-md);padding:9px;font:inherit}.check{display:flex;align-items:center}.check input{width:auto}button{padding:12px;border:0;border-radius:var(--tk-radius-md);background:var(--tk-accent);color:var(--tk-on-accent);cursor:pointer}.secondary{background:transparent;border:1px solid var(--tk-accent);color:var(--tk-text)}.refresh{margin:0 0 12px;padding:7px 10px;background:transparent;border:1px solid var(--tk-border);color:var(--tk-text);font-size:12px}fieldset:disabled{opacity:.6}.review{display:grid;gap:8px;padding:10px;border:1px solid var(--tk-border);border-radius:var(--tk-radius-md);background:color-mix(in srgb,var(--tk-accent) 7%,transparent)}.pexels{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}.pexels button{min-width:0;padding:3px;background:transparent;border:1px solid var(--tk-border);color:var(--tk-text);text-align:left;overflow:hidden}.pexels button.selected{outline:2px solid var(--tk-accent)}.pexels img{display:block;width:100%;max-width:100%;aspect-ratio:1;object-fit:cover}.pexels small{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:3px}.selected-images{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}.selected-images figure{margin:0;min-width:0}.selected-images img{display:block;width:100%;max-width:100%;aspect-ratio:1;object-fit:cover;border-radius:5px}.selected-images figcaption{font-size:10px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}@media (max-width:420px){.pexels{grid-template-columns:repeat(2,minmax(0,1fr))}.selected-images{grid-template-columns:repeat(3,minmax(0,1fr))}.row,.search{grid-template-columns:1fr}}
</style>

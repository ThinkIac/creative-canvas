<script>
  import { createEventDispatcher, onMount } from 'svelte'
  import { EASES } from '../lib/animation.js'
  export let spec
  export let time = 0
  export let playing = false
  export let selectedId = ''
  let expanded = true
  let zoom = 1, pinchStart = null, selectedKeyframe = -1
  let clipPanel = 'timing'
  $: resetKeyframeSelection(selectedId)
  function resetKeyframeSelection(id) {
    if (id !== lastSelectedId) {
      selectedKeyframe = -1
      lastSelectedId = id
    }
  }
  let lastSelectedId
  function animate() {
    expanded = true
    dispatch('duration', 5)
  }
  onMount(() => { if (window.matchMedia('(max-width: 760px)').matches) expanded = false })
  const dispatch = createEventDispatcher()
  $: duration = spec.document.duration || 0
  $: selected = spec.layers.find(l => l.id === selectedId)
  const layerLabels = { text: 'Text', shape: 'Shape', image: 'Image', iconify: 'Icon', audio: 'Audio', video: 'Video', model3d: 'Modelo 3D', scene: 'Scene' }
  const layerTypeLabel = layer => layer.type === 'composition' && layer.renderer === 'motion-canvas' ? 'Motion' : layerLabels[layer.type] || 'Layer'
  function change(changes) { dispatch('change', { id: selectedId, changes }) }
  function timing(key, value) { change({ timing: { ...selected.timing, [key]: Number(value) } }) }
  function addKeyframe() {
    const localTime = Math.max(0, Math.min(selected.timing?.duration ?? duration, time - (selected.timing?.start || 0)))
    const frame = { ...(selected.type === 'model3d' ? {pose: {...selected.model3d.pose}} : {}), time: localTime, x: selected.x ?? .5, y: selected.y ?? .5, scale: selected.scale ?? .5, rotation: selected.rotation ?? 0, opacity: selected.opacity ?? 1 }
    const frames = [...(selected.keyframes || []).filter(item => Math.abs(item.time - localTime) > .001), frame].sort((a,b) => a.time - b.time)
    change({ keyframes: frames })
  }
  function removeKeyframe(index) { change({ keyframes: selected.keyframes.filter((_, itemIndex) => itemIndex !== index) }); selectedKeyframe = -1 }
  function selectKeyframe(frame, index) { selectedKeyframe = index; dispatch('seek', (selected.timing?.start || 0) + frame.time) }
  function pinchStartAt(event) { if (event.touches?.length === 2) pinchStart = { distance: Math.abs(event.touches[0].clientX - event.touches[1].clientX), zoom } }
  function pinchMove(event) { if (!pinchStart || event.touches?.length !== 2) return; const distance = Math.abs(event.touches[0].clientX - event.touches[1].clientX); zoom = Math.max(1, Math.min(4, pinchStart.zoom * distance / pinchStart.distance)); event.preventDefault() }
  function pinchEnd() { pinchStart = null }
  function drag(event, layer) {
    if (event.button !== 0 || playing || event.pointerType === 'touch' && !event.isPrimary) return
    const el = event.currentTarget
    const startX = event.clientX
    const start = layer.timing?.start || 0
    const width = el.parentElement.clientWidth
    const fps = spec.document.fps || 30
    const maxStart = Math.max(0, duration - (layer.timing?.duration ?? duration))
    const threshold = 8
    let dragging = false
    el.setPointerCapture(event.pointerId)
    const move = e => {
      const distance = e.clientX - startX
      if (!dragging && Math.abs(distance) < threshold) return
      dragging = true
      const value = Math.round((start + distance / width * duration) * fps) / fps
      dispatch('move', { id: layer.id, start: Math.max(0, Math.min(maxStart, value)) })
    }
    const end = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', end); el.removeEventListener('pointercancel', end); if (dragging) dispatch('commit') }
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end)
  }
</script>
<section class="timeline" aria-label="Timeline">
  {#if !duration}
    <div class="static-actions"><button on:click={animate}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8 5 12 7-12 7z"/></svg>Animate</button></div>
  {:else}
  <header>
    <button on:click={() => dispatch('play')} aria-label={playing?'Pause':'Play'}><svg viewBox="0 0 24 24">{#if playing}<path d="M8 5v14M16 5v14"/>{:else}<path d="m8 4 12 8-12 8Z"/>{/if}</svg></button>
    <output aria-live="off">{time.toFixed(2)} / {duration.toFixed(2)} s</output>
    <label class="desktop-setting">Duration <input aria-label="Project duration" type="number" min="0" max="600" step=".1" value={duration} on:change={e=>dispatch('duration', Number(e.target.value))}> s</label>
    <label class="desktop-setting">FPS <select aria-label="Frames per second" value={spec.document.fps||30} on:change={e=>dispatch('fps',Number(e.target.value))}>{#each [24,25,30,60] as fps}<option value={fps}>{fps}</option>{/each}</select></label>
    <input class="scrubber" aria-label="Timeline position" title="Play or scrub to preview the animation" type="range" min="0" max={duration} step="any" value={time} on:input={e=>dispatch('seek',Number(e.target.value))}>
    <button class="expand" aria-expanded={expanded} aria-controls="timeline-body" on:click={()=>expanded=!expanded}>{expanded?'Collapse':'Tracks'}</button>
  </header>
  <div id="timeline-body" class="timeline-body" hidden={!expanded}>
    <div class="mobile-settings"><label>Duration <input aria-label="Project duration (mobile)" type="number" min="0" max="600" step=".1" value={duration} on:change={e=>dispatch('duration', Number(e.target.value))}> s</label><label>FPS <select aria-label="Frames per second (mobile)" value={spec.document.fps||30} on:change={e=>dispatch('fps',Number(e.target.value))}>{#each [24,25,30,60] as fps}<option value={fps}>{fps}</option>{/each}</select></label></div>
    <div class="zoom-control"><span>Zoom</span><input aria-label="Timeline zoom" type="range" min="1" max="4" step=".1" bind:value={zoom}><output>{zoom.toFixed(1)}×</output></div>
    <div class="tracks" role="region" aria-label="Project tracks" on:touchstart={pinchStartAt} on:touchmove|nonpassive={pinchMove} on:touchend={pinchEnd}>
      <div class="track-content" style:width={`${zoom * 100}%`}>
      {#each [...spec.layers].reverse() as layer (layer.id)}
        <div class="track"><button class="name" class:active={selectedId===layer.id} aria-pressed={selectedId===layer.id} title={layer.value||layerTypeLabel(layer)} on:click={()=>dispatch('select',layer.id)}>{layer.value||layerTypeLabel(layer)}</button><div class="lane"><button class="clip" class:active={selectedId===layer.id} aria-pressed={selectedId===layer.id} aria-label={`${layer.value||layerTypeLabel(layer)}, ${(layer.timing?.duration??duration).toFixed(1)} seconds`} style:left={`${(layer.timing?.start||0)/duration*100}%`} style:width={`${Math.min(duration-(layer.timing?.start||0),layer.timing?.duration??duration)/duration*100}%`} on:pointerdown={e=>drag(e,layer)} on:click={()=>dispatch('select',layer.id)}>{layerTypeLabel(layer)} · {(layer.timing?.duration??duration).toFixed(1)}s</button><i style:left={`${time/duration*100}%`}></i></div></div>
      {/each}
      {#if !spec.layers.length}<p>Add text, an image, video, or audio to get started.</p>{/if}
      </div>
    </div>
    {#if selected}
      <div class="clip-tabs" role="group" aria-label="Layer settings">
        <button aria-pressed={clipPanel==='timing'} on:click={()=>clipPanel='timing'}>Time</button>
        <button aria-pressed={clipPanel==='animation'} on:click={()=>clipPanel='animation'}>Animation</button>
        <button aria-pressed={clipPanel==='keyframes'} on:click={()=>clipPanel='keyframes'}>Keyframes</button>
      </div>
      <div class="clip-fields">
        {#if clipPanel==='timing'}
        <label>Start <input aria-label="Layer start" type="number" min="0" max={duration} step=".1" value={selected.timing?.start||0} on:change={e=>timing('start',e.target.value)}></label>
        <label>Duration <input aria-label="Layer duration" type="number" min="0" max={duration} step=".1" value={selected.timing?.duration??duration} on:change={e=>timing('duration',e.target.value)}></label>
        {#if ['video','audio'].includes(selected.type)}<label>Trim offset <input aria-label="Trim offset" type="number" min="0" step=".1" value={selected.timing?.offset||0} on:change={e=>timing('offset',e.target.value)}></label><label>Volume <input aria-label="Volume" type="range" min="0" max="1" step=".05" value={selected.volume??1} on:change={e=>change({volume:Number(e.target.value)})}></label>{/if}
        <button on:click={()=>dispatch('split',selectedId)}>Split here</button>
        {:else if clipPanel==='animation'}
        <div class="motion-group"><span>Entry</span><select aria-label="Entry animation" value={selected.animation?.enter||'none'} on:change={e=>change({animation:{...selected.animation,enter:e.target.value,enterDuration:selected.animation?.enterDuration||.5}})}><option value="none">None</option><option value="fade">Fade</option><option value="slide-up">Slide up</option><option value="scale">Zoom in</option><option value="rise">Rise and reveal</option><option value="pop">Pop</option><option value="spin">Spin and reveal</option></select><input aria-label="Entry duration" type="number" min="0" max="30" step=".1" value={selected.animation?.enterDuration||0} on:change={e=>change({animation:{...selected.animation,enterDuration:Number(e.target.value)}})}><small>s</small></div>
        <div class="motion-group"><span>Exit</span><select aria-label="Exit animation" value={selected.animation?.exit||'none'} on:change={e=>change({animation:{...selected.animation,exit:e.target.value,exitDuration:selected.animation?.exitDuration||.5}})}><option value="none">None</option><option value="fade">Fade</option><option value="slide-down">Slide down</option><option value="scale">Zoom out</option><option value="rise">Drop and fade out</option><option value="pop">Collapse</option><option value="spin">Spin and fade out</option></select><input aria-label="Exit duration" type="number" min="0" max="30" step=".1" value={selected.animation?.exitDuration||0} on:change={e=>change({animation:{...selected.animation,exitDuration:Number(e.target.value)}})}><small>s</small></div>
        <label>Easing <select aria-label="Animation easing" value={selected.animation?.ease||'linear'} on:change={e=>change({animation:{...selected.animation,ease:e.target.value}})}>{#each EASES as ease}<option value={ease}>{ease}</option>{/each}</select></label>
        <label>Motion <select aria-label="Continuous motion" value={selected.animation?.continuous||'none'} on:change={e=>change({animation:{...selected.animation,continuous:e.target.value}})}><option value="none">None</option><option value="float">Float</option><option value="pulse">Pulse</option><option value="swing">Swing</option></select></label>
        <label>Period <input aria-label="Motion period" type="number" min=".1" max="60" step=".1" value={selected.animation?.period??2} on:change={e=>change({animation:{...selected.animation,period:Number(e.target.value)}})}> s</label>
        <label>Intensity <input aria-label="Motion intensity" type="number" min="0" max="2" step=".1" value={selected.animation?.intensity??1} on:change={e=>change({animation:{...selected.animation,intensity:Number(e.target.value)}})}></label>
        {:else}
        <button class="keyframe-add" on:click={addKeyframe}>Add keyframe at {time.toFixed(2)}s</button>
        {#each selected.keyframes||[] as frame,index}<button class:chosen={selectedKeyframe===index} class="keyframe" title="Go to keyframe" on:click={()=>selectKeyframe(frame,index)}>{frame.time.toFixed(2)}s</button>{/each}
        {#if selectedKeyframe>=0 && selected.keyframes?.[selectedKeyframe]}<label>Keyframe easing <select aria-label="Keyframe easing" value={selected.keyframes[selectedKeyframe].ease||'linear'} on:change={e=>change({keyframes:selected.keyframes.map((frame,i)=>i===selectedKeyframe?{...frame,ease:e.target.value}:frame)})}>{#each EASES as ease}<option value={ease}>{ease}</option>{/each}</select></label>{/if}
        {#if selectedKeyframe>=0 && selected.keyframes?.[selectedKeyframe]}<button class="keyframe-remove" on:click={()=>removeKeyframe(selectedKeyframe)}>Remove keyframe</button>{/if}
        {/if}
      </div>
    {/if}
  </div>
  {/if}
</section>
<style>
  .timeline { flex: none; min-width: 0; padding: 6px 12px; border-top: 1px solid var(--tk-border); background: var(--tk-bg); font-size: 12px }
  header, .static-actions, .mobile-settings, .clip-tabs, .clip-fields, .zoom-control { display: flex; align-items: center; gap: 6px }
  button, input, select { min-height: 32px; border: 1px solid var(--tk-border); border-radius: var(--tk-radius-md); background: var(--tk-surface); color: var(--tk-text); font: inherit }
  button { padding: 4px 9px; cursor: pointer }
  button:hover { border-color: var(--tk-border-hi) }
  button:focus-visible, input:focus-visible, select:focus-visible { outline: 2px solid var(--tk-accent); outline-offset: -2px }
  header button:first-child, .static-actions button { display: flex; align-items: center; gap: 5px }
  svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round }
  output { color: var(--tk-muted); font-family: var(--tk-mono); white-space: nowrap }
  header output { color: var(--tk-text) }
  label, .motion-group { display: flex; gap: 5px; align-items: center; color: var(--tk-muted) }
  input[type=number] { width: 64px; padding: 4px }
  select { max-width: 158px; padding: 3px }
  input[type=range] { accent-color: var(--tk-accent); cursor: pointer }
  .scrubber { flex: 1; min-width: 38px; margin: 0 5px }
  .expand { white-space: nowrap }
  .mobile-settings { display: none }
  .timeline-body { max-height: min(32dvh, 284px); overflow: auto; overscroll-behavior: contain }
  .timeline-body[hidden] { display: none }
  .zoom-control { justify-content: flex-end; color: var(--tk-muted) }
  .zoom-control input { width: 84px }
  .tracks { max-height: 116px; overflow: auto }
  .tracks p { margin: 6px 0; color: var(--tk-muted) }
  .track { display: flex; gap: 6px; min-height: 36px; margin-bottom: 3px }
  .name { width: 114px; flex: none; text-align: left; overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
  .name.active, .clip-tabs button[aria-pressed=true], .keyframe.chosen { background: var(--tk-surface-2); border-color: var(--tk-border-hi) }
  .lane { position: relative; flex: 1; min-width: 0; overflow: hidden; border-radius: var(--tk-radius-md); background: var(--tk-surface-2) }
  .clip { position: absolute; inset-block: 2px; min-width: min(20px, 100%); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; touch-action: pan-y; background: var(--tk-bg) }
  .clip.active { background: var(--tk-accent); color: var(--tk-on-accent) }
  i { position: absolute; top: 0; bottom: 0; width: 1px; background: var(--tk-text); pointer-events: none; transform: translateX(-1px); mix-blend-mode: difference }
  .clip-tabs { margin-top: 5px; padding-top: 5px; border-top: 1px solid var(--tk-border) }
  .clip-tabs button { background: transparent }
  .clip-fields { flex-wrap: wrap; padding: 6px 0 }
  .clip-fields input[type=range] { width: 80px }
  .motion-group { border: 1px solid var(--tk-border); border-radius: var(--tk-radius-md); padding: 2px 5px }
  .keyframe { font-family: var(--tk-mono) }
  @media (max-width: 760px) {
    .timeline { padding: 4px 6px }
    button, input, select { min-height: 44px }
    header button:first-child { width: 44px; flex: none; justify-content: center }
    header .desktop-setting { display: none }
    .mobile-settings { display: flex; flex-wrap: wrap; margin-top: 5px }
    .timeline-body { max-height: min(31dvh, 270px) }
    .track { min-height: 48px }
    .name { width: 91px }
  }
</style>

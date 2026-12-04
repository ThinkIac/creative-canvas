<script>
  import { createEventDispatcher, onMount, tick } from 'svelte'
  import { snapClipStart } from '../lib/time.js'
  import { retimeLayer, retimeLimits, trimLayer } from '../lib/playback-speed.js'
  import Waveform from './Waveform.svelte'
  export let spec
  export let time = 0
  export let playing = false
  export let selectedIds = []
  export let selectedZoomId = ''
  export let focusedGroupId = ''
  export let extractingAudio = ''
  let expanded = true
  let zoom = 1, rowZoom = 1, pinchStart = null
  let panelHeight = 240, timelineBody, tracks
  let menu, menuPanel, rename, nameInput, trackDrag
  export function toggle() { if(duration)expanded=!expanded }
  export function show() { expanded=true }
  function animate() {
    expanded = true
    dispatch('duration', 5)
  }
  onMount(() => { if (window.matchMedia('(max-width: 760px)').matches) expanded = false })
  const dispatch = createEventDispatcher()
  $: duration = spec.document.duration || 0
  const layerLabels = { text: 'Text', shape: 'Shape', image: 'Image', iconify: 'Icon', audio: 'Audio', video: 'Video', model3d: 'Modelo 3D', scene: 'Scene' }
  const layerTypeLabel = layer => layer.type === 'composition' && layer.renderer === 'motion-canvas' ? 'Motion' : layerLabels[layer.type] || 'Layer'
  const trackName = layer => layer.trackName || layer.value || layerTypeLabel(layer)
  const additive = event => event.shiftKey || event.ctrlKey || event.metaKey
  $: rows = [...spec.layers].reverse()
  $: menuIndex = menu ? rows.findIndex(layer => layer.id === menu.id) : -1
  $: menuLayer = rows[menuIndex]
  $: draggingIndex = trackDrag ? rows.findIndex(layer => layer.id === trackDrag.id) : -1
  function selectClip(event, id) {
    dispatch(additive(event) ? 'toggle' : 'select', id)
  }
  function seekLane(event) {
    const { left, width } = event.currentTarget.getBoundingClientRect()
    if (!width) return
    dispatch('seek', event.detail === 0 ? 0 : Math.min(duration, Math.max(0, (event.clientX - left) * duration / width)))
  }
  function closeTrackMenu(restoreFocus = false) {
    if (restoreFocus) menu?.anchor.focus({ preventScroll: true })
    menu = null
  }
  function positionMenu(id, anchor) {
    const rect = anchor.getBoundingClientRect()
    const viewport = tracks.getBoundingClientRect()
    if (rect.bottom <= viewport.top || rect.top >= viewport.bottom || rect.right <= viewport.left || rect.left >= viewport.right) {
      closeTrackMenu()
      return
    }
    const above = rect.top - 8, below = window.innerHeight - rect.bottom - 8
    const openAbove = below < 244 && above > below
    menu = {
      id, anchor,
      left: Math.max(8, Math.min(rect.left, window.innerWidth - 232)),
      top: openAbove ? 'auto' : `${rect.bottom + 4}px`,
      bottom: openAbove ? `${window.innerHeight - rect.top + 4}px` : 'auto',
      maxHeight: Math.max(0, (openAbove ? above : below) - 4),
    }
  }
  async function openTrackMenu(event, id) {
    if (menu?.id === id) { closeTrackMenu(true); return }
    positionMenu(id, event.currentTarget)
    await tick()
    menuPanel?.querySelector('button:not(:disabled)')?.focus({ preventScroll: true })
  }
  function updateMenuPosition() {
    if (menu && tracks) positionMenu(menu.id, menu.anchor)
  }
  function dismissMenu(event) {
    if (menu && !menu.anchor.contains(event.target) && !menuPanel?.contains(event.target)) closeTrackMenu()
  }
  function escapeMenu(event) {
    if (!menu || event.key !== 'Escape') return
    event.preventDefault()
    closeTrackMenu(true)
  }
  function trackAction(action, id) {
    closeTrackMenu(true)
    dispatch(action, id)
  }
  async function startRename(layer) {
    closeTrackMenu()
    const original = trackName(layer).slice(0, 80)
    rename = { id: layer.id, value: original, original }
    await tick()
    nameInput?.focus({ preventScroll: true })
    nameInput?.select()
  }
  function finishRename(cancel = false) {
    if (!rename) return
    const { id, value, original } = rename
    rename = null
    if (!cancel && value.trim() !== original.trim()) dispatch('rename', { id, name: value })
  }
  async function renameKey(event) {
    if (event.key !== 'Enter' && event.key !== 'Escape') return
    event.preventDefault()
    const heading = event.currentTarget.closest('.track-heading')
    finishRename(event.key === 'Escape')
    await tick()
    heading?.querySelector('button.name')?.focus({ preventScroll: true })
  }
  function moveTrackBy(id, direction) {
    const index = rows.findIndex(layer => layer.id === id)
    const target = rows[index + direction]
    if (index >= 0 && target) dispatch('reorder', { id, targetId: target.id })
  }
  function moveTrackKey(event, id) {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
    event.preventDefault()
    moveTrackBy(id, event.key === 'ArrowUp' ? -1 : 1)
  }
  function startTrackDrag(event, id) {
    if (event.button !== 0 || !event.isPrimary || trackDrag) return
    event.preventDefault()
    closeTrackMenu()
    event.currentTarget.focus({ preventScroll: true })
    event.currentTarget.setPointerCapture(event.pointerId)
    trackDrag = { id, pointer: event.pointerId, startY: event.clientY, targetId: id, active: false }
  }
  function dragTrack(event) {
    if (event.pointerId !== trackDrag?.pointer) return
    if (!trackDrag.active && Math.abs(event.clientY - trackDrag.startY) < 5) return
    const scroll = tracks.getBoundingClientRect()
    if (event.clientY < scroll.top + 24) tracks.scrollTop -= 20
    else if (event.clientY > scroll.bottom - 24) tracks.scrollTop += 20
    const elements = [...tracks.querySelectorAll('[data-track-id]')]
    const target = elements.find(row => event.clientY < row.getBoundingClientRect().bottom) || elements.at(-1)
    trackDrag = { ...trackDrag, active: true, targetId: target?.dataset.trackId || trackDrag.id }
  }
  function finishTrackDrag(event, cancel = false) {
    if (event.pointerId !== trackDrag?.pointer) return
    const { id, targetId, active } = trackDrag
    trackDrag = null
    if (!cancel && active && id !== targetId) dispatch('reorder', { id, targetId })
  }
  function pinchStartAt(event) {
    if(trackDrag||event.touches.length!==2)return
    pinchStart={ distance:Math.hypot(event.touches[0].clientX-event.touches[1].clientX,event.touches[0].clientY-event.touches[1].clientY), rowZoom }
  }
  function pinchMove(event) {
    if(trackDrag||!pinchStart||event.touches.length!==2||!pinchStart.distance)return
    const distance=Math.hypot(event.touches[0].clientX-event.touches[1].clientX,event.touches[0].clientY-event.touches[1].clientY)
    rowZoom=Math.max(.75,Math.min(2.5,pinchStart.rowZoom*distance/pinchStart.distance))
    event.preventDefault()
  }
  function resizeAllTracks(event) {
    if(event.button!==0)return
    event.stopPropagation()
    const startY=event.clientY, initial=rowZoom, handle=event.currentTarget
    handle.setPointerCapture(event.pointerId)
    const move=e=>rowZoom=Math.max(.75,Math.min(2.5,initial+(e.clientY-startY)/36))
    const end=()=>{handle.removeEventListener('pointermove',move);handle.removeEventListener('pointerup',end);handle.removeEventListener('pointercancel',end)}
    handle.addEventListener('pointermove',move)
    handle.addEventListener('pointerup',end)
    handle.addEventListener('pointercancel',end)
  }
  function zoomTracks(event) {
    if(event.button!==0)return
    event.stopPropagation()
    const startX=event.clientX, initial=zoom, handle=event.currentTarget
    handle.setPointerCapture(event.pointerId)
    const move=e=>zoom=Math.max(1,Math.min(4,initial+(e.clientX-startX)/100))
    const end=()=>{handle.removeEventListener('pointermove',move);handle.removeEventListener('pointerup',end);handle.removeEventListener('pointercancel',end)}
    handle.addEventListener('pointermove',move)
    handle.addEventListener('pointerup',end)
    handle.addEventListener('pointercancel',end)
  }
  function maxPanelHeight() {
    const section=timelineBody?.closest('.timeline')
    const editor=section?.closest('.editor')
    if(!section||!editor)return Math.max(50,window.innerHeight*.5)
    const topbar=editor.querySelector('.topbar')?.getBoundingClientRect().height||0
    const mobileTools=editor.querySelector('.mobile-tools')?.getBoundingClientRect().height||0
    const overhead=section.getBoundingClientRect().height-timelineBody.getBoundingClientRect().height
    const available=editor.clientHeight-topbar-mobileTools-overhead-100
    const timelineLimit=editor.clientHeight*.65-overhead
    return Math.max(50,Math.min(available,timelineLimit))
  }
  function resizePanel(event) {
    if(event.button!==0)return
    const initialY=event.clientY, initialHeight=timelineBody.getBoundingClientRect().height, handle=event.currentTarget
    handle.setPointerCapture(event.pointerId)
    const move=e=>panelHeight=Math.max(50,Math.min(maxPanelHeight(),initialHeight+initialY-e.clientY))
    const end=()=>{handle.removeEventListener('pointermove',move);handle.removeEventListener('pointerup',end);handle.removeEventListener('pointercancel',end)}
    handle.addEventListener('pointermove',move)
    handle.addEventListener('pointerup',end)
    handle.addEventListener('pointercancel',end)
  }
  function drag(event, layer, mode='move') {
    if(event.button!==0||playing||event.pointerType==='touch'&&!event.isPrimary)return
    event.stopPropagation()
    if (layer.type !== 'zoom' && mode === 'move' && additive(event)) return
    dispatch(layer.type==='zoom'?'selectzoom':'select',layer.id)
    const el=event.currentTarget, startX=event.clientX
    const lane=el.closest('.lane'), width=lane.clientWidth, fps=spec.document.fps||30
    if (width <= 0) return
    const projectDuration = duration
    const original={...layer.timing}
    const start=original.start||0, length=original.duration??Math.max(0,duration-start)
    const endTime=Math.min(duration,start+length), frame=1/fps
    let dragging=false
    el.setPointerCapture(event.pointerId)
    const move=e=>{
      const distance=e.clientX-startX
      if(!dragging&&Math.abs(distance)<5)return
      dragging=true
      const delta=Math.round(distance/width*projectDuration*fps)/fps
      let timing
      if(mode==='move'){
        const next = Math.max(0, Math.min(duration - length, start + delta))
        const tolerance = 6 * projectDuration / width
        const raw = Math.max(0, Math.min(duration - length, start + distance * projectDuration / width))
        const snapped = layer.type === 'zoom' ? undefined : snapClipStart(raw, length, spec.layers, layer.id, projectDuration, tolerance)
        timing = {...original, start:snapped ?? next}
      }else if(layer.type !== 'zoom'){
        if (length <= 0) return
        if ((event.shiftKey || e.shiftKey) && (mode === 'start' ? delta >= 0 : delta <= 0)) {
          dispatch('timing', {id:layer.id, updated:{...layer, timing:trimLayer(layer, mode, delta, projectDuration, fps)}, projectDuration})
          return
        }
        const initialEnd = start + length
        const fromStart = mode === 'start'
        const limits = retimeLimits(layer, projectDuration, fps, fromStart ? 0 : start)
        const requested = length + (fromStart ? -delta : delta)
        const maxLength = Math.min(limits.maxDuration, fromStart ? initialEnd : Infinity)
        const nextLength = Math.max(limits.minDuration, Math.min(maxLength, requested))
        const nextStart = fromStart ? Math.max(0, initialEnd - nextLength) : start
        const updated = retimeLayer(layer, nextLength, projectDuration, fps, nextStart)
        dispatch('timing', {id:layer.id, updated, projectDuration})
        return
      }else if(mode==='start'){
        const next=Math.max(0,Math.min(Math.max(0,endTime-frame),start+delta))
        timing={...original,start:next,duration:endTime-next}
      }else{
        const next=Math.max(start+frame,Math.min(duration,endTime+delta))
        timing={...original,start,duration:next-start}
      }
      if(layer.type==='zoom'){
        const others=(spec.zoomEffects||[]).filter(item=>item.id!==layer.id)
        const before=others.filter(item=>item.start+item.duration<=start+1e-7).reduce((max,item)=>Math.max(max,item.start+item.duration),0)
        const after=others.filter(item=>item.start>=endTime-1e-7).reduce((min,item)=>Math.min(min,item.start),duration)
        const snap=6/width*duration
        if(mode==='move'){let next=Math.max(before,Math.min(after-length,timing.start));if(Math.abs(next-before)<snap)next=before;if(Math.abs(next+length-after)<snap)next=after-length;timing={...timing,start:next}}
        else if(mode==='start'){let next=Math.max(before,timing.start);if(Math.abs(next-before)<snap)next=before;timing={...timing,start:next,duration:endTime-next}}
        else {let end=Math.min(after,timing.start+timing.duration);if(Math.abs(end-after)<snap)end=after;timing={...timing,duration:end-timing.start}}
      }
      dispatch(layer.type==='zoom'?'zoomtiming':'timing',{id:layer.id,timing})
    }
    const end=()=>{el.removeEventListener('pointermove',move);el.removeEventListener('pointerup',end);el.removeEventListener('pointercancel',end);if(dragging)dispatch(layer.type==='zoom'?'zoomcommit':'commit')}
    el.addEventListener('pointermove',move)
    el.addEventListener('pointerup',end)
    el.addEventListener('pointercancel',end)
  }

</script>
<svelte:window on:pointerdown={dismissMenu} on:focusin={dismissMenu} on:keydown={escapeMenu} on:resize={updateMenuPosition}/>
<section class="timeline" aria-label="Timeline" on:contextmenu|preventDefault={e=>dispatch('context',e)} >
  {#if !duration}
    <div class="static-actions"><button on:click={animate}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8 5 12 7-12 7z"/></svg>Animate</button>{#if spec.groups?.length}<select class="group-select" aria-label="Working group" title="Choose the group to preview" value={focusedGroupId} on:change={e=>dispatch('focusgroup',e.currentTarget.value)}><option value="">All</option>{#each spec.groups as group}<option value={group.id}>{group.name}</option>{/each}</select>{/if}</div>
  {:else}
  {#if expanded}<button type="button" class="resize-bar" aria-label="Resize timeline" title="Drag or use arrow keys to resize timeline" on:pointerdown={resizePanel} on:keydown={e=>{if(e.key==='ArrowUp'||e.key==='ArrowDown'){e.preventDefault();panelHeight=Math.max(50,Math.min(maxPanelHeight(),timelineBody.getBoundingClientRect().height+(e.key==='ArrowUp'?20:-20)))}}}><span></span></button>{/if}
  <header>
    <button on:click={() => dispatch('play')} aria-label={playing?'Pause':'Play'}><svg viewBox="0 0 24 24">{#if playing}<path d="M8 5v14M16 5v14"/>{:else}<path d="m8 4 12 8-12 8Z"/>{/if}</svg></button>
    <select class="group-select" aria-label="Working group" title="Choose the group to preview" value={focusedGroupId} on:change={e=>dispatch('focusgroup',e.currentTarget.value)}><option value="">All</option>{#each spec.groups||[] as group}<option value={group.id}>{group.name}</option>{/each}</select>
    <output aria-live="off">{time.toFixed(2)} / {duration.toFixed(2)} s</output>
    <label class="desktop-setting">Duration <input aria-label="Project duration" type="number" min="0" max="600" step=".1" value={duration} on:change={e=>dispatch('duration', Number(e.target.value))}> s</label>
    <label class="desktop-setting">FPS <select aria-label="Frames per second" value={spec.document.fps||30} on:change={e=>dispatch('fps',Number(e.target.value))}>{#each [24,25,30,60] as fps}<option value={fps}>{fps}</option>{/each}</select></label>
    <input class="scrubber" aria-label="Timeline position" title="Play or scrub to preview the animation" type="range" min="0" max={duration} step="any" value={time} on:input={e=>dispatch('seek',Number(e.target.value))}>
    <button class="expand" aria-expanded={expanded} aria-controls="timeline-body" on:click={()=>expanded=!expanded}>{expanded?'Collapse':'Tracks'}</button>
  </header>
  <div id="timeline-body" class="timeline-body" bind:this={timelineBody} style:height="{panelHeight}px" hidden={!expanded}>
    <div class="mobile-settings"><label>Duration <input aria-label="Project duration (mobile)" type="number" min="0" max="600" step=".1" value={duration} on:change={e=>dispatch('duration', Number(e.target.value))}> s</label><label>FPS <select aria-label="Frames per second (mobile)" value={spec.document.fps||30} on:change={e=>dispatch('fps',Number(e.target.value))}>{#each [24,25,30,60] as fps}<option value={fps}>{fps}</option>{/each}</select></label></div>
    <div class="tracks" bind:this={tracks} role="region" aria-label="Project tracks" on:scroll={updateMenuPosition} on:touchstart={pinchStartAt} on:touchmove|nonpassive={pinchMove} on:touchend={()=>pinchStart=null} on:touchcancel={()=>pinchStart=null}>
      <div class="track-content" style:width={`${zoom * 100}%`}>
      {#if spec.zoomEffects?.length}
        <div class="track" style="--row-zoom: {rowZoom}">
          <button class="row-divider" aria-label="Resize all tracks" title="Drag up or down to resize all tracks" on:pointerdown={resizeAllTracks}></button>
          <div class="track-heading">
            <span class="track-grip-placeholder"></span>
            <button class="name" title="Global zoom effects" on:click={()=>dispatch('selectzoom',spec.zoomEffects[0].id)}>Zoom</button>
            <span class="zoom-options"></span>
          </div>
          <div class="source-area"><button class="row-zoom" aria-label="Zoom timeline" title="Drag left or right to zoom the timeline" on:pointerdown={zoomTracks}></button><div class="lane">
            <button class="lane-seek" aria-label="Seek on zoom track" on:click={seekLane}></button>
            {#each spec.zoomEffects as effect (effect.id)}
              {@const layer = {id:effect.id,type:'zoom',timing:{start:effect.start,duration:effect.duration,offset:0}}}
              <div class="clip" class:active={selectedZoomId===effect.id} style:left="{effect.start/duration*100}%" style:width="{effect.duration/duration*100}%">
                <button class="trim start" aria-label="Trim zoom start" on:pointerdown={e=>drag(e,layer,'start')}>‹</button>
                <button class="clip-select" aria-label="Select zoom effect" aria-pressed={selectedZoomId===effect.id} on:pointerdown={e=>drag(e,layer)} on:click={()=>dispatch('selectzoom',effect.id)}><span>Zoom · {Math.round(effect.zoom*100)}%</span></button>
                <button class="trim end" aria-label="Trim zoom end" on:pointerdown={e=>drag(e,layer,'end')}>›</button>
              </div>
            {/each}
            <i style:left="{time/duration*100}%"></i>
          </div></div>
        </div>
      {/if}
      {#each rows as layer, index (layer.id)}
        {@const label = trackName(layer)}
        {@const marked = selectedIds.includes(layer.id)}
        {@const dropping = trackDrag?.active && trackDrag.targetId === layer.id && trackDrag.id !== layer.id}
        <div class="track" data-track-id={layer.id} style="--row-zoom: {rowZoom}"
          class:drop-before={dropping && index < draggingIndex} class:drop-after={dropping && index > draggingIndex}>
          <button class="row-divider" aria-label="Resize all tracks" title="Drag up or down to resize all tracks" on:pointerdown={resizeAllTracks} on:keydown={event=>{if(event.key==='ArrowUp'||event.key==='ArrowDown'){event.preventDefault();rowZoom=Math.max(.75,Math.min(2.5,rowZoom+(event.key==='ArrowDown'?.1:-.1)))}}}></button>
          <div class="track-heading">
            <button class="track-grip" aria-label="Reorder {label}" title="Drag to reorder, or use Up and Down"
              on:pointerdown={event=>startTrackDrag(event,layer.id)} on:pointermove={dragTrack}
              on:pointerup={finishTrackDrag} on:pointercancel={event=>finishTrackDrag(event,true)}
              on:lostpointercapture={event=>finishTrackDrag(event,true)} on:keydown={event=>moveTrackKey(event,layer.id)}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01" stroke-width="3"/></svg>
            </button>
            {#if rename?.id === layer.id}
              <input class="name track-rename" aria-label="Rename track" maxlength="80" bind:this={nameInput} bind:value={rename.value}
                on:blur={()=>finishRename()} on:keydown={renameKey}>
            {:else}
              <button class="name" class:active={marked} aria-pressed={marked} title={label}
                on:click={event=>selectClip(event,layer.id)} on:dblclick={()=>startRename(layer)}
                on:keydown={event=>{if(event.key==='F2'){event.preventDefault();startRename(layer)}}}>{label}</button>
            {/if}
            <details class="track-options" open={menu?.id===layer.id}>
              <summary aria-label="Track options for {label}" aria-expanded={menu?.id===layer.id}
                title="Track options" on:click|preventDefault={event=>openTrackMenu(event,layer.id)}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3"/></svg>
              </summary>
            </details>
          </div>
          <div class="source-area">
            <button class="row-zoom" aria-label="Zoom timeline" title="Drag left or right to zoom the timeline" on:pointerdown={zoomTracks} on:keydown={event=>{if(event.key==='ArrowLeft'||event.key==='ArrowRight'){event.preventDefault();zoom=Math.max(1,Math.min(4,zoom+(event.key==='ArrowRight'?.1:-.1)))}}}></button>
            <div class="lane">
            <button class="lane-seek" aria-label="Seek on {label} track" on:click={seekLane}></button>
            <div class="clip" class:active={marked} style:left="{(layer.timing?.start||0)/duration*100}%" style:width="{Math.max(0,Math.min(duration-(layer.timing?.start||0),layer.timing?.duration??duration)/duration*100)}%">
              {#if expanded && layer.type === 'audio'}
                <Waveform {layer} length={Math.max(0,Math.min(duration-(layer.timing?.start||0),layer.timing?.duration??duration))}/>
              {/if}
              <button class="trim start" aria-label="Stretch start of {label}" title="Stretch clip from start. Hold Shift to trim." on:pointerdown={e=>drag(e,layer,'start')}>‹</button>
              <button class="clip-select" aria-pressed={marked} aria-label="{label}, {(layer.timing?.duration??duration).toFixed(1)} seconds{(layer.playbackRate||1)!==1?`, ${Number(layer.playbackRate.toPrecision(5))}× speed`:''}" on:pointerdown={e=>drag(e,layer)} on:click={event=>selectClip(event,layer.id)}><span>{layerTypeLabel(layer)} · {(layer.timing?.duration??duration).toFixed(1)}s{(layer.playbackRate||1)!==1?` · ${Number(layer.playbackRate.toPrecision(5))}×`:''}</span></button>
              <button class="trim end" aria-label="Stretch end of {label}" title="Stretch clip from end. Hold Shift to trim." on:pointerdown={e=>drag(e,layer,'end')}>›</button>
            </div>
            <i style:left="{time/duration*100}%"></i>
            </div>
          </div>
        </div>
      {/each}
      {#if !spec.layers.length}<p>Add text, an image, video, or audio to get started.</p>{/if}
      </div>
    </div>

  </div>
  {/if}
  {#if menu && menuLayer && expanded}
    <div class="track-menu" bind:this={menuPanel} role="group" aria-label="Track options for {trackName(menuLayer)}"
      style:left={`${menu.left}px`} style:top={menu.top} style:bottom={menu.bottom} style:max-height={`${menu.maxHeight}px`}>
      <button on:click={()=>startRename(menuLayer)}>Rename track</button>
      <button disabled={menuIndex === 0} on:click={()=>{moveTrackBy(menuLayer.id,-1);closeTrackMenu(true)}}>Move track up</button>
      <button disabled={menuIndex === rows.length-1} on:click={()=>{moveTrackBy(menuLayer.id,1);closeTrackMenu(true)}}>Move track down</button>
      {#if menuLayer.type === 'video' && !spec.layers.some(track => track.detachedFrom === menuLayer.id)}
        <button disabled={!!extractingAudio} on:click={()=>trackAction('extractaudio',menuLayer.id)}>{extractingAudio === menuLayer.id ? 'Separating audio…' : 'Separate audio'}</button>
      {/if}
      {#if menuLayer.type === 'video' || (menuLayer.type === 'image' && menuLayer.src)}
        <button on:click={()=>trackAction('cropsource',menuLayer.id)}>Crop source</button>
      {/if}
      <button on:click={()=>trackAction('delete',menuLayer.id)}>Delete track</button>
    </div>
  {/if}
</section>
<style>
  .timeline { display: flex; flex-direction: column; flex: 0 0 auto; min-width: 0; min-height: 0; max-height: min(65dvh, max(80px, calc(100% - 180px))); overflow: hidden; padding: 6px 12px; border-top: 1px solid var(--tk-border); background: var(--tk-bg); font-size: 12px }
  header, .static-actions, .mobile-settings { display: flex; align-items: center; gap: 6px }
  button, input, select { min-height: 32px; border: 1px solid var(--tk-border); border-radius: var(--tk-radius-md); background: var(--tk-surface); color: var(--tk-text); font: inherit }
  button { padding: 4px 9px; cursor: pointer }
  button:hover { border-color: var(--tk-border-hi) }
  button:focus-visible, input:focus-visible, select:focus-visible { outline: 2px solid var(--tk-accent); outline-offset: -2px }
  header { padding-bottom: 10px }
  header button:first-child, .static-actions button { display: flex; align-items: center; gap: 5px }
  svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round }
  output { color: var(--tk-muted); font-family: var(--tk-mono); white-space: nowrap }
  header output { color: var(--tk-text) }
  label { display: flex; gap: 5px; align-items: center; color: var(--tk-muted) }
  input[type=number] { width: 64px; padding: 4px }
  select { max-width: 158px; padding: 3px }
  input[type=range] { accent-color: var(--tk-accent); cursor: pointer }
  .scrubber { flex: 1; min-width: 38px; margin: 0 5px }
  .group-select { min-width: 60px; max-width: min(155px, 20vw); flex: 0 1 auto }
  .expand { white-space: nowrap }
  .mobile-settings { display: none }
  header, .static-actions, .resize-bar { flex: none }
  .timeline-body { flex: 1 1 auto; min-height: 0; max-height: 65dvh; display: flex; flex-direction: column; padding-top: 6px; overflow: auto; overscroll-behavior: contain }
  .timeline-body[hidden] { display: none }
  .tracks { flex: 1 1 auto; min-height: 40px; overflow: auto; touch-action: pan-x pan-y }
  .tracks p { margin: 6px 0; color: var(--tk-muted) }
  .track-content { --track-height: 40px; --track-name-width: 114px; --grip-width: 36px; --options-width: 40px; display: flex; flex-direction: column; gap: 6px }
  .track { display: flex; position: relative; flex: none; gap: 6px; height: calc(var(--track-height) * var(--row-zoom)); min-height: 32px }
  .track-heading { position: sticky; left: 0; z-index: 5; display: flex; flex: none; gap: 4px; background: var(--tk-bg) }
  .track-grip, .track-grip-placeholder { width: var(--grip-width); flex: none }
  .track-grip { display: grid; place-items: center; height: 100%; min-height: 0; padding: 0; color: var(--tk-muted); cursor: grab; touch-action: none }
  .track-grip:active { cursor: grabbing }
  .track.drop-before::before, .track.drop-after::after { content: ''; position: absolute; inset-inline: 0; z-index: 7; height: 2px; background: var(--tk-accent); pointer-events: none }
  .track.drop-before::before { top: -4px }
  .track.drop-after::after { bottom: -4px }
  .source-area { position: relative; display: flex; flex: 1; min-width: 0; padding-left: 12px }
  .row-zoom { position: absolute; z-index: 4; left: 0; top: 0; bottom: 4px; width: 12px; min-height: 0; padding: 0; border: 0; border-radius: 0; background: transparent; cursor: ew-resize; touch-action: none }
  .row-divider { position: absolute; z-index: 6; left: 0; bottom: -6px; width: calc(var(--track-name-width) + var(--grip-width) + var(--options-width) + 8px); height: 6px; min-height: 0; padding: 0; border: 0; border-radius: 0; background: transparent; cursor: ns-resize; touch-action: none }
  .name { width: var(--track-name-width); min-height: 0; height: 100%; flex: none; text-align: left; overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
  .name.active { background: var(--tk-surface-2); border-color: var(--tk-border-hi) }
  .track-rename { padding: 4px 7px; border-color: var(--tk-accent) }
  .lane { position: relative; flex: 1; min-width: 0; overflow: hidden; border-radius: var(--tk-radius-md); background: var(--tk-surface-2) }
  .lane-seek { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; padding: 0; background: transparent; cursor: crosshair }
  .clip { position: absolute; inset-block: 2px; display: flex; min-width: 0; overflow: hidden; border: 1px solid var(--tk-border-hi); border-radius: var(--tk-radius-md); background: var(--tk-bg) }
  .clip button { position: relative; min-height: 0; padding: 0; border: 0; border-radius: 0; color: inherit; background: transparent }
  .clip-select { display: flex; align-items: center; flex: 1; min-width: 0; height: 100%; overflow: hidden; white-space: nowrap; touch-action: pan-y }
  .clip-select span { min-width: 0; overflow: hidden; text-overflow: ellipsis }
  .trim { display: flex; align-items: center; justify-content: center; flex: 0 0 12px; min-width: 0; height: 100%; line-height: 1; cursor: ew-resize; touch-action: none; font-size: 18px }
  .trim:hover { background: var(--tk-muted-2) }
  .zoom-options, .track-options { width: var(--options-width); flex: none }
  .track-options { height: 100% }
  .track-options summary { display: grid; place-items: center; width: 100%; height: 100%; border: 1px solid var(--tk-border); border-radius: var(--tk-radius-md); background: var(--tk-surface); cursor: pointer; list-style: none }
  .track-options summary:hover, .track-options[open] summary { border-color: var(--tk-border-hi); background: var(--tk-surface-2) }
  .track-options summary:focus-visible { outline: 2px solid var(--tk-accent); outline-offset: -2px }
  .track-options summary::-webkit-details-marker { display: none }
  .track-menu { position: fixed; z-index: 60; display: grid; width: min(224px, calc(100vw - 16px)); overflow: auto; padding: 4px; background: var(--tk-surface); border: 1px solid var(--tk-border-hi); border-radius: var(--tk-radius-md); box-shadow: var(--tk-shadow) }
  .track-menu button { min-height: 40px; padding: 6px 10px; text-align: left; background: transparent; border: 0 }
  .track-menu button:not(:disabled):hover { background: var(--tk-surface-2) }
  .track-menu button:disabled { opacity: .5; cursor: default }
  .resize-bar { width: 100%; padding: 0; border: 0; border-radius: 0; background: transparent; min-height: 18px; display: grid; place-items: center; height: 18px; margin: 0; cursor: ns-resize; touch-action: none }
  .resize-bar span { width: 44px; height: 3px; border-radius: 2px; background: var(--tk-muted) }
  .clip.active { background: var(--tk-accent); color: var(--tk-on-accent) }
  i { position: absolute; top: 0; bottom: 0; width: 1px; background: var(--tk-text); pointer-events: none; transform: translateX(-1px); mix-blend-mode: difference }
  @media (max-width: 760px) {
    .timeline { padding: 4px 6px }
    button, input, select { min-height: 44px }
    header button:first-child { width: 44px; flex: none; justify-content: center }
    header .desktop-setting { display: none }
    .mobile-settings { display: flex; flex-wrap: wrap; margin-top: 5px }
    .timeline-body { max-height: 55dvh; padding-top: 4px }
    .track-content { --track-height: 48px; --track-name-width: 72px; --grip-width: 44px; --options-width: 44px }
    .track { min-height: 44px }
    .track-menu button { min-height: 44px }
    .trim { flex-basis: 16px }
  }
</style>

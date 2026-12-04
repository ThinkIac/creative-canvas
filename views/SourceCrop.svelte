<script>
  import { createEventDispatcher, onMount } from 'svelte'
  import { adjustCropEdges, normalizeCropEdges } from '../lib/media-crop.js'

  export let source
  export let crop

  const dispatch = createEventDispatcher()
  const handles = [
    { x: 'left', label: 'Left edge', cursor: 'ew-resize' },
    { x: 'right', label: 'Right edge', cursor: 'ew-resize' },
    { y: 'top', label: 'Top edge', cursor: 'ns-resize' },
    { y: 'bottom', label: 'Bottom edge', cursor: 'ns-resize' },
    { x: 'left', y: 'top', label: 'Top left corner', cursor: 'nwse-resize' },
    { x: 'right', y: 'top', label: 'Top right corner', cursor: 'nesw-resize' },
    { x: 'left', y: 'bottom', label: 'Bottom left corner', cursor: 'nesw-resize' },
    { x: 'right', y: 'bottom', label: 'Bottom right corner', cursor: 'nwse-resize' },
  ]
  let draft = normalizeCropEdges(crop)
  let available, surface, apply, drag, width = 0, height = 0

  onMount(() => {
    const resize = () => {
      const scale = Math.min(available.clientWidth / source.width, available.clientHeight / source.height)
      width = Math.floor(source.width * scale)
      height = Math.floor(source.height * scale)
    }
    const observer = new ResizeObserver(resize)
    observer.observe(available)
    resize()
    apply?.focus({ preventScroll: true })
    return () => observer.disconnect()
  })

  function begin(event, handle) {
    if (event.button !== 0 || drag) return
    const size = surface.getBoundingClientRect()
    if (!size.width || !size.height) return
    event.preventDefault()
    event.currentTarget.focus({ preventScroll: true })
    event.currentTarget.setPointerCapture(event.pointerId)
    drag = { id: event.pointerId, handle, size, crop: draft, x: event.clientX, y: event.clientY }
  }

  function move(event) {
    if (event.pointerId !== drag?.id) return
    const dx = (event.clientX - drag.x) / drag.size.width
    const dy = (event.clientY - drag.y) / drag.size.height
    draft = adjustCropEdges(drag.crop, drag.handle.x, drag.handle.y, dx, dy)
  }

  function finish(event, cancel = false) {
    if (event.pointerId !== drag?.id) return
    if (cancel) draft = drag.crop
    drag = null
  }

  function nudge(event, handle) {
    const step = event.shiftKey ? .05 : .01
    const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0
    const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0
    if ((!dx || !handle.x) && (!dy || !handle.y)) return
    event.preventDefault()
    draft = adjustCropEdges(draft, handle.x, handle.y, dx, dy)
  }

  $: bounds = `${draft.top * 100}% ${draft.right * 100}% ${draft.bottom * 100}% ${draft.left * 100}%`
</script>

<section class="source-crop" aria-label="Visual crop">
  <header>
    <strong>Crop source</strong>
    <div class="actions">
      <button type="button" on:click={()=>dispatch('cancel')}>Cancel</button>
      <button type="button" class="apply" bind:this={apply} on:click={()=>dispatch('apply',draft)}>Apply crop</button>
    </div>
  </header>
  <div class="workspace" bind:this={available}>
    <div class="source" bind:this={surface} style:width={`${width}px`} style:height={`${height}px`}>
      <img src={source.src} alt="" draggable="false">
      <div class="shade"><div style:inset={bounds}></div></div>
      <div class="crop-box" style:inset={bounds}>
        {#each handles as handle (handle.label)}
          <button type="button" class="handle" aria-label={`Crop ${handle.label.toLowerCase()}`}
            style:left={handle.x === 'left' ? '0%' : handle.x === 'right' ? '100%' : '50%'}
            style:top={handle.y === 'top' ? '0%' : handle.y === 'bottom' ? '100%' : '50%'}
            style:cursor={handle.cursor}
            on:pointerdown={event=>begin(event,handle)} on:pointermove={move}
            on:pointerup={finish} on:pointercancel={event=>finish(event,true)}
            on:lostpointercapture={finish} on:keydown={event=>nudge(event,handle)}></button>
        {/each}
      </div>
    </div>
  </div>
</section>

<style>
  .source-crop { position: absolute; inset: 0; z-index: 6; min-width: 0; min-height: 0; display: grid; grid-template-rows: auto minmax(0, 1fr); background: var(--tk-surface-2); color: var(--tk-text) }
  header, .actions { display: flex; align-items: center; flex-wrap: wrap; gap: 6px }
  header { justify-content: space-between; padding: 6px 10px; border-bottom: 1px solid var(--tk-border); background: var(--tk-surface); font-size: 13px }
  button { min-height: 32px; padding: 4px 8px; font: inherit; cursor: pointer; border: 1px solid var(--tk-border-hi); border-radius: var(--tk-radius-md); background: var(--tk-bg); color: var(--tk-text) }
  button:focus-visible { outline: 2px solid var(--tk-accent); outline-offset: 2px }
  button.apply { background: var(--tk-accent); color: var(--tk-on-accent) }
  .workspace { display: grid; place-items: center; min-height: 0; margin: 16px; }
  .source { position: relative; max-width: 100%; max-height: 100%; background: var(--tk-bg) }
  img, .shade { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none }
  .shade { overflow: hidden }
  .shade > div { position: absolute; box-shadow: 0 0 0 max(200vw, 200dvh) color-mix(in srgb, var(--tk-bg) 72%, transparent) }
  .crop-box { position: absolute; outline: 1px solid var(--tk-accent); box-shadow: inset 0 0 0 1px var(--tk-on-accent) }
  button.handle { position: absolute; translate: -50% -50%; width: 28px; height: 28px; min-height: 0; padding: 0; display: grid; place-items: center; border: 0; background: transparent; touch-action: none; user-select: none }
  .handle::before { content: ''; width: 10px; height: 10px; border: 1px solid var(--tk-on-accent); border-radius: 3px; background: var(--tk-accent) }
  @media (pointer: coarse) {
    .workspace { margin: 23px }
    button { min-height: 44px }
    button.handle { width: 44px; height: 44px }
  }
</style>

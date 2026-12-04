<script>
  import { createEventDispatcher, tick } from 'svelte'
  import { retimeLimits } from '../lib/playback-speed.js'
  import { EASES } from '../lib/animation.js'
  import { MAX_AUDIO_FADE_SECONDS, normalizeAudioFade } from '../lib/time.js'
  export let layer
  export let time = 0
  export let duration = 0
  export let fps = 30
  export let keyframeEditing = false
  const dispatch = createEventDispatcher()
  let panel = 'timing'
  $: localTime = time - (layer.timing?.start || 0)
  $: length = layer.timing?.duration ?? Math.max(0, duration - (layer.timing?.start || 0))
  $: limits = retimeLimits(layer, duration, fps)
  $: inLayer = localTime >= 0 && localTime < length && time < duration
  $: currentIndex = (layer.keyframes || []).findIndex(frame => Math.abs(frame.time - localTime) < .001)
  function change(changes) { dispatch('change', { id: layer.id, changes }) }
  function timing(key, value) { change({ timing: { ...layer.timing, [key]: Number(value) } }) }
  function setAudioFade(key, input) {
    const seconds = normalizeAudioFade(input.valueAsNumber)
    input.value = seconds
    change({ [key]: seconds })
  }
  async function retime(field, event) {
    const input = event.currentTarget
    dispatch(field, {id:layer.id, value:input.valueAsNumber})
    await tick()
    input.value = field === 'speed' ? layer.playbackRate || 1 : length
  }
  function setAnimation(key, value) { change({ animation: { ...layer.animation, [key]: value } }) }
  function remove(index) { change({ keyframes: layer.keyframes.filter((_, item) => item !== index) }) }
</script>

<section class="layer-timing" aria-label="Layer timeline settings">
  <h3>Timeline</h3>
  <div class="tabs" role="group" aria-label="Layer timeline settings">
    <button aria-pressed={panel==='timing'} on:click={()=>panel='timing'}>Time</button>
    {#if layer.type!=='audio'}
      <button aria-pressed={panel==='animation'} on:click={()=>panel='animation'}>Animation</button>
      <button aria-pressed={panel==='keyframes'} on:click={()=>panel='keyframes'}>Keyframes</button>
    {/if}
  </div>
  {#if panel==='timing' || layer.type==='audio'}
    <div class="fields">
      <label>Start (s)<input aria-label="Layer start" type="number" min="0" max={duration} step=".1" value={layer.timing?.start||0} on:change={e=>timing('start',e.currentTarget.value)}></label>
      <label>Duration (s)<input aria-label="Layer duration" type="number" min={limits.minDuration} max={limits.maxDuration} step="any" value={length} disabled={!length} on:change={e=>retime('length',e)}></label>
      {#if ['video','audio'].includes(layer.type)}
        <label>Trim offset (s)<input aria-label="Trim offset" type="number" min="0" step=".1" value={layer.timing?.offset||0} on:change={e=>timing('offset',e.currentTarget.value)}></label>
        <label>Volume<input aria-label="Volume" type="range" min="0" max="1" step=".05" value={layer.volume??1} on:change={e=>change({volume:Number(e.currentTarget.value)})}></label>
        <label>Audio fade in (s)<input type="number" min="0" max={MAX_AUDIO_FADE_SECONDS} step="any" value={layer.audioFadeIn??0} on:change={e=>setAudioFade('audioFadeIn',e.currentTarget)}></label>
        <label>Audio fade out (s)<input type="number" min="0" max={MAX_AUDIO_FADE_SECONDS} step="any" value={layer.audioFadeOut??0} on:change={e=>setAudioFade('audioFadeOut',e.currentTarget)}></label>
        <label class="mute"><input type="checkbox" checked={layer.muted===true} on:change={e=>change({muted:e.currentTarget.checked})}>Mute audio</label>
      {/if}
      <label class="wide">Speed (×)
        <input aria-label="Layer speed" type="number" min={limits.minRate} max={limits.maxRate} step="any" value={layer.playbackRate||1} disabled={!length} on:change={e=>retime('speed',e)}>
      </label>
      <button class="wide" on:click={()=>dispatch('split',layer.id)}>Split at playhead</button>
    </div>
  {:else if panel==='animation'}
    <div class="fields">
      <label>Entry<select aria-label="Entry animation" value={layer.animation?.enter||'none'} on:change={e=>change({animation:{...layer.animation,enter:e.currentTarget.value,enterDuration:layer.animation?.enterDuration||.5}})}><option value="none">None</option><option value="fade">Fade</option><option value="slide-up">Slide up</option><option value="scale">Zoom in</option><option value="rise">Rise and reveal</option><option value="pop">Pop</option><option value="spin">Spin and reveal</option></select></label>
      <label>Entry duration (s)<input aria-label="Entry duration" type="number" min="0" max={Math.max(30,layer.animation?.enterDuration||0)} step="any" value={layer.animation?.enterDuration||0} on:change={e=>setAnimation('enterDuration',Number(e.currentTarget.value))}></label>
      <label>Exit<select aria-label="Exit animation" value={layer.animation?.exit||'none'} on:change={e=>change({animation:{...layer.animation,exit:e.currentTarget.value,exitDuration:layer.animation?.exitDuration||.5}})}><option value="none">None</option><option value="fade">Fade</option><option value="slide-down">Slide down</option><option value="scale">Zoom out</option><option value="rise">Drop and fade out</option><option value="pop">Collapse</option><option value="spin">Spin and fade out</option></select></label>
      <label>Exit duration (s)<input aria-label="Exit duration" type="number" min="0" max={Math.max(30,layer.animation?.exitDuration||0)} step="any" value={layer.animation?.exitDuration||0} on:change={e=>setAnimation('exitDuration',Number(e.currentTarget.value))}></label>
      <label class="wide">Easing<select aria-label="Animation easing" value={layer.animation?.ease||'linear'} on:change={e=>setAnimation('ease',e.currentTarget.value)}>{#each EASES as ease}<option value={ease}>{ease}</option>{/each}</select></label>
      <label>Motion<select aria-label="Continuous motion" value={layer.animation?.continuous||'none'} on:change={e=>setAnimation('continuous',e.currentTarget.value)}><option value="none">None</option><option value="float">Float</option><option value="pulse">Pulse</option><option value="swing">Swing</option></select></label>
      <label>Period (s)<input aria-label="Motion period" type="number" min={Number.EPSILON} max={Math.max(60,layer.animation?.period||0)} step="any" value={layer.animation?.period??2} on:change={e=>setAnimation('period',Number(e.currentTarget.value))}></label>
      <label>Intensity<input aria-label="Motion intensity" type="number" min="0" max="2" step=".1" value={layer.animation?.intensity??1} on:change={e=>setAnimation('intensity',Number(e.currentTarget.value))}></label>
    </div>
  {:else}
    <div class="keyframes">
      <p>Move the playhead and adjust the layer. Changes are saved at the current time while keyframe editing is active.</p>
      <button class="keyframe-add" disabled={!inLayer} on:click={()=>dispatch('keyframe')}>{currentIndex>=0?'Update':'Add'} keyframe at {time.toFixed(2)}s</button>
      {#if !inLayer}<small>Move the playhead inside the layer to add a keyframe.</small>{/if}
      {#if keyframeEditing}<button on:click={()=>dispatch('finish')}>Finish keyframe editing</button>{/if}
      <div class="keyframe-list">
        {#each layer.keyframes||[] as frame,index}
          <div class="keyframe-row">
            <button class:chosen={index===currentIndex} on:click={()=>dispatch('seek',(layer.timing?.start||0)+frame.time)}>{((layer.timing?.start||0)+frame.time).toFixed(2)}s</button>
            <button aria-label="Remove keyframe at {((layer.timing?.start||0)+frame.time).toFixed(2)}s" on:click={()=>remove(index)}>×</button>
          </div>
        {/each}
      </div>
      {#if currentIndex>=0}
        <label>Easing<select aria-label="Keyframe easing" value={layer.keyframes[currentIndex].ease||'linear'} on:change={e=>change({keyframes:layer.keyframes.map((frame,index)=>index===currentIndex?{...frame,ease:e.currentTarget.value}:frame)})}>{#each EASES as ease}<option value={ease}>{ease}</option>{/each}</select></label>
      {/if}
    </div>
  {/if}
</section>

<style>
  .layer-timing { margin-top: 16px; padding-top: 12px; border-top: 1px solid var(--tk-border) }
  h3 { margin: 0 0 8px; font-size: 12px; color: var(--tk-muted) }
  button, input, select { min-width: 0; min-height: 36px; padding: 6px; font: inherit; color: var(--tk-text); border: 1px solid var(--tk-border-hi); border-radius: var(--tk-radius-md); background: var(--tk-bg) }
  button { cursor: pointer }
  button:disabled { opacity: .45; cursor: default }
  button:focus-visible, input:focus-visible, select:focus-visible { outline: 2px solid var(--tk-accent); outline-offset: -2px }
  .tabs { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 10px }
  .tabs button[aria-pressed=true], .chosen { background: var(--tk-surface-2); border-color: var(--tk-text) }
  .fields { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 8px }
  label { display: grid; gap: 4px; color: var(--tk-muted); font-size: 11px }
  .wide { grid-column: 1/-1 }
  .mute { display: flex; align-items: center }
  input[type=range] { width: 100%; accent-color: var(--tk-accent) }
  .keyframes { display: grid; gap: 8px }
  .keyframes p, .keyframes small { margin: 0; color: var(--tk-muted); font-size: 11px; line-height: 1.4 }
  .keyframe-list { display: grid; gap: 4px }
  .keyframe-row { display: flex; gap: 4px }
  .keyframe-row button:first-child { flex: 1; text-align: left }
  @media(max-width:760px) { button, input, select { min-height: 44px } input:not([type=range]), select { font-size: 16px } }
</style>

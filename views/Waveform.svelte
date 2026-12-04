<script context="module">
  const cache = new Map()
  let queue = Promise.resolve()

  function waveform(source) {
    if (!cache.has(source)) {
      const job = queue.then(async () => {
        const response = await fetch(source)
        if (!response.ok) throw new Error('Could not read audio')
        const context = new OfflineAudioContext(1, 1, 8000)
        const audio = await context.decodeAudioData(await response.arrayBuffer())
        const peaks = new Float32Array(Math.max(1, Math.min(24000, Math.ceil(audio.duration * 100))))
        const channels = Array.from({ length: audio.numberOfChannels }, (_, index) => audio.getChannelData(index))
        for (const channel of channels) {
          for (let i = 0; i < channel.length; i++) {
            const bin = Math.floor(i * peaks.length / channel.length)
            peaks[bin] = Math.max(peaks[bin], Math.abs(channel[i]))
          }
        }
        return { duration: audio.duration, peaks }
      })
      cache.set(source, job)
      if (cache.size > 24) cache.delete(cache.keys().next().value)
      queue = job.catch(() => { if (cache.get(source) === job) cache.delete(source) })
    }
    return cache.get(source)
  }

  const bars = 240
  function waveformPath(audio, offset, span) {
    if (!audio || !span) return ''
    const { peaks, duration } = audio
    let path = ''
    for (let i = 0; i < bars; i++) {
      const start = Math.floor((offset + span * i / bars) / duration * peaks.length)
      if (start >= peaks.length) break
      const end = Math.min(peaks.length, Math.ceil((offset + span * (i + 1) / bars) / duration * peaks.length))
      let peak = 0
      for (let bin = start; bin < end; bin++) peak = Math.max(peak, peaks[bin])
      const amplitude = Math.max(.035, Math.min(1, Math.sqrt(peak))).toFixed(3)
      path += `M${i + .5} -${amplitude}V${amplitude}`
    }
    return path
  }
</script>

<script>
  import { onMount } from 'svelte'
  import { assetUrl } from '../lib/temporal.js'
  export let layer
  export let length

  let mounted = false, audio, state = 'loading', request = 0
  onMount(() => {
    mounted = true
    return () => { request++ }
  })

  async function load(source) {
    const current = ++request
    state = 'loading'
    audio = undefined
    try {
      const result = await waveform(source)
      if (current !== request) return
      audio = result
      state = 'ready'
    } catch {
      if (current === request) state = 'unavailable'
    }
  }

  $: source = layer.src || (layer.assetId ? assetUrl(layer.assetId) : '')
  $: if (mounted && source) void load(source)
  $: path = waveformPath(audio, layer.timing?.offset || 0, length * (layer.playbackRate || 1))
</script>

<svg class="waveform" data-state={state} viewBox="0 -1 {bars} 2" preserveAspectRatio="none" aria-hidden="true">
  {#if path}<path d={path}/>{/if}
</svg>

<style>
  .waveform { position: absolute; inset: 12% 0; width: 100%; height: 76%; color: inherit; opacity: .52; pointer-events: none }
  path { stroke: currentColor; stroke-width: .7px; vector-effect: non-scaling-stroke; fill: none }
</style>

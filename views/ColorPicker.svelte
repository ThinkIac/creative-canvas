<script>
  import { createEventDispatcher } from 'svelte'
  export let value = '#000000'
  export let label = 'Color'
  const dispatch = createEventDispatcher()
  const colors = ['#111111', '#ffffff', '#e5484d', '#f5a524', '#f5d90a', '#46a758', '#3e8ed0', '#8e4ec6']
  let draft = value
  let editing = false
  $: if (!editing) draft = value
  function apply(color) {
    if (/^#[0-9a-f]{6}$/i.test(color)) dispatch('change', color)
  }
  function finish() {
    apply(draft)
    editing = false
    draft = value
  }
</script>

<div class="color-picker">
  <div class="color-inputs">
    <input type="color" aria-label={label} value={value} on:input={event => apply(event.currentTarget.value)}>
    <input class="hex" aria-label="{label} hex" value={draft} maxlength="7" spellcheck="false"
      on:focus={() => editing = true} on:input={event => { draft = event.currentTarget.value; apply(draft) }}
      on:blur={finish} on:keydown={event => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur() } }}>
  </div>
  <div class="swatches" aria-label="{label} presets">
    {#each colors as color}
      <button type="button" aria-label="{label} {color}" title={color} aria-pressed={value?.toLowerCase() === color}
        style:background={color} on:click={() => apply(color)}></button>
    {/each}
  </div>
</div>

<style>
  .color-picker { display: grid; gap: 6px; width: 100% }
  .color-inputs { display: flex; gap: 6px; align-items: center }
  .color-inputs input { min-width: 0; height: 36px; border: 1px solid var(--tk-border-hi); border-radius: var(--tk-radius-md); background: var(--tk-bg); color: var(--tk-text) }
  .color-inputs input[type=color] { width: 42px; flex: none; padding: 3px; cursor: pointer }
  .hex { flex: 1; width: 0; padding: 6px; font: 12px var(--tk-mono) }
  .swatches { display: flex; flex-wrap: wrap; gap: 5px }
  .swatches button { width: 23px; height: 23px; border: 1px solid var(--tk-border-hi); border-radius: 50%; cursor: pointer }
  .swatches button[aria-pressed=true] { outline: 2px solid var(--tk-text); outline-offset: 2px }
  @media(max-width:760px) { .swatches button { width: 32px; height: 32px } }
</style>

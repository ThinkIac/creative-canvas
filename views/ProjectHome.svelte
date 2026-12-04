<script>
  import { createEventDispatcher } from 'svelte'
  import GeneratorForm from './GeneratorForm.svelte'
  import MotionForm from './MotionForm.svelte'
  import CodeCinemaForm from './CodeCinemaForm.svelte'
  export let generator = null
  export let formats = []
  let generating = false, generatorSelected = false
  export let projects = []
  export let templates = []
  export let loading = false
  export let projectLoadError = ''
  export let duplicatingProject = false
  let query = '', picker = false, choosingAction = true, custom = false, width = 1080, height = 1080, selectedFormat = null
  let pickerDialog, importInput
  const dispatch = createEventDispatcher()
  $: visible = projects.filter(project => project.name.toLowerCase().includes(query.toLowerCase()))

  function create(template, dimensions = {}) {
    if (!template) return
    picker = false
    custom = false
    dispatch('create', { template, ...dimensions })
  }

  function openPicker() { choosingAction = true; picker = true; custom = false; generatorSelected = false; selectedFormat = null; dispatch('refreshGenerator') }

  function showModal(dialog) {
    dialog.showModal()
    return { destroy: () => dialog.close() }
  }

  function cancelPicker(event) {
    event.preventDefault()
    if (!generating) picker = false
  }

  function openImport() {
    pickerDialog.close()
    picker = false
    // Open the system picker in the same user gesture, after leaving the top layer.
    importInput.click()
  }

  function importFile(event) {
    if (!event.currentTarget.files?.length) return
    dispatch('import', event)
    event.currentTarget.value = ''
  }

  function openGenerator() { picker = true; custom = false; generatorSelected = true; selectedFormat = null; dispatch('refreshGenerator') }
  function openExternalFormat(format) { if (format.package === 'supoclip') { window.location.assign('/supoclip'); return } picker = true; custom = false; generatorSelected = true; selectedFormat = format; dispatch('refreshGenerator') }
  function formatIcon(format) { return format.id === 'remotion-video' ? '▶' : format.id === 'motion-video' ? '◈' : '✦' }

  function finishGeneration(event) {
    picker = false
    dispatch('generated', event.detail)
  }

  function chooseTemplate(template) {
    if (template.id === 'custom') {
      custom = true
      return
    }
    create(template)
  }
</script>

<div class="home-shell">
  <section class="content">
    <div class="search">
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>
      <input bind:value={query} placeholder="Search" aria-label="Search projects">
    </div>
    <div class="project-grid">
      <button class="new-project thumb" on:click={openPicker} aria-label="Add project" title="Add project">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
      </button>
      {#each visible as project (project.id)}
        <article>
          <button class="card" on:click={()=>dispatch('open',{project})}>
            <div class="thumb">
              {#if project.thumbnail}<img src={project.thumbnail} alt="">
              {:else}<span>{project.width ?? project.spec?.document?.width} × {project.height ?? project.spec?.document?.height}</span>{/if}
            </div>
            <strong title={project.name}>{project.name}</strong>
            <small>{project.width ?? project.spec?.document?.width} × {project.height ?? project.spec?.document?.height} · {new Date(project.updatedAt).toLocaleDateString('en-US')}</small>
          </button>
          <button class="duplicate" aria-label="Duplicate project" title="Duplicate project" disabled={duplicatingProject} on:click={()=>dispatch('duplicate',{project})}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 4H6a2 2 0 0 0-2 2v10"/></svg>
          </button>
          <button class="delete" aria-label="Delete project" on:click={()=>dispatch('delete',{project})}>×</button>
        </article>
      {/each}
    </div>
    {#if loading}<p class="status" role="status">Loading projects…</p>
    {:else if projectLoadError}<div class="status" role="status">{projectLoadError} <button on:click={()=>dispatch('retry')}>Retry</button></div>
    {:else if query && !visible.length}<p class="status">No matching projects.</p>{/if}
    <input bind:this={importInput} type="file" accept=".json,application/json" on:change={importFile} hidden>
    {#if picker}
      <dialog bind:this={pickerDialog} class="picker" aria-labelledby="picker-title" use:showModal on:cancel={cancelPicker}>
        <div class="picker-head">
          <strong id="picker-title">{choosingAction ? 'Project' : selectedFormat?.label || (generatorSelected ? 'Canvas Generator' : 'Choose a format')}</strong>
          <button aria-label="Close" disabled={generating} on:click={()=>picker=false}>×</button>
        </div>
        <div class="picker-body" class:choosing={choosingAction}>
          {#if choosingAction}
            <div class="project-choices">
              <button class="primary" on:click={()=>choosingAction=false}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
                <span>New</span>
                <small>Choose a canvas format</small>
              </button>
              <button class="import" on:click={openImport}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V4m-5 5 5-5 5 5M4 16v4h16v-4"/></svg>
                <span>Import</span>
                <small>Open a project JSON file</small>
              </button>
            </div>
          {:else if generatorSelected}
            {#if selectedFormat?.id==='code-cinema'}
              <CodeCinemaForm bind:busy={generating} on:generated={finishGeneration}/>
            {:else if ['html-animation','motion-video','remotion-video'].includes(selectedFormat?.id)}
              <MotionForm format={selectedFormat} bind:busy={generating} on:generated={finishGeneration}/>
            {:else}
              <GeneratorForm generator={generator || {}} format={selectedFormat} bind:busy={generating} on:refresh={()=>dispatch('refreshGenerator')} on:generated={finishGeneration}/>
            {/if}
          {:else}
            <div class="quick">
              {#each templates as template}
                <button on:click={()=>chooseTemplate(template)}>
                  <span class="format-preview" aria-hidden="true">
                    <span style={`aspect-ratio:${template.width}/${template.height}`}></span>
                  </span>
                  <div><strong>{template.name}</strong><small>{template.width} × {template.height}</small></div>
                </button>
              {/each}
            </div>
            {#if custom}
              <form class="custom" on:submit|preventDefault={()=>create(templates.at(-1),{width,height})}>
                <input type="number" bind:value={width} min="16" max="8192" required aria-label="Width">
                <span>×</span>
                <input type="number" bind:value={height} min="16" max="8192" required aria-label="Height">
                <button class="primary">Create</button>
              </form>
            {/if}
            {#if formats.length}
              <p class="format-section">Addons</p>
              <div class="addon-grid">
                {#each formats as format}
                  <button class="addon-card" on:click={()=>openExternalFormat(format)}>
                    <span aria-hidden="true">{formatIcon(format)}</span>
                    <div><strong>{format.label}</strong><small>{format.description}</small></div>
                  </button>
                {/each}
              </div>
            {/if}
            <button class="generator-action" on:click={openGenerator}>
              <span aria-hidden="true">✦</span>
              <div><strong>Generate with Canvas Generator</strong><small>Create an editable video with a script and captions</small></div>
            </button>
          {/if}
        </div>
      </dialog>
    {/if}
  </section>

</div>

<style>
  .home-shell { min-height: 100dvh }
  .content { position: relative; padding: 14px clamp(14px,4vw,48px) 36px }
  svg { width: 18px; height: 18px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round }
  button, .import { font: inherit; cursor: pointer }
  .primary, .import { display: inline-flex; align-items: center; justify-content: center; gap: 5px; min-height: 38px; padding: 5px 10px; border: 1px solid var(--tk-border); border-radius: var(--tk-radius-md); font-size: 13px; white-space: nowrap }
  .primary { background: var(--tk-accent); color: var(--tk-on-accent) }
  .import { background: var(--tk-surface); color: var(--tk-text) }
  button:focus-visible, input:focus-visible { outline: 2px solid var(--tk-accent); outline-offset: -2px }
  .search { display: flex; align-items: center; gap: 7px; width: 100%; margin-bottom: 14px; padding: 0 10px; background: var(--tk-surface); border: 1px solid var(--tk-border); border-radius: var(--tk-radius-md); color: var(--tk-muted) }
  .search input { width: 100%; min-height: 42px; border: 0; background: transparent; color: var(--tk-text) }
  .project-grid { display: grid; grid-template-columns: repeat(auto-fill,minmax(165px,1fr)); gap: 14px }
  article { position: relative; min-width: 0 }
  .card { width: 100%; display: grid; gap: 5px; padding: 0; text-align: left; border: 0; background: transparent; color: var(--tk-text) }
  .card strong { overflow: hidden; white-space: nowrap; text-overflow: ellipsis }
  .card small, .thumb span, .status { color: var(--tk-muted) }
  .thumb { display: grid; place-items: center; height: 146px; overflow: hidden; border: 1px solid var(--tk-border); border-radius: var(--tk-radius-md); background: var(--tk-surface) }
  .thumb img { width: 100%; height: 100%; object-fit: contain }
  .delete, .duplicate { position: absolute; top: 5px; width: 36px; height: 36px; color: var(--tk-text); background: var(--tk-bg); border: 1px solid var(--tk-border-hi); border-radius: var(--tk-radius-md) }
  .delete { right: 5px }
  .duplicate { right: 45px; display: grid; place-items: center }
  .duplicate:disabled { opacity: .5; cursor: default }
  .new-project { width: 100%; color: var(--tk-text); border-style: dashed; border-color: var(--tk-border-hi) }
  .new-project:hover { background: var(--tk-surface-2) }
  .new-project svg { width: 22px; height: 22px }
  .picker {
    position: fixed;
    inset: 0;
    margin: auto;
    width: min(760px, calc(100% - 28px));
    height: min(620px, calc(100dvh - 28px));
    max-width: none;
    max-height: none;
    padding: 16px;
    overflow: hidden;
    border: 1px solid var(--tk-border-hi);
    border-radius: var(--tk-radius-lg);
    background: var(--tk-surface);
    color: var(--tk-text);
    box-shadow: var(--tk-shadow);
  }
  .picker[open] { display: grid; grid-template-rows: auto minmax(0, 1fr) }
  .picker-body { min-height: 0; overflow: auto; overscroll-behavior: contain; scrollbar-gutter: stable }
  .picker::backdrop { background: color-mix(in srgb,var(--tk-bg) 80%,transparent) }
  .picker-body.choosing { display: grid; align-items: safe center }
  .project-choices { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px }
  .project-choices button {
    display: grid;
    align-content: center;
    justify-items: center;
    gap: 8px;
    min-height: clamp(150px, 42dvh, 280px);
    padding: 12px;
    white-space: normal;
  }
  .project-choices svg { width: 28px; height: 28px; margin-bottom: 4px }
  .project-choices button > span { font-size: 20px; font-weight: 500 }
  .project-choices button small { color: inherit; font-size: 12px }
  .picker-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 12px; border-bottom: 1px solid var(--tk-border) }
  .picker-head strong { font-size: 17px; font-weight: 500 }
  .picker-head button { min-width: 44px; min-height: 44px; padding: 0; background: transparent; border: 0; color: var(--tk-text) }
  .quick, .addon-grid { display: grid; grid-template-columns: repeat(3,minmax(0,1fr)); gap: 10px }
  .quick button, .addon-card, .generator-action { display: flex; align-items: center; gap: 6px; min-height: 48px; padding: 6px; text-align: left; color: var(--tk-text); background: var(--tk-bg); border: 1px solid var(--tk-border); border-radius: var(--tk-radius-md) }
  .quick button:hover, .addon-card:hover, .generator-action:hover, .delete:hover { border-color: var(--tk-border-hi); background: var(--tk-surface-2) }
  .quick button { display: grid; grid-template-rows: 84px auto; align-content: center; gap: 8px; min-height: 144px; padding: 10px; text-align: center }
  .format-preview { display: grid; place-items: center }
  .format-preview > span { display: block; width: 46px; border: 1px solid var(--tk-border-hi); border-radius: 4px; background: var(--tk-surface-2) }
  .addon-card, .generator-action { min-height: 70px; padding: 10px }
  .picker small { display: block; color: var(--tk-muted); font-size: 11px }
  .generator-action { width: 100%; margin-top: 8px }
  .format-section { margin: 12px 0 5px; color: var(--tk-muted); font-size: 12px }
  .custom { display: flex; align-items: center; gap: 6px; margin-top: 8px }
  .custom input { flex: 1; width: 0; min-height: 38px; padding: 5px; background: var(--tk-bg); color: var(--tk-text); border: 1px solid var(--tk-border); border-radius: var(--tk-radius-md) }
  @media(max-width: 760px) {
    .primary, .import, .delete, .search input, .custom input { min-height: 44px }
    .delete { width: 44px }
    .project-grid { grid-template-columns: repeat(2,minmax(0,1fr)); gap: 8px }
    .quick, .addon-grid { grid-template-columns: repeat(2,minmax(0,1fr)) }
    .quick button { grid-template-rows: 58px auto; min-height: 116px }
    .format-preview > span { width: 32px }
    .search input, .custom input { font-size: 16px }
  }
</style>

<script>
  import { createEventDispatcher, onMount } from 'svelte'
  import { layerAtTime } from '../lib/time.js'
  import { createIconObject } from '../lib/icon-object.js'
  import { containedImageScale, fabricObjectToLayer, layerToFabricOptions, textOptions } from '../lib/canvas-adapter.js'
  import { videoLayerSize } from '../lib/video-layout.js'
  import { assetUrl } from '../lib/temporal.js'
  export let spec
  export let time = 0
  export let playing = false
  let media = [], currentTime = 0, isPlaying = false, loadVersion = 0
  function releaseMedia(){ for(const item of media){ item.pause(); item.removeAttribute('src'); item.load() }; media=[] }
  let host, element, canvas, fabric, resizeObserver, loading = true, loadError = '', disposed = false, initializing = false, guides = [], lastHostWidth = 0, lastHostHeight = 0
  const dispatch = createEventDispatcher()

  onMount(() => {
    currentTime = time
    isPlaying = playing
    initialize()
    return () => { disposed = true; loadVersion++; releaseMedia(); window.removeEventListener('keydown', keyboard); resizeObserver?.disconnect(); canvas?.dispose() }
  })

  function fail(error) {
    resizeObserver?.disconnect(); resizeObserver = null
    window.removeEventListener('keydown', keyboard)
    canvas?.dispose(); canvas = null
    loadError = error?.message || 'Could not start the editor.'
    loading = false
    dispatch('error', { message: loadError })
  }

  async function initialize() {
    if (disposed || initializing || canvas) return
    initializing = true; loading = true; loadError = ''
    try {
      fabric = await import('fabric')
      if (disposed) return
      canvas = new fabric.Canvas(element, { preserveObjectStacking: true, selection: true, controlsAboveOverlay: true })
      canvas.on('selection:created', selected)
      canvas.on('selection:updated', selected)
      canvas.on('selection:cleared', () => dispatch('select', { layer: null }))
      canvas.on('object:modified', changed)
      canvas.on('object:moving', snap)
      canvas.on('text:editing:exited', fitToHost)
      canvas.on('text:changed', changed)
      resizeObserver = new ResizeObserver(fitToHost)
      resizeObserver.observe(host)
      window.addEventListener('keydown', keyboard)
      await load()
      dispatch('ready')
    } catch (error) { fail(error) }
    finally { initializing = false }
  }

  function fitToHost() {
    if (!canvas || !host || canvas.getActiveObject()?.isEditing) return
    if (host.clientWidth !== lastHostWidth || host.clientHeight !== lastHostHeight) void reload()
  }

  function dimensions() {
    const style = getComputedStyle(host)
    const availableWidth = Math.max(1, host.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight))
    const availableHeight = Math.max(1, host.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom))
    const ratio = spec.document.width / spec.document.height
    return ratio > availableWidth / availableHeight
      ? { width: Math.round(availableWidth), height: Math.max(1, Math.round(availableWidth / ratio)) }
      : { width: Math.max(1, Math.round(availableHeight * ratio)), height: Math.round(availableHeight) }
  }

  const svgUrl = svg => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  function compositionPreviewSpec(layer) {
    return {
      protocol: 'thinkiac.creative-spec', version: '2.1',
      document: { name: 'Motion preview', width: spec.document.width, height: spec.document.height, duration: spec.document.duration || 0, fps: spec.document.fps || 30 },
      canvas: { shape: 'square', background: { type: 'transparent', color: '#000000' }, border: { width: 0, color: '#000000' }, pattern: { type: 'none', color: '#000000', opacity: 0, scale: 1 } },
      layers: [layer], metadata: { name: 'Motion preview', template: 'custom' },
    }
  }
  function unavailableCompositionSvg(message = 'Motion preview unavailable') {
    const width = spec.document.width, height = spec.document.height
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}"><rect x="${width*.16}" y="${height*.39}" width="${width*.68}" height="${height*.22}" rx="18" fill="#171717" stroke="#f59e0b" stroke-width="3"/><text x="${width/2}" y="${height*.52}" text-anchor="middle" fill="#fef3c7" font-family="system-ui" font-size="${Math.max(14,Math.min(width,height)*.04)}">${message}</text></svg>`
  }
  async function compositionObject(layer, width, height) {
    let svg
    try {
      const response = await fetch('/creative-canvas/api/preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ spec: compositionPreviewSpec(layer), time: currentTime }) })
      const result = await response.json()
      if (!response.ok || !result.success || typeof result.svg !== 'string') throw new Error(result.error || 'Motion preview unavailable')
      svg = result.svg
    } catch (error) {
      // Keep the document editable if the optional renderer is unavailable.
      // This is deliberately a labeled preview, never the generic circle that
      // previously hid the actual Motion layer.
      svg = unavailableCompositionSvg('Motion preview unavailable')
    }
    const image = await fabric.FabricImage.fromURL(svgUrl(svg))
    image.set({ left: width / 2, top: height / 2, originX: 'center', originY: 'center', scaleX: width / Math.max(1, image.width), scaleY: height / Math.max(1, image.height), opacity: 1, angle: 0, data: { ...layerToFabricOptions(layer, width, height).data, compositionPreview: true, compositionLayer: layer, previewTime: currentTime, previewRequest: 0 } })
    return image
  }

  async function refreshCompositionPreview(object, layer, time) {
    const fps = Math.min(12, spec.document.fps || 30)
    const previewTime = Math.round(time * fps) / fps
    if (object.data?.previewTime === previewTime) return
    const request = (object.data?.previewRequest || 0) + 1
    object.data = { ...object.data, previewTime, previewRequest: request }
    try {
      const response = await fetch('/creative-canvas/api/preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ spec: compositionPreviewSpec(layer), time: previewTime }) })
      const result = await response.json()
      if (!response.ok || !result.success || typeof result.svg !== 'string') throw new Error(result.error || 'Motion preview unavailable')
      const frame = await fabric.FabricImage.fromURL(svgUrl(result.svg))
      if (disposed || object.data?.previewRequest !== request || !canvas?.contains(object)) return
      object.setElement(frame.getElement())
      object.set({ scaleX: canvas.width / Math.max(1, frame.width), scaleY: canvas.height / Math.max(1, frame.height) })
      object.setCoords()
      canvas.requestRenderAll()
    } catch (error) {
      if (object.data?.previewRequest === request) dispatch('error', { message: error.message })
    }
  }

  async function sceneFrame(layer, time) {
    const response = await fetch('/creative-canvas/api/motion-preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ spec, scene: layer.scene, time: Math.max(0, time - (layer.timing?.start || 0)) }) })
    const result = await response.json()
    if (!response.ok || !result.success || typeof result.preview !== 'string') throw new Error(result.error || 'Scene preview unavailable')
    return result.preview
  }
  async function sceneObject(layer, width, height) {
    const image = await fabric.FabricImage.fromURL(await sceneFrame(layer, currentTime))
    image.set({ left: width / 2, top: height / 2, originX: 'center', originY: 'center', scaleX: width / Math.max(1, image.width), scaleY: height / Math.max(1, image.height), opacity: 1, angle: 0, data: { ...layerToFabricOptions(layer, width, height).data, scenePreview: true, sceneLayer: layer, previewTime: currentTime, previewRequest: 0 } })
    return image
  }
  async function refreshScenePreview(object, layer, time) {
    const fps = Math.min(12, spec.document.fps || 30), previewTime = Math.round(time * fps) / fps
    if (object.data?.previewTime === previewTime) return
    const request = (object.data?.previewRequest || 0) + 1
    object.data = { ...object.data, previewTime, previewRequest: request }
    try { const image = await fabric.FabricImage.fromURL(await sceneFrame(layer, previewTime)); if (disposed || object.data?.previewRequest !== request || !canvas?.contains(object)) return; object.setElement(image.getElement()); object.set({ scaleX: canvas.width / Math.max(1, image.width), scaleY: canvas.height / Math.max(1, image.height) }); object.setCoords(); canvas.requestRenderAll() }
    catch (error) { if (object.data?.previewRequest === request) dispatch('error', { message: error.message }) }
  }

  async function objectFromLayer(layer, width, height) {
    const options = layerToFabricOptions(layer, width, height)
    if (layer.type === 'composition' || layer.type === 'model3d') return compositionObject(layer, width, height)
    if (layer.type === 'scene') return sceneObject(layer, width, height)
    if (layer.type === 'video' || layer.type === 'audio') {
      const element = document.createElement(layer.type)
      element.src = layer.src || assetUrl(layer.assetId); element.preload = 'auto'; element.playsInline = true
      element.muted = layer.muted === true; element.volume = layer.volume ?? 1
      element.onseeked = () => canvas?.requestRenderAll()
      media.push(element)
      await new Promise((resolve, reject) => { element.onloadeddata = resolve; element.onerror = () => reject(new Error('Invalid media or unsupported format')); setTimeout(() => reject(new Error('Timed out loading media')), 15000) })
      // Fabric crops using element.width/height, not videoWidth/videoHeight.
      // Detached video elements default to 0 × 0 and otherwise draw no pixels.
      if (layer.type === 'video') {
        element.width = element.videoWidth
        element.height = element.videoHeight
      }
      const object = layer.type === 'video' ? new fabric.FabricImage(element, {...options, width:element.videoWidth, height:element.videoHeight, objectCaching:false}) : new fabric.Rect({...options, visible:false})
      if(layer.type === 'video') {
        const size = videoLayerSize(layer, width, height, element.videoWidth, element.videoHeight)
        object.scale(size.width / element.videoWidth)
        // WebViews podem disparar loadeddata antes de ter um frame desenhável.
        // Solicitar o primeiro frame torna a prévia visível sem exigir Play.
        if (typeof element.requestVideoFrameCallback === 'function') element.requestVideoFrameCallback(() => canvas?.requestRenderAll())
        else setTimeout(() => canvas?.requestRenderAll(), 0)
      }
      object.mediaElement = element
      return object
    }
    if (layer.type === 'text') {
      const scale = Number(layer.scale) || .22
      return new fabric.Textbox(layer.value ?? 'Your text', { ...options, ...textOptions(layer, width, height, spec.document.width), editable: true })
    }
    if (layer.type === 'image' && layer.src) {
      try {
        const image = await fabric.FabricImage.fromURL(layer.src, { crossOrigin: 'anonymous' })
        if (layer.fit === 'contain') {
          image.set({ ...options, width: image.width, height: image.height, data: { ...options.data, fit: layer.fit, width: layer.width, height: layer.height } })
          image.scale(containedImageScale(layer, width, height, image.width, image.height) * layer.scale)
        } else {
          image.set(options)
          image.scaleToWidth(options.width)
        }
        return image
      }
      catch { return new fabric.Rect({ ...options, fill: '#d1d5db', data: { ...options.data, failedImage: true } }) }
    }
    if (layer.type === 'iconify' && layer.icon) {
      try {
        const response = await fetch(`/creative-canvas/api/icon?id=${encodeURIComponent(layer.icon)}`)
        if (!response.ok) throw new Error('Icon unavailable')
        const data = await response.json()
        return await createIconObject(fabric, data, layer, width, height)
      } catch (error) {
        throw new Error(`Could not load icon ${layer.icon}: ${error.message}`)
      }
    }
    if (layer.shape === 'circle') return new fabric.Circle({ ...options, radius: Math.min(options.width, options.height) / 2, width: undefined, height: undefined })
    return new fabric.Rect(options)
  }

  async function load() {
    if (!canvas || !host) return
    const page = spec.pages?.[0]
    if (!page) return dispatch('error', { message: 'The project has no valid page.' })
    const version = ++loadVersion
    releaseMedia()
    const size = dimensions(), activeId = canvas.getActiveObject()?.data?.id
    lastHostWidth = host.clientWidth
    lastHostHeight = host.clientHeight
    canvas.setDimensions(size)
    const background = page.canvas?.background || { type: 'solid', color: '#ffffff' }
    canvas.clear()
    canvas.backgroundColor = background.type === 'transparent' ? 'transparent' : background.color
    for (const layer of page.layers || []) { const object = await objectFromLayer(layer, size.width, size.height); if(version !== loadVersion || disposed)return; canvas.add(object); if (object.data?.id === activeId) canvas.setActiveObject(object) }
    setTime(currentTime, isPlaying); canvas.requestRenderAll(); loading = false; guides = []
  }

  function selected() { const object = canvas.getActiveObject(); dispatch('select', { layer: object ? fabricObjectToLayer(object, canvas.width, canvas.height, spec.document.width) : null }) }
  function changed() { const objects = canvas.getObjects().map(object => { const layer = fabricObjectToLayer(object, canvas.width, canvas.height, spec.document.width); const base = spec.pages[0].layers.find(item=>item.id===layer.id); if(base && object.timePose && !object.data?.compositionPreview&&!object.data?.scenePreview){ layer.x -= object.timePose.x; layer.y -= object.timePose.y; layer.rotation -= object.timePose.rotation; layer.scale /= object.timePose.scale || 1; layer.opacity = base.opacity; if(layer.type==='text'){layer.fontSize /= object.timePose.scale || 1;layer.textWidth /= object.timePose.scale || 1;} } return layer }); dispatch('change', { layers: objects }); selected() }
  export function videoDimensions(id) {
    const source = canvas?.getObjects().find(object => object.data?.id === id)?.mediaElement
    return source?.videoWidth && { width: source.videoWidth, height: source.videoHeight }
  }
  export function clearSelection() {
    if (!canvas) return
    canvas.discardActiveObject()
    canvas.requestRenderAll()
  }
  export async function reload() { try { await load() } catch(error){ dispatch('error', {message:error.message}) } }
  export function setTime(time, playing=false){
    currentTime=time; isPlaying=playing
    if(!canvas)return
    for(const object of canvas.getObjects()){
      const layer=spec.pages[0].layers.find(item=>item.id===object.data?.id); if(!layer)continue
      const evaluated=layerAtTime(layer,time,spec.document.duration||0)
      if (object.data?.compositionPreview) {
        object.set({ visible: evaluated.visible, selectable: !playing, evented: !playing })
        object.setCoords()
        if (evaluated.visible) void refreshCompositionPreview(object, layer, time)
        continue
      }
      if (object.data?.scenePreview) {
        object.set({ visible: evaluated.visible, selectable: !playing, evented: !playing })
        object.setCoords()
        if (evaluated.visible) void refreshScenePreview(object, layer, time)
        continue
      }
      if(!object.basePose)object.basePose={scaleX:object.scaleX,scaleY:object.scaleY}
      const factor=evaluated.scale/(layer.scale||.5)
      object.set({visible:evaluated.visible&&layer.type!=='audio', opacity:evaluated.opacity, left:evaluated.x*canvas.width, top:evaluated.y*canvas.height, angle:evaluated.rotation, scaleX:object.basePose.scaleX*factor,scaleY:object.basePose.scaleY*factor,selectable:!playing,evented:!playing})
      object.timePose={x:evaluated.x-(layer.x??.5),y:evaluated.y-(layer.y??.5),rotation:evaluated.rotation-(layer.rotation??0),scale:factor}
      const element=object.mediaElement
      if(element){
        element.volume=layer.volume??1; element.muted=layer.muted===true
        const target=Math.min(evaluated.mediaTime,Math.max(0,(element.duration||0)-.001))
        if(Math.abs(element.currentTime-target)>(playing?.2:.01))element.currentTime=target
        if(playing&&evaluated.visible){ if(element.paused)element.play().catch(error=>dispatch('error',{message:error.message})) }else element.pause()
      }
      object.setCoords()
    }
    canvas.requestRenderAll()
  }
  export async function addText() { if(!canvas)return;const layer={id:crypto.randomUUID(),type:'text',value:'Your text',color:'#1a1a1a',font:'Ubuntu',weight:700,scale:.22,x:.5,y:.5,rotation:0,opacity:1,stroke:{width:0,color:'#111111'}}; const object=await objectFromLayer(layer,canvas.width,canvas.height);canvas.add(object);canvas.setActiveObject(object);object.enterEditing();object.selectAll();canvas.requestRenderAll();changed() }
  export async function addShape(shape='rounded-square') { if(!canvas)return;const layer={id:crypto.randomUUID(),type:'shape',shape,radius:shape==='rounded-square'?.22:0,color:'#1a1a1a',scale:.28,x:.5,y:.5,rotation:0,opacity:1,stroke:{width:0,color:'#111111'}};const object=await objectFromLayer(layer,canvas.width,canvas.height);canvas.add(object);canvas.setActiveObject(object);canvas.requestRenderAll();changed() }
  export async function addImage(src) { if(!canvas||!src)return;const layer={id:crypto.randomUUID(),type:'image',src,color:'#ffffff',scale:.5,x:.5,y:.5,rotation:0,opacity:1,stroke:{width:0,color:'#111111'}};const object=await objectFromLayer(layer,canvas.width,canvas.height);canvas.add(object);canvas.setActiveObject(object);canvas.requestRenderAll();changed() }
  export function removeSelected(){const active=canvas?.getActiveObjects()||[];active.forEach(object=>canvas.remove(object));canvas.discardActiveObject();canvas.requestRenderAll();changed()}
  export function duplicateSelected(){const object=canvas?.getActiveObject();if(!object)return;object.clone().then(copy=>{copy.set({left:object.left+16,top:object.top+16,data:{...object.data,id:crypto.randomUUID()}});canvas.add(copy);canvas.setActiveObject(copy);canvas.requestRenderAll();changed()})}
  export function updateSelected(values){const object=canvas?.getActiveObject();if(!object)return;if(values.color){object.set('fill',values.color);object.getObjects?.().forEach(child=>child.set('fill',values.color))}if(values.strokeColor!==undefined)object.set('stroke',values.strokeColor);if(values.strokeWidth!==undefined)object.set('strokeWidth',Number(values.strokeWidth)*Math.min(canvas.width,canvas.height));if(values.opacity!==undefined)object.set('opacity',Number(values.opacity));if(values.rotation!==undefined)object.set('angle',Number(values.rotation));if(values.value!==undefined&&object.type==='textbox')object.set('text',values.value);if(values.font!==undefined&&object.type==='textbox')object.set('fontFamily',values.font);if(values.weight!==undefined&&object.type==='textbox')object.set('fontWeight',Number(values.weight));if(values.scale!==undefined){const scale=Math.max(.04,Number(values.scale));object.data={...object.data,scale};if(object.type==='textbox')object.set('fontSize',Math.max(14,Math.min(canvas.width,canvas.height)*scale*.28));else if(object.data?.fit==='contain')object.scale(containedImageScale(object.data,canvas.width,canvas.height,object.width,object.height)*scale);else object.scaleToWidth(canvas.width*scale)}if(object.type==='textbox'){if(values.textAlign!==undefined)object.set('textAlign',values.textAlign==='justify'?'justify-left':values.textAlign);if(values.fontSize!==undefined)object.set('fontSize',Number(values.fontSize)*canvas.width/spec.document.width);if(values.textWidth!==undefined)object.set('width',Number(values.textWidth)*canvas.width);if(values.lineHeight!==undefined)object.set('lineHeight',Number(values.lineHeight));if(values.letterSpacing!==undefined)object.set('charSpacing',Number(values.letterSpacing)*1000);object.setCoords()}if(values.radius!==undefined&&object.type==='rect'){object.data={...object.data,radius:Number(values.radius)};object.set('rx',Number(values.radius)*Math.min(object.getScaledWidth(),object.getScaledHeight()));object.set('ry',object.rx)}canvas.requestRenderAll();changed()}
  export function align(mode){const object=canvas?.getActiveObject();if(!object)return;const w=object.getScaledWidth(),h=object.getScaledHeight();if(mode==='left')object.set('left',w/2);if(mode==='center')object.set('left',canvas.width/2);if(mode==='right')object.set('left',canvas.width-w/2);if(mode==='top')object.set('top',h/2);if(mode==='middle')object.set('top',canvas.height/2);if(mode==='bottom')object.set('top',canvas.height-h/2);object.setCoords();canvas.requestRenderAll();changed()}
  function snap(event){const object=event.target;if(!object)return;const threshold=7;guides=[];if(Math.abs(object.left-canvas.width/2)<threshold){object.set('left',canvas.width/2);guides=[...guides,'v']}if(Math.abs(object.top-canvas.height/2)<threshold){object.set('top',canvas.height/2);guides=[...guides,'h']}canvas.requestRenderAll()}
  export function selectLayer(id){const object=canvas?.getObjects().find(item=>item.data?.id===id);if(!object)return;canvas.setActiveObject(object);canvas.requestRenderAll();selected()}
  export function removeLayer(id){const object=canvas?.getObjects().find(item=>item.data?.id===id);if(!object)return;canvas.remove(object);canvas.discardActiveObject();canvas.requestRenderAll();changed()}
  export function moveLayer(id, direction){const object=canvas?.getObjects().find(item=>item.data?.id===id);if(!object)return;if(direction==='up')canvas.bringObjectForward(object);else canvas.sendObjectBackwards(object);canvas.setActiveObject(object);canvas.requestRenderAll();changed()}
  export function toDataURL(){return canvas?.toDataURL({format:'png',multiplier:Math.min(1,480/canvas.width)})||''}
  function keyboard(event){if(isPlaying)return;if(event.defaultPrevented||event.target?.closest?.('input,textarea,select,button,[contenteditable=true]')||canvas?.getActiveObject()?.isEditing)return;if(event.key==='Delete'||event.key==='Backspace'){event.preventDefault();removeSelected()}if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='d'){event.preventDefault();duplicateSelected()}if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)){const object=canvas?.getActiveObject();if(!object)return;event.preventDefault();const n=event.shiftKey?10:1;object.set({left:object.left+(event.key==='ArrowRight'?n:event.key==='ArrowLeft'?-n:0),top:object.top+(event.key==='ArrowDown'?n:event.key==='ArrowUp'?-n:0)});object.setCoords();canvas.requestRenderAll();changed()}}
</script>

<div class="stage" bind:this={host} aria-label="Interactive vector canvas">
  <div class="meta">{spec.document.width} × {spec.document.height} px</div>
  <canvas bind:this={element}></canvas>
  {#if guides.includes('v')}<i class="guide vertical"></i>{/if}{#if guides.includes('h')}<i class="guide horizontal"></i>{/if}
  {#if loading}<div class="loading">Preparing canvas…</div>{/if}
  {#if loadError}<div class="loading error"><strong>The editor could not start.</strong><span>{loadError}</span><button on:click={initialize}>Try again</button></div>{/if}
</div>

<style>
  .stage {
    min-width: 0;
    min-height: 180px;
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 34px 28px 20px;
    overflow: hidden;
    background: var(--tk-surface-2);
  }
  .stage :global(.canvas-container) { box-shadow: var(--tk-shadow); background: var(--tk-bg) }
  .meta { position: absolute; top: 11px; left: 14px; color: var(--tk-muted); font: 11px var(--tk-mono); pointer-events: none }
  .loading { position: absolute; max-width: min(280px, 90%); padding: 8px 11px; background: var(--tk-surface); color: var(--tk-text); border: 1px solid var(--tk-border-hi); border-radius: var(--tk-radius-md); font-size: 12px }
  .error { display: grid; gap: 7px }
  .error span { color: var(--tk-muted) }
  .error button { min-height: 44px; border: 1px solid var(--tk-border-hi); border-radius: var(--tk-radius-md); background: var(--tk-bg); color: var(--tk-text); cursor: pointer }
  .guide { position: absolute; pointer-events: none; background: var(--tk-accent); opacity: .55; z-index: 2 }
  .vertical { top: 0; bottom: 0; width: 1px; left: 50% }
  .horizontal { left: 0; right: 0; height: 1px; top: calc(50% + 7px) }
  @media (max-width: 760px) { .stage { padding: 28px 12px 14px } }
</style>

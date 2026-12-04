<script>
  import { createEventDispatcher, onMount } from 'svelte'
  import { releaseActiveSelection, restoreActiveSelection } from '../lib/active-selection.js'
  import { zoomAtTime, zoomTransform } from '../lib/zoom-effect.js'
  import { audioVolumeAtTime, layerAtTime } from '../lib/time.js'
  import { keyframeFromTransform, upsertKeyframe } from '../lib/keyframes.js'
  import { createIconObject } from '../lib/icon-object.js'
  import { containedImageScale, fabricObjectToLayer, layerToFabricOptions, scenePreviewOffset, textOptions } from '../lib/canvas-adapter.js'
  import { hasSourceCrop, sourceCropGeometry } from '../lib/media-crop.js'
  import { isRectangleLayer, rectangleSize } from '../lib/shape-layout.js'
  import { htmlFrameIndex, htmlPreviewExpired, loadHtmlPreview } from '../lib/html-preview-client.js'
  import { assetUrl } from '../lib/temporal.js'
  export let spec
  export let time = 0
  export let playing = false
  export let keyframeEditingId = ''
  export let selectedZoom = null
  export let scopeIds = null
  export let cropping = false
  let zoomDrag = null, posePending = false
  let previewController, lastHtmlBounds = new Map()
  let media = [], currentTime = 0, isPlaying = false, loadVersion = 0
  function unloadMedia(item) {
    item.pause()
    item.removeAttribute('src')
    item.load()
  }
  function releaseMedia() {
    previewController?.abort()
    for (const item of media) unloadMedia(item)
    media = []
  }

  function removeObject(object) {
    canvas.remove(object)
    const item = object.mediaElement || object.htmlPreview?.video
    if (item) {
      media = media.filter(element => element !== item)
      unloadMedia(item)
    }
    object.htmlPreview?.frames.clear()
    object.dispose()
  }
  let host, element, canvas, fabric, resizeObserver, loading = true, loadError = '', disposed = false, initializing = false, guides = [], lastHostWidth = 0, lastHostHeight = 0, rebuilding = false
  const dispatch = createEventDispatcher()

  onMount(() => {
    currentTime = time
    isPlaying = playing
    initialize()
    return () => { disposed = true; loadVersion++; releaseMedia(); window.removeEventListener('keydown', keyboard); resizeObserver?.disconnect(); disposeCanvas() }
  })

  function disposeCanvas() {
    canvas?.upperCanvasEl?.removeEventListener('pointerdown', shiftCrop, true)
    canvas?.dispose()
  }

  function fail(error) {
    resizeObserver?.disconnect(); resizeObserver = null
    window.removeEventListener('keydown', keyboard)
    releaseMedia()
    disposeCanvas(); canvas = null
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
      canvas.upperCanvasEl.addEventListener('pointerdown', shiftCrop, { capture: true })
      canvas.on('mouse:down', event => { if (!selectedZoom || isPlaying || currentTime < selectedZoom.start || currentTime >= selectedZoom.start + selectedZoom.duration) return; const e=event.e; zoomDrag={x:e.clientX,y:e.clientY,pose:zoomAtTime([{...selectedZoom,enter:0,exit:0}],currentTime)} })
      canvas.on('mouse:move', event => { if (!zoomDrag || !selectedZoom) return; const e=event.e, z=zoomDrag.pose.zoom; dispatch('zoompan',{x:zoomDrag.pose.x-(e.clientX-zoomDrag.x)/(canvas.width*z),y:zoomDrag.pose.y-(e.clientY-zoomDrag.y)/(canvas.height*z)}) })
      canvas.on('mouse:up', () => {
        guides = []
        if (zoomDrag) { zoomDrag = null; dispatch('zoomcommit') }
        queueMicrotask(() => { if (!disposed && posePending) setTime(currentTime, isPlaying) })
      })
      canvas.on('selection:created', selected)
      canvas.on('selection:updated', selected)
      canvas.on('selection:cleared', () => { if(!rebuilding)dispatch('select', { layer: null }) })
      canvas.on('object:modified', event => {
        // Fabric finishes its transform after firing this event. Releasing an
        // ActiveSelection inside the handler would finalize it recursively.
        if (event.target?.type === 'activeselection') {
          queueMicrotask(() => { if (!disposed && canvas?.getActiveObject() === event.target) changed(event) })
        } else changed(event)
      })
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
    if (!canvas || !host || canvas._currentTransform || canvas.getActiveObject()?.isEditing) return
    if (host.clientWidth !== lastHostWidth || host.clientHeight !== lastHostHeight) void reload()
  }

  function shiftCrop(event) {
    if (event.button !== 0 || !event.shiftKey || event.ctrlKey || event.metaKey || event.altKey || cropping || selectedZoom) return
    const target = canvas.findTarget(event).target
    const { id, type } = target?.data || {}
    if (!id || (type !== 'video' && type !== 'image')) return
    event.preventDefault()
    event.stopImmediatePropagation()
    dispatch('cropsource', id)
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
    image.set({ left: width / 2, top: height / 2, originX: 'center', originY: 'center', scaleX: width / Math.max(1, image.width), scaleY: height / Math.max(1, image.height), opacity: 1, angle: 0, perPixelTargetFind: true, data: { ...layerToFabricOptions(layer, width, height).data, compositionPreview: true, compositionLayer: layer, previewTime: currentTime, previewRequest: 0 } })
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
      const zoom = object.zoomCompensation?.[0] || 1
      object.set({ scaleX: canvas.width / Math.max(1, frame.width) / zoom, scaleY: canvas.height / Math.max(1, frame.height) / zoom })
      object.setCoords()
      canvas.requestRenderAll()
    } catch (error) {
      if (object.data?.previewRequest === request) dispatch('error', { message: error.message })
    }
  }

  async function sceneFrame(layer, time) {
    const response = await fetch('/creative-canvas/api/motion-preview', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ document: spec.document, scene: layer.scene, crop: true, time: Math.max(0, time - (layer.timing?.start || 0)) * (layer.playbackRate || 1) + (layer.timing?.offset || 0) }) })
    const result = await response.json()
    if (!response.ok || !result.success || typeof result.preview !== 'string') throw new Error(result.error || 'Scene preview unavailable')
    if (result.warnings?.length && layer.id === canvas?.getActiveObject()?.data?.id) {
      dispatch('error', {message:result.warnings.join(' · ')})
    }
    return result
  }

  function paintHtmlPlaceholder(surface, message) {
    const context = surface.getContext('2d')
    const { width, height } = surface
    const theme = getComputedStyle(host)
    context.fillStyle = theme.getPropertyValue('--tk-surface-2').trim() || 'Canvas'
    context.fillRect(0, 0, width, height)
    context.fillStyle = theme.getPropertyValue('--tk-text').trim() || 'CanvasText'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.font = `600 ${Math.max(10, Math.min(22, height * .23, width * .09))}px system-ui`
    context.fillText(message, width / 2, height / 2, Math.max(1, width - 6))
  }

  function htmlObject(layer, width, height) {
    const bounds = lastHtmlBounds.get(layer.id)
    const surface = document.createElement('canvas')
    surface.width = Math.max(1, Math.round(width * (bounds?.width || 1)))
    surface.height = Math.max(1, Math.round(height * (bounds?.height || 1)))
    paintHtmlPlaceholder(surface, 'Rendering HTML…')
    const options = layerToFabricOptions(layer, width, height)
    return new fabric.FabricImage(surface, {
      originX: 'center', originY: 'center', objectCaching: false,
      data: { ...options.data, scenePreview: true, sceneLayer: layer, sceneBounds: bounds },
    })
  }

  async function prepareHtmlObject(object, layer, signal) {
    try {
      const timing = layer.timing
      const offset = timing?.offset || 0
      const remaining = Math.max(0, spec.document.duration - (timing?.start || 0))
      const duration = Math.min(timing?.duration ?? remaining, remaining)
      const length = offset + duration * (layer.playbackRate || 1)
      const preview = await loadHtmlPreview(spec.document, layer.scene, length, signal, offset)
      if (signal.aborted || !canvas?.contains(object)) return
      lastHtmlBounds.set(layer.id, preview.bounds)
      const surface = document.createElement('canvas')
      surface.width = preview.width
      surface.height = preview.height
      paintHtmlPlaceholder(surface, 'Rendering HTML…')
      const video = document.createElement('video')
      video.muted = true
      video.playsInline = true
      video.preload = 'metadata'
      video.src = preview.videoUrl
      media.push(video)
      object.htmlPreview = { ...preview, video, surface, frames: new Map(), requested: null, painted: null, videoFailed: false }
      video.onerror = () => {
        if (signal.aborted || object.htmlPreview?.video !== video) return
        object.htmlPreview.videoFailed = true
        setTime(currentTime, isPlaying)
      }
      object.pendingSceneFrame = { element: surface, bounds: preview.bounds }
      if (preview.warnings.length) dispatch('error', { message: preview.warnings.join(' · ') })
      setTime(currentTime, isPlaying)
    } catch (error) {
      if (signal.aborted || !canvas?.contains(object)) return
      paintHtmlPlaceholder(object.getElement(), 'HTML render failed')
      canvas.requestRenderAll()
      dispatch('error', { message: error.message })
    }
  }

  function cachedHtmlFrame(preview, index, priority = 'high') {
    if (!preview.frames.has(index)) {
      const image = new Image()
      image.fetchPriority = priority
      const load = new Promise((resolve, reject) => {
        image.onload = () => resolve(image)
        image.onerror = () => reject(new Error('HTML preview frame unavailable.'))
      })
      image.src = `${preview.url}/${index}`
      preview.frames.set(index, load)
      if (preview.frames.size > 3) preview.frames.delete(preview.frames.keys().next().value)
    }
    return preview.frames.get(index)
  }

  const rejectedMediaRates = new WeakMap()
  function setMediaRate(element, rate) {
    if (element.playbackRate === rate) return true
    if (rejectedMediaRates.get(element) === rate) return false
    try {
      element.playbackRate = rate
      if (element.playbackRate === rate) return true
    } catch {
      // Some browsers reject rates outside their native playback range.
    }
    rejectedMediaRates.set(element, rate)
    return false
  }

  function updateHtmlPreview(object, layer, evaluated, playing) {
    const preview = object.htmlPreview
    if (!preview) {
      if (evaluated.visible && !object.htmlPreviewStarted) {
        object.htmlPreviewStarted = true
        void prepareHtmlObject(object, layer, previewController.signal)
      }
      return
    }
    const { video, surface } = preview
    if (!evaluated.visible) {
      if (!video.paused || preview.starting) video.pause()
      preview.requested = null
      preview.frames.clear()
      return
    }
    const context = surface.getContext('2d')
    const frame = htmlFrameIndex(preview, evaluated.mediaTime)
    const paint = source => {
      context.clearRect(0, 0, surface.width, surface.height)
      context.drawImage(source, 0, 0, surface.width, surface.height)
      canvas?.requestRenderAll()
    }
    if (playing && !preview.videoFailed && setMediaRate(video, layer.playbackRate || 1)) {
      const target = Math.max(0, Math.min(evaluated.mediaTime - preview.startFrame / preview.fps, (preview.count - 1) / preview.fps))
      if (video.readyState >= 1) {
        if (Math.abs(video.currentTime - target) > .15 && !video.seeking) video.currentTime = target
        if (video.paused && !video.ended && !preview.starting) {
          preview.starting = true
          void video.play().catch(() => { preview.videoFailed = true }).finally(() => { preview.starting = false })
        }
      }
      if (video.readyState >= 2 && !video.seeking) {
        preview.requested = null
        preview.painted = null
        paint(video)
        return
      }
    } else if (!video.paused || preview.starting) video.pause()
    if (preview.requested === frame) return
    preview.requested = frame
    void cachedHtmlFrame(preview, frame).then(image => {
      if (preview.requested !== frame || !canvas?.contains(object)) return
      if (preview.painted !== frame) { paint(image); preview.painted = frame }
      if (!playing) {
        for (const next of [frame + 1, frame - 1]) {
          if (next >= 0 && next < preview.count) void cachedHtmlFrame(preview, next, 'low').catch(() => {})
        }
      }
    }).catch(async error => {
      if (preview.requested !== frame || !canvas?.contains(object)) return
      const signal = previewController.signal
      const expired = await htmlPreviewExpired(preview, signal)
      if (signal.aborted || object.htmlPreview !== preview || !canvas?.contains(object)) return
      if (expired) {
        object.htmlPreview = null
        video.pause()
        video.removeAttribute('src')
        video.load()
        media = media.filter(item => item !== video)
        paintHtmlPlaceholder(surface, 'Rendering HTML…')
        canvas.requestRenderAll()
        void prepareHtmlObject(object, layer, signal)
        return
      }
      if (preview.requested !== frame) return
      paintHtmlPlaceholder(surface, 'HTML preview unavailable')
      canvas.requestRenderAll()
      dispatch('error', { message: error.message })
    })
  }

  async function sceneObject(layer, width, height) {
    let frame
    try { frame = await sceneFrame(layer, currentTime) }
    catch (error) {
      dispatch('error', { message: error.message })
      frame = { preview: svgUrl(unavailableCompositionSvg('HTML preview unavailable')) }
    }
    const image = await fabric.FabricImage.fromURL(frame.preview)
    image.set({ left: width / 2, top: height / 2, originX: 'center', originY: 'center', perPixelTargetFind: true, data: { ...layerToFabricOptions(layer, width, height).data, scenePreview: true, sceneLayer: layer, sceneBounds: frame.bounds, previewTime: currentTime } })
    return image
  }

  async function refreshScenePreview(object, layer, time) {
    const fps = Math.min(layer.scene.engine === 'web-html' ? 24 : 12, spec.document.fps || 30)
    const previewTime = isPlaying ? Math.round(time * fps) / fps : time
    if (object.data.previewTime === previewTime || object.data.previewBusy) return
    object.data.previewTime = previewTime
    object.data.previewBusy = true
    try {
      const frame = await sceneFrame(layer, previewTime)
      const image = await fabric.FabricImage.fromURL(frame.preview)
      if (!disposed && canvas?.contains(object)) {
        object.pendingSceneFrame = { element: image.getElement(), bounds: frame.bounds }
      }
    } catch (error) {
      if (!disposed && canvas?.contains(object)) dispatch('error', { message: error.message })
    } finally {
      object.data.previewBusy = false
      if (!disposed && canvas?.contains(object)) setTime(currentTime, isPlaying)
    }
  }

  const iconRequests = new Map()
  function loadIcon(id) {
    if (!iconRequests.has(id)) {
      const request = fetch(`/creative-canvas/api/icon?id=${encodeURIComponent(id)}`).then(response => {
        if (!response.ok) throw new Error('Icon unavailable')
        return response.json()
      }).catch(error => {
        iconRequests.delete(id)
        throw error
      })
      iconRequests.set(id, request)
    }
    return iconRequests.get(id)
  }

  async function objectFromLayer(layer, width, height, signal) {
    const options = layerToFabricOptions(layer, width, height)
    if (layer.type === 'composition' || layer.type === 'model3d') return compositionObject(layer, width, height)
    if (layer.type === 'scene') return layer.scene?.type === 'html' ? htmlObject(layer, width, height) : sceneObject(layer, width, height)
    if (layer.type === 'audio') {
      const element = document.createElement('audio')
      const object = new fabric.Rect({ ...options, visible: false })
      object.mediaElement = element
      element.preload = 'auto'
      element.onloadedmetadata = () => {
        if (canvas?.contains(object)) setTime(currentTime, isPlaying)
      }
      element.onerror = () => {
        if (media.includes(element)) dispatch('error', { message: `Could not load audio: ${layer.value || layer.id}` })
      }
      media.push(element)
      // An audio track has no frame to paint. Keep rebuilding the canvas
      // while the browser loads its media independently.
      element.src = layer.src || assetUrl(layer.assetId)
      return object
    }
    if (layer.type === 'video') {
      const element = document.createElement('video')
      element.src = layer.src || assetUrl(layer.assetId); element.preload = 'auto'; element.playsInline = true
      element.muted = layer.muted === true; element.volume = layer.volume ?? 1
      element.onseeked = () => canvas?.requestRenderAll()
      media.push(element)
      await new Promise((resolve, reject) => {
        const finish = error => {
          clearTimeout(timer)
          signal?.removeEventListener('abort', abort)
          element.onloadeddata = null
          element.onerror = null
          if (error) reject(error)
          else resolve()
        }
        const abort = () => finish(signal.reason)
        const timer = setTimeout(() => finish(new Error('Timed out loading media')), 15000)
        element.onloadeddata = () => finish()
        element.onerror = () => finish(new Error('Invalid media or unsupported format'))
        if (signal?.aborted) abort()
        else signal?.addEventListener('abort', abort, { once: true })
      })
      // Fabric crops using element.width/height, not videoWidth/videoHeight.
      // Detached video elements default to 0 × 0 and otherwise draw no pixels.
      element.width = element.videoWidth
      element.height = element.videoHeight
      const geometry = sourceCropGeometry(layer, width, height, element.videoWidth, element.videoHeight)
      const object = new fabric.FabricImage(element, {...options, objectCaching:false})
      applyMediaCrop(object, geometry)
      // WebViews podem disparar loadeddata antes de ter um frame desenhável.
      // Solicitar o primeiro frame torna a prévia visível sem exigir Play.
      if (typeof element.requestVideoFrameCallback === 'function') element.requestVideoFrameCallback(() => canvas?.requestRenderAll())
      else setTimeout(() => canvas?.requestRenderAll(), 0)
      object.mediaElement = element
      return object
    }
    if (layer.type === 'text') {
      const scale = Number(layer.scale) || .22
      return new fabric.Textbox(layer.value ?? 'Your text', { ...options, ...textOptions(layer, width, height, spec.document.width), editable: true })
    }
    if (layer.type === 'image' && layer.src) {
      try {
        const image = await fabric.FabricImage.fromURL(layer.src, { crossOrigin: 'anonymous', signal })
        if (hasSourceCrop(layer.crop)) {
          const geometry = sourceCropGeometry(layer, width, height, image.width, image.height)
          image.set({ ...options, data: { ...options.data, fit: layer.fit, width: layer.width, height: layer.height } })
          applyMediaCrop(image, geometry)
        } else if (layer.fit === 'contain') {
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
        return await createIconObject(fabric, await loadIcon(layer.icon), layer, width, height)
      } catch (error) {
        throw new Error(`Could not load icon ${layer.icon}: ${error.message}`)
      }
    }
    if (layer.shape === 'circle') return new fabric.Circle({ ...options, radius: Math.min(options.width, options.height) / 2, width: undefined, height: undefined })
    return new fabric.Rect(options)
  }

  function applyMediaCrop(object, { rect, x, y, scale }) {
    // Fabric stores left and top at the specified origin. Keep that origin at
    // the authored position of the reference window even if one edge moves.
    object.set({
      width: rect.width, height: rect.height, cropX: rect.x, cropY: rect.y,
      originX: -x / (rect.width * scale), originY: -y / (rect.height * scale),
    })
    object.scale(scale)
  }

  async function load() {
    if (!canvas || !host) return
    const page = spec.pages?.[0]
    if (!page) return dispatch('error', { message: 'The project has no valid page.' })
    const version = ++loadVersion
    releaseMedia()
    previewController = new AbortController()
    const { signal } = previewController
    const size = dimensions(), activeIds = canvas.getActiveObjects().map(object => object.data?.id)
    lastHostWidth = host.clientWidth
    lastHostHeight = host.clientHeight
    canvas.setDimensions(size)
    const background = page.canvas?.background || { type: 'solid', color: '#ffffff' }
    rebuilding = true
    const previousObjects = canvas.getObjects()
    canvas.clear()
    for (const object of previousObjects) object.dispose()
    canvas.backgroundColor = background.type === 'transparent' ? 'transparent' : background.color
    for (const layer of page.layers || []) {
      let object
      try { object = await objectFromLayer(layer, size.width, size.height, signal) }
      catch (error) { if (signal.aborted) return; throw error }
      if (version !== loadVersion || disposed) {
        object.dispose()
        return
      }
      canvas.add(object)
    }
    setTime(currentTime, isPlaying); if (activeIds.length) restoreActiveSelection(canvas, fabric, activeIds); rebuilding = false; canvas.requestRenderAll(); loading = false; guides = []
  }

  function selected() { if(rebuilding)return;const objects=canvas.getActiveObjects();const ids=objects.map(object=>object.data?.id).filter(Boolean); const object=objects.length===1?objects[0]:null;dispatch('select', { layer: object ? fabricObjectToLayer(object, canvas.width, canvas.height, spec.document.width) : null, ids }) }
  function changed(event) {
    const target=event?.target || canvas.getActiveObject()
    if (target?.type === 'activeselection') {
      const objects = target.getObjects()
      const ids = objects.map(object => object.data?.id).filter(Boolean)
      rebuilding = true
      try {
        canvas.discardActiveObject()
        changed({ targets: new Set(objects) })
        restoreActiveSelection(canvas, fabric, ids)
      } finally { rebuilding = false }
      selected()
      canvas.requestRenderAll()
      return
    }
    const targets=event?.targets
    const explicit=event?.changes || {}
    let keyframed=false
    const objects=canvas.getObjects().map(object=>{
      const base=spec.pages[0].layers.find(item=>item.id===object.data?.id)
      if(base && object!==target && !targets?.has(object))return base
      const layer=fabricObjectToLayer(object,canvas.width,canvas.height,spec.document.width)
      if(base && object.timePose && !object.data?.compositionPreview){
        layer.x-=object.timePose.x
        layer.y-=object.timePose.y
        layer.rotation-=object.timePose.rotation
        layer.scale/=object.timePose.scale||1
        layer.opacity=explicit.opacity === undefined ? base.opacity : Number(explicit.opacity)
        if(layer.type==='text'){
          layer.fontSize/=object.timePose.scale||1
          layer.textWidth/=object.timePose.scale||1
        }
        if(base.keyframes?.length){
          const dx=layer.x-base.x, dy=layer.y-base.y, rotation=layer.rotation-base.rotation
          const scale=layer.scale/(base.scale||1)
          const opacityChanged=explicit.opacity !== undefined
          const changedPose=Math.abs(dx)>1e-6||Math.abs(dy)>1e-6||Math.abs(rotation)>1e-6||Math.abs(scale-1)>1e-6||opacityChanged
          const start=base.timing?.start||0
          const end=Math.min(spec.document.duration,start+(base.timing?.duration??spec.document.duration-start))
          if(keyframeEditingId===base.id && currentTime>=start && currentTime<end && changedPose){
            try{
              const frame=keyframeFromTransform(base,layer,currentTime,spec.document.duration,explicit.opacity)
              layer.keyframes=upsertKeyframe(base,frame)
              layer.x=base.x;layer.y=base.y;layer.rotation=base.rotation;layer.scale=base.scale;layer.opacity=base.opacity
              if (isRectangleLayer(layer)) { layer.width = base.width; layer.height = base.height }
              keyframed=true
            }catch(error){
              dispatch('error',{message:error.message})
              keyframed=true
              return base
            }
          }else if(keyframeEditingId!==base.id){
            layer.keyframes=base.keyframes.map(frame=>({...frame,x:frame.x+dx,y:frame.y+dy,rotation:frame.rotation+rotation,scale:frame.scale*scale}))
          }
        }
        const poseScale = (object.zoomCompensation?.[0] || 1) / (object.timePose.scale || 1)
        object.basePose = {scaleX:object.scaleX * poseScale, scaleY:object.scaleY * poseScale}
      }
      if(base && (object.data?.compositionPreview || object.data?.scenePreview) && base.keyframes?.length && keyframeEditingId===base.id){
        const start=base.timing?.start||0
        const end=Math.min(spec.document.duration,start+(base.timing?.duration??spec.document.duration-start))
        if(currentTime>=start && currentTime<end){
          try{
            const frame=keyframeFromTransform(base,layer,currentTime,spec.document.duration,explicit.opacity)
            if(frame){
              layer.keyframes=upsertKeyframe(base,frame)
              layer.x=base.x;layer.y=base.y;layer.rotation=base.rotation;layer.scale=base.scale;layer.opacity=base.opacity
              keyframed=true
            }
          }catch(error){dispatch('error',{message:error.message});keyframed=true;return base}
        }
      }
      syncRectangle(object, layer)
      return layer
    })
    dispatch('change',{layers:objects,keyframed,removedIds:event?.removedIds || []})
    selected()
  }
  function syncRectangle(object, layer) {
    const size = rectangleSize(layer, canvas.width, canvas.height)
    if (!size) return
    const scale = (object.timePose?.scale || 1) / (object.zoomCompensation?.[0] || 1)
    const radius = layer.radius * Math.min(size.width, size.height)
    // Bake an edge drag into the rectangle dimensions so later canvas reloads
    // and timeline transforms use the same proportions and corner radius.
    object.set({ ...size, rx: radius, ry: radius, scaleX: scale, scaleY: scale })
    object.data = { ...object.data, width: layer.width, height: layer.height, scale: layer.scale }
    object.basePose = { scaleX: 1, scaleY: 1 }
    object.setCoords()
  }
  export function isEditingText() { return !!canvas?.getActiveObject()?.isEditing }
  export function videoDimensions(id) {
    const source = canvas?.getObjects().find(object => object.data?.id === id)?.mediaElement
    return source?.videoWidth && { width: source.videoWidth, height: source.videoHeight }
  }
  export function sourceDimensions(id) {
    const element = canvas?.getObjects().find(object => object.data?.id === id)?.getElement?.()
    const width = element?.videoWidth || element?.naturalWidth
    const height = element?.videoHeight || element?.naturalHeight
    if (width && height) return { width, height }
  }
  export async function captureCropSource(id) {
    const element = canvas?.getObjects().find(object => object.data?.id === id)?.getElement?.()
    const dimensions = sourceDimensions(id)
    if (!element || !dimensions) return null
    if (element.seeking) {
      await new Promise(resolve => {
        const finish = () => {
          clearTimeout(timer)
          element.removeEventListener('seeked', finish)
          resolve()
        }
        const timer = setTimeout(finish, 1500)
        element.addEventListener('seeked', finish, { once: true })
      })
    }
    if (element.seeking || (element.tagName === 'VIDEO' && element.readyState < 2)) return null
    const { width, height } = dimensions
    const ratio = Math.min(1, 1280 / Math.max(width, height))
    const snapshot = document.createElement('canvas')
    snapshot.width = Math.max(1, Math.round(width * ratio))
    snapshot.height = Math.max(1, Math.round(height * ratio))
    const context = snapshot.getContext('2d')
    if (!context) return null
    context.drawImage(element, 0, 0, snapshot.width, snapshot.height)
    return { width, height, src: snapshot.toDataURL() }
  }
  export function clearSelection() {
    if (!canvas) return
    canvas.discardActiveObject()
    canvas.requestRenderAll()
  }
  export async function reload() { try { await load() } catch(error){ dispatch('error', {message:error.message}) } }
  function updateZoomCompensation(object, transform) {
    const previous = object.zoomCompensation
    if (previous) {
      const [zoom, , , , x, y] = previous
      object.set({left:object.left * zoom + x, top:object.top * zoom + y,
        scaleX:object.scaleX * zoom, scaleY:object.scaleY * zoom})
    }
    object.zoomCompensation = transform
    if (transform) {
      const [zoom, , , , x, y] = transform
      object.set({left:(object.left - x) / zoom, top:(object.top - y) / zoom,
        scaleX:object.scaleX / zoom, scaleY:object.scaleY / zoom})
    }
  }

  export function setTime(time, playing=false){
    currentTime=time; isPlaying=playing
    if (!canvas) return
    posePending = !!canvas._currentTransform
    if (posePending) return
    // Fabric stores members of an ActiveSelection in the selection's local
    // coordinates. Restore scene coordinates before applying timeline poses.
    const wasRebuilding=rebuilding
    if(canvas.getActiveObject()?.type==='activeselection')rebuilding=true
    const selectionIds=releaseActiveSelection(canvas)
    const framing = selectedZoom && !playing && time >= selectedZoom.start && time < selectedZoom.start + selectedZoom.duration
    const camera = zoomAtTime(framing ? [{...selectedZoom,enter:0,exit:0}] : spec.zoomEffects, time)
    const viewport = zoomTransform(camera, canvas.width, canvas.height)
    for(const object of canvas.getObjects()){
      const layer=spec.pages[0].layers.find(item=>item.id===object.data?.id); if(!layer)continue
      updateZoomCompensation(object, null)
      const compensation = layer.ignoreZoom && camera.zoom !== 1 ? viewport : null
      const evaluated=layerAtTime(layer,time,spec.document.duration||0)
      if(scopeIds && !scopeIds.includes(layer.id))evaluated.visible=false
      if (object.data?.compositionPreview) {
        object.set({ visible: evaluated.visible, selectable: !playing, evented: !playing })
        updateZoomCompensation(object, compensation)
        object.setCoords()
        if (evaluated.visible) void refreshCompositionPreview(object, layer, time)
        continue
      }
      if (object.data?.scenePreview) {
        if (object.pendingSceneFrame) {
          const { element, bounds } = object.pendingSceneFrame
          object.setElement(element)
          object.data.sceneBounds = bounds
          object.pendingSceneFrame = null
        }
        const bounds = object.data.sceneBounds
        const factor = (evaluated.scale ?? .5) / .5
        const offset = scenePreviewOffset(bounds, canvas.width, canvas.height, evaluated.rotation, factor, factor)
        const visible = evaluated.visible && bounds?.width !== 0
        object.set({
          visible, selectable: !playing, evented: !playing,
          left: evaluated.x * canvas.width + offset.x, top: evaluated.y * canvas.height + offset.y,
          angle: evaluated.rotation, opacity: evaluated.opacity,
          scaleX: canvas.width * (bounds?.width || 1) / Math.max(1, object.width) * factor,
          scaleY: canvas.height * (bounds?.height || 1) / Math.max(1, object.height) * factor,
        })
        object.timePose = { x: evaluated.x - (layer.x ?? .5), y: evaluated.y - (layer.y ?? .5), rotation: evaluated.rotation - (layer.rotation ?? 0), scale: evaluated.scale / (layer.scale || .5) }
        updateZoomCompensation(object, compensation)
        object.setCoords()
        if (layer.scene?.type === 'html') updateHtmlPreview(object, layer, evaluated, playing)
        else if (evaluated.visible) void refreshScenePreview(object, layer, time)
        continue
      }
      if(!object.basePose)object.basePose={scaleX:object.scaleX,scaleY:object.scaleY}
      const factor=evaluated.scale/(layer.scale||.5)
      object.set({visible:evaluated.visible&&layer.type!=='audio', opacity:evaluated.opacity, left:evaluated.x*canvas.width, top:evaluated.y*canvas.height, angle:evaluated.rotation, scaleX:object.basePose.scaleX*factor,scaleY:object.basePose.scaleY*factor,selectable:!playing,evented:!playing})
      object.timePose={x:evaluated.x-(layer.x??.5),y:evaluated.y-(layer.y??.5),rotation:evaluated.rotation-(layer.rotation??0),scale:factor}
      const element=object.mediaElement
      if(element && element.readyState >= element.HAVE_METADATA && !element.error){
        element.volume=audioVolumeAtTime(layer,time,spec.document.duration,element.duration); element.muted=layer.muted===true
        const nativePlayback = playing && evaluated.visible && setMediaRate(element, layer.playbackRate || 1)
        const target=Math.min(evaluated.mediaTime,Math.max(0,(element.duration||0)-.001))
        if(evaluated.visible && !element.seeking && Math.abs(element.currentTime-target) > (nativePlayback ? .2 : .001))element.currentTime=target
        if(nativePlayback){
          if(element.paused)element.play().catch(error=>{
            if(error.name !== 'AbortError' && media.includes(element))dispatch('error',{message:error.message})
          })
        }else element.pause()
      }
      updateZoomCompensation(object, compensation)
      object.setCoords()
    }
    canvas.setViewportTransform(viewport)
    if(!selectedZoom)restoreActiveSelection(canvas,fabric,selectionIds)
    rebuilding=wasRebuilding
    canvas.skipTargetFind=!!selectedZoom; canvas.selection=!selectedZoom
    canvas.defaultCursor=selectedZoom?'grab':'default'
    canvas.requestRenderAll()
  }
  $: if (canvas && spec && scopeIds !== undefined && selectedZoom !== undefined) setTime(time, playing)
  export async function addText() { if(!canvas)return;const layer={id:crypto.randomUUID(),type:'text',value:'Your text',color:'#1a1a1a',font:'Ubuntu',weight:700,scale:.22,x:.5,y:.5,rotation:0,opacity:1,stroke:{width:0,color:'#111111'}}; const object=await objectFromLayer(layer,canvas.width,canvas.height);canvas.add(object);canvas.setActiveObject(object);object.enterEditing();object.selectAll();canvas.requestRenderAll();changed() }
  export async function addShape(shape='rounded-square') { if(!canvas)return;const layer={id:crypto.randomUUID(),type:'shape',shape,radius:shape==='rounded-square'?.22:0,color:'#1a1a1a',scale:.28,x:.5,y:.5,rotation:0,opacity:1,stroke:{width:0,color:'#111111'}};const object=await objectFromLayer(layer,canvas.width,canvas.height);canvas.add(object);canvas.setActiveObject(object);canvas.requestRenderAll();changed() }
  export async function addImage(src) { if(!canvas||!src)return;const layer={id:crypto.randomUUID(),type:'image',src,color:'#ffffff',scale:.5,x:.5,y:.5,rotation:0,opacity:1,stroke:{width:0,color:'#111111'}};const object=await objectFromLayer(layer,canvas.width,canvas.height);canvas.add(object);canvas.setActiveObject(object);canvas.requestRenderAll();changed() }
  export function removeSelected(){const active=canvas?.getActiveObjects()||[];const removedIds=active.map(object=>object.data?.id);canvas.discardActiveObject();active.forEach(removeObject);canvas.requestRenderAll();changed({removedIds})}
  export function duplicateSelected(){const object=canvas?.getActiveObject();if(!object)return;object.clone().then(copy=>{copy.set({left:object.left+16,top:object.top+16,data:{...object.data,id:crypto.randomUUID()}});copy.zoomCompensation=object.zoomCompensation;canvas.add(copy);canvas.setActiveObject(copy);canvas.requestRenderAll();changed()})}
  export function updateSelected(values){const object=canvas?.getActiveObject();if(!object)return;if(values.color){object.set('fill',values.color);object.getObjects?.().forEach(child=>child.set('fill',values.color))}if(values.strokeColor!==undefined)object.set('stroke',values.strokeColor);if(values.strokeWidth!==undefined)object.set('strokeWidth',Number(values.strokeWidth)*Math.min(canvas.width,canvas.height));if(values.opacity!==undefined)object.set('opacity',Number(values.opacity));if(values.rotation!==undefined)object.set('angle',Number(values.rotation));if(values.value!==undefined&&object.type==='textbox')object.set('text',values.value);if(values.font!==undefined&&object.type==='textbox')object.set('fontFamily',values.font);if(values.weight!==undefined&&object.type==='textbox')object.set('fontWeight',Number(values.weight));if(values.scale!==undefined){const scale=Math.max(.04,Number(values.scale));object.data={...object.data,scale};if(object.type==='textbox')object.set('fontSize',Math.max(14,Math.min(canvas.width,canvas.height)*scale*.28));else if(object.data?.fit==='contain')object.scale(containedImageScale(object.data,canvas.width,canvas.height,object.width,object.height)*scale/(object.zoomCompensation?.[0]||1));else object.scaleToWidth(canvas.width*scale/(object.zoomCompensation?.[0]||1))}if(object.type==='textbox'){if(values.textAlign!==undefined)object.set('textAlign',values.textAlign==='justify'?'justify-left':values.textAlign);if(values.fontSize!==undefined)object.set('fontSize',Number(values.fontSize)*canvas.width/spec.document.width);if(values.textWidth!==undefined)object.set('width',Number(values.textWidth)*canvas.width);if(values.lineHeight!==undefined)object.set('lineHeight',Number(values.lineHeight));if(values.letterSpacing!==undefined)object.set('charSpacing',Number(values.letterSpacing)*1000);object.setCoords()}if(values.radius!==undefined&&object.type==='rect'){object.data={...object.data,radius:Number(values.radius)};object.set('rx',Number(values.radius)*Math.min(object.getScaledWidth(),object.getScaledHeight()));object.set('ry',object.rx)}canvas.requestRenderAll();changed({target:object,changes:values})}
  export function align(mode){const object=canvas?.getActiveObject();if(!object)return;const compensation = object.zoomCompensation
    updateZoomCompensation(object, null)
    const w=object.getScaledWidth(),h=object.getScaledHeight();if(mode==='left')object.set('left',w/2);if(mode==='center')object.set('left',canvas.width/2);if(mode==='right')object.set('left',canvas.width-w/2);if(mode==='top')object.set('top',h/2);if(mode==='middle')object.set('top',canvas.height/2);if(mode==='bottom')object.set('top',canvas.height-h/2)
    updateZoomCompensation(object, compensation)
    object.setCoords();canvas.requestRenderAll();changed()}
  export function arrangeLayers(ids, mode, gap) {
    if (!canvas || isPlaying || canvas._currentTransform) return
    const objects = canvas.getObjects().filter(object => ids.includes(object.data?.id) && object.visible)
    if (objects.length < 2) return
    const horizontal = ['left', 'center', 'right', 'space-x'].includes(mode)
    const position = horizontal ? 'left' : 'top'
    const size = horizontal ? 'width' : 'height'
    rebuilding = true
    try {
      canvas.discardActiveObject()
      const entries = objects.map(object => ({ object, bounds: object.getBoundingRect() }))
      const first = Math.min(...entries.map(({ bounds }) => bounds[position]))
      const last = Math.max(...entries.map(({ bounds }) => bounds[position] + bounds[size]))
      const move = ({ object, bounds }, to) => {
        object.set(position, object[position] + to - bounds[position])
        object.setCoords()
      }
      if (mode === 'space-x' || mode === 'space-y') {
        entries.sort((a, b) => a.bounds[position] - b.bounds[position])
        const spacing = Math.max(0, Number(gap) || 0) * canvas.width / spec.document.width
        let next = first
        for (const entry of entries) {
          move(entry, next)
          next += entry.bounds[size] + spacing
        }
      } else {
        for (const entry of entries) {
          const length = entry.bounds[size]
          const to = ['left', 'top'].includes(mode) ? first
            : ['right', 'bottom'].includes(mode) ? last - length
            : (first + last - length) / 2
          move(entry, to)
        }
      }
      changed({ targets: new Set(objects) })
      restoreActiveSelection(canvas, fabric, objects.map(object => object.data.id))
    } finally { rebuilding = false }
    selected()
    canvas.requestRenderAll()
  }

  function snap(event){const object=event.target;if(!object)return;const [zoom, , , , x, y] = object.zoomCompensation || [1,0,0,1,0,0]; const centerX=(canvas.width/2-x)/zoom,centerY=(canvas.height/2-y)/zoom;const threshold=7/zoom;guides=[];if(Math.abs(object.left-centerX)<threshold){object.set('left',centerX);guides=[...guides,'v']}if(Math.abs(object.top-centerY)<threshold){object.set('top',centerY);guides=[...guides,'h']}canvas.requestRenderAll()}
  export function selectLayers(ids, announce = true) {
    if (!canvas) return
    const wasRebuilding = rebuilding
    rebuilding = true
    try {
      canvas.discardActiveObject()
      restoreActiveSelection(canvas, fabric, ids)
      canvas.requestRenderAll()
    } finally { rebuilding = wasRebuilding }
    if (announce) selected()
  }
  export function selectLayer(id){const object=canvas?.getObjects().find(item=>item.data?.id===id);if(!object||!object.visible)return;canvas.setActiveObject(object);canvas.requestRenderAll();selected()}
  export function removeLayer(id){const object=canvas?.getObjects().find(item=>item.data?.id===id);if(!object)return;canvas.discardActiveObject();removeObject(object);canvas.requestRenderAll();changed({removedIds:[id]})}
  export function moveLayer(id, direction){const object=canvas?.getObjects().find(item=>item.data?.id===id);if(!object)return;if(direction==='up')canvas.bringObjectForward(object);else canvas.sendObjectBackwards(object);canvas.setActiveObject(object);canvas.requestRenderAll();changed()}
  export function toDataURL(){return canvas?.toDataURL({format:'png',multiplier:Math.min(1,480/canvas.width)})||''}
  function keyboard(event){if(isPlaying||cropping)return;if(event.defaultPrevented||event.target?.closest?.('input,textarea,select,button,[contenteditable=true]')||canvas?.getActiveObject()?.isEditing)return;if(event.key==='Delete'||event.key==='Backspace'){event.preventDefault();removeSelected()}if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)){const object=canvas?.getActiveObject();if(!object)return;event.preventDefault();const n=(event.shiftKey?10:1)/(object.zoomCompensation?.[0]||1);object.set({left:object.left+(event.key==='ArrowRight'?n:event.key==='ArrowLeft'?-n:0),top:object.top+(event.key==='ArrowDown'?n:event.key==='ArrowUp'?-n:0)});object.setCoords();canvas.requestRenderAll();changed()}}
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

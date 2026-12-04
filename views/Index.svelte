<script>
  import { groupCaptions } from '../../canvas-generator/lib/project.js'
  import { projectSnapshot, restoreProjectSnapshot } from '../lib/project-snapshot.js'
  import { onMount, tick } from 'svelte'
  import { loadHtmlPreview } from '../lib/html-preview-client.js'
  import { splitLayer } from '../lib/time.js'
  import CanvasStage from './CanvasStage.svelte'
  import SourceCrop from './SourceCrop.svelte'
  import LayerEditor from './LayerEditor.svelte'
  import { LAYER_EDITOR_PROTOCOL } from '../lib/layer-editor-contract.js'
  import Timeline from './Timeline.svelte'
  import { reorderTracks } from '../lib/track-order.js'
  import ExportHistory from './ExportHistory.svelte'
  import { zoomAtTime } from '../lib/zoom-effect.js'
  import LayerTiming from './LayerTiming.svelte'
  import { retimeLayer, speedLayer } from '../lib/playback-speed.js'
  import { keyframeAt, upsertKeyframe } from '../lib/keyframes.js'
  import { layerAtTime } from '../lib/time.js'
  import { modelPoseAt } from '../lib/model3d.js'
  import ColorPicker from './ColorPicker.svelte'
  import { parseSpec } from '../lib/protocol.js'
  import { CROP_OPPOSITE, hasSourceCrop, MAX_CROP, normalizeCropEdges } from '../lib/media-crop.js'
  import { reconcileAiOperations } from '../lib/ai-edit.js'
  import { editLayers } from '../lib/edit.js'
  import ProjectHome from './ProjectHome.svelte'
  import NarrationForm from './NarrationForm.svelte'
  import MotionElementForm from './MotionElementForm.svelte'
  import { normalizeCreativeFormats } from '../lib/formats.js'
  import { applyBrandKit, defaultBrandKit, normalizeBrandKit } from '../lib/brand-kit.js'
  import lucide from '@iconify-json/lucide/icons.json'

  const templates=[{id:'icon',name:'Icon',description:'Apps, favicons, and profiles',width:1024,height:1024},{id:'post',name:'Square post',description:'Social media',width:1080,height:1080},{id:'portrait',name:'Portrait post',description:'Feed vertical 4:5',width:1080,height:1350},{id:'story',name:'Story / Reels',description:'Vertical 9:16 artwork',width:1080,height:1920},{id:'thumbnail',name:'Thumbnail',description:'Horizontal 16:9 cover',width:1280,height:720},{id:'custom',name:'Custom size',description:'Choose your canvas size',width:1080,height:1080}]
  const tools = [
    { id: 'add', label: 'Add', icon: 'plus', mobile: true },
    { id: 'layers', label: 'Layers', icon: 'layers', mobile: true },
    { id: 'properties', label: 'Settings', icon: 'sliders-horizontal', mobile: true },
    { id: 'ai', label: 'Edit with AI', icon: 'sparkles' },
  ]
  const exportOptions = [
    { id: 'png', label: 'PNG', description: 'High-quality image' },
    { id: 'webp', label: 'WebP', description: 'Lightweight web image' },
    { id: 'svg', label: 'SVG', description: 'Scalable vector' },
    { id: 'mp4', label: 'MP4', description: 'Widely supported video' },
    { id: 'webm', label: 'WebM', description: 'Web video' },
    { id: 'gif', label: 'GIF', description: 'Silent animation' },
    { id: 'zip', label: 'ZIP', description: 'Icon bundle' },
  ]
  const alignments = [
    { id: 'left', label: 'Align left', icon: 'align-start-vertical' },
    { id: 'center', label: 'Center horizontally', icon: 'align-center-vertical' },
    { id: 'right', label: 'Align right', icon: 'align-end-vertical' },
    { id: 'top', label: 'Align top', icon: 'align-start-horizontal' },
    { id: 'middle', label: 'Center vertically', icon: 'align-center-horizontal' },
    { id: 'bottom', label: 'Align bottom', icon: 'align-end-horizontal' },
  ]
  let widthField
  const layerIcons = { text: 'type', shape: 'square', iconify: 'shapes', image: 'image', video: 'film', audio: 'music', scene: 'code', model3d: 'box' }
  const layerLabels = { text: 'Text', shape: 'Shape', iconify: 'Icon', image: 'Image', video: 'Video', audio: 'Audio', scene: 'HTML', model3d: 'Model 3D' }
  const lucideIcon=name=>{const icon=lucide.icons[name];return icon?`<svg viewBox="0 0 ${icon.width||24} ${icon.height||24}" aria-hidden="true">${icon.body}</svg>`:''}
  const blank=(template=templates[0],width=template.width,height=template.height)=>({protocol:'thinkiac.creative-spec',version:'2.0',document:{name:`Untitled — ${template.name}`,width,height,unit:'px',duration:0,fps:30},pages:[{id:'page-1',name:'Page 1',canvas:{shape:template.id==='icon'?'rounded-square':'square',radius:template.id==='icon'?.22:0,safeArea:template.id==='story'?.08:.06,background:{type:'solid',color:'#ffffff'},border:{width:0,color:'#ffffff'},pattern:{type:'none',color:'#ffffff',opacity:.1,scale:1}},layers:[]}],metadata:{name:`Untitled — ${template.name}`,template:template.id,projectId:''}})
  let selectedZoomId='', selectedIds=[], focusedGroupId='', contextMenu=null
  let htmlAvailable = false
  let selectionGap = 16
  let htmlPreviewController, htmlRendering = false
  let htmlMode='insert', htmlCode='', htmlPrompt='', htmlChoice='', htmlDuration=5, htmlBusy=false, htmlPreview='', htmlNotice='', htmlEditingId=''
  let theme='dark',screen='home',projects=[],loading=true,spec=parseSpec(blank()),selected=null,stage,saveState='Saved',notice='',panel='add',icons=[],query='',saveTimer,history=[],future=[],mobileSheet=null,libraryOpen=false,inspectorOpen=false,viewportWidth=1024,projectMenuOpen=false,logoInput,headerActions=[],analyzingAudio=false,aiPrompt='',aiEditing=false,aiProviders=[],aiPool='',aiModel='',aiProvidersLoading=false,aiProposal=null,aiPreviewBusy=false,aiGeneration=0,exportModalOpen=false,exportPath='',exportError=''
  let generator=null,remotion=null,supoclip=null,adaStudio=null,codeCinema=null,registeredFormats=[],sources=[],sourceQuery='',sourceResults=[],sourceLoading=false,sourceAdding='',sourcePreview='',sourceNotice=''
  $: externalFormats=[...normalizeCreativeFormats(generator?.formats || {}),...normalizeCreativeFormats(remotion?.formats || {}),...normalizeCreativeFormats(supoclip?.formats || {}),...normalizeCreativeFormats(adaStudio?.formats || {}),...normalizeCreativeFormats(codeCinema?.formats || {}),...registeredFormats].filter((format,index,all)=>all.findIndex(item=>item.package===format.package&&item.id===format.id)===index)
  async function loadGenerator(){try{const response=await fetch('/canvas-generator/api/info');if(!response.ok){generator=null;return}const info=await response.json();generator=info.success&&info.id==='canvas-generator'?info:null}catch{generator=null}}
  async function loadRemotion(){try{const response=await fetch('/remotion/api/info');if(!response.ok){remotion=null;return}const info=await response.json();remotion=info.success&&info.id==='remotion'?info:null}catch{remotion=null}}
  async function loadSupoclip(){try{const response=await fetch('/supoclip/api/info');if(!response.ok){supoclip=null;return}const info=await response.json();supoclip=info.success&&info.id==='supoclip'?info:null}catch{supoclip=null}}
  async function loadAdaStudio(){try{const response=await fetch('/ada-studio/api/formats');if(!response.ok){adaStudio=null;return}const info=await response.json();adaStudio=info.success&&info.protocol==='thinkiac.creative-canvas.formats/v1'?info:null}catch{adaStudio=null}}
  async function loadCodeCinema(){try{const response=await fetch('/creative-code/api/info');if(!response.ok){codeCinema=null;return}const info=await response.json();codeCinema=info.success&&info.id==='creative-code'?info:null}catch{codeCinema=null}}
  let layerEditors = [], layerEditor = null
  async function loadLayerEditors() {
    try {
      const result = await api('/creative-canvas/api/layer-editors')
      if (result.protocol === LAYER_EDITOR_PROTOCOL) layerEditors = result.editors
    } catch { layerEditors = [] }
  }

  function openLayerEditor(editor, layer = null) {
    if (!layer && layers.length >= 100) { notice = 'This project already has 100 layers.'; return }
    stopPlayback()
    layerEditor = { editor, layer, project: spec.metadata }
  }

  async function applyLayerEditor({ detail }) {
    const { editor, layer: original, project } = layerEditor
    if (spec.metadata !== project) { layerEditor = null; return }
    const existing = original && layers.find(layer => layer.id === original.id)
    if (original && !existing) { layerEditor = null; return }
    const layer = existing || {
      id: crypto.randomUUID(), type: 'image', value: editor.label, x: .5, y: .5,
      scale: .5, width: .5, height: .5, fit: 'contain',
      timing: { start: spec.document.duration && time < spec.document.duration ? time : 0, duration: null, offset: 0 },
    }
    const updated = { ...layer, src: detail.src, extensions: { ...layer.extensions, ...detail.extensions } }
    const next = existing ? layers.map(layer => layer.id === updated.id ? updated : layer) : [...layers, updated]
    spec = { ...parseSpec({ ...spec, layers: next, pages: [{ ...page, layers: next }] }), metadata: project }
    layerEditor = null
    selected = updated
    record()
    await tick()
    await stage?.reload()
    stage?.selectLayer(updated.id)
    panel = 'layers'
    mobileSheet = null
  }
  async function loadSources(){try{const data=await api('/creative-canvas/api/sources');sources=data.success&&data.protocol==='thinkiac.creative-canvas.sources/v1'?data.sources||[]:[]}catch{sources=[]}}
  function generated(event){openProject({detail:{project:event.detail.project}});notice=(event.detail.warnings||[]).join(' ');exportFormat='mp4';void loadProjects()}
  let saveChain=Promise.resolve()
  let timeline, keyframeEditingId = ''
  let frameHoldKey='',frameHoldRequest=0,frameHoldTime=0
  let time=0,playing=false,frame=0,lastFrame=0,exporting=false,exportFormat='png',beforeProjectIds=[],afterProjectIds=[]
  $: focusedGroup=(spec.groups||[]).find(group=>group.id===focusedGroupId)||null
  $: scopeIds=focusedGroup?.layerIds||null
  $: scopedLayers=scopeIds?layers.filter(layer=>scopeIds.includes(layer.id)):layers
  $: scopeStart=focusedGroup&&scopedLayers.length?Math.min(...scopedLayers.map(layer=>layer.timing?.start||0)):0
  $: scopeEnd=focusedGroup&&scopedLayers.length?Math.min(spec.document.duration,Math.max(...scopedLayers.map(layer=>(layer.timing?.start||0)+(layer.timing?.duration??spec.document.duration-(layer.timing?.start||0))))):spec.document.duration
  $: selectedZoom=(spec.zoomEffects||[]).find(effect=>effect.id===selectedZoomId)||null
  $: page=spec.pages[0];$: canvas=page.canvas;$: layers=page.layers;$: active=selected&&layers.find(item=>item.id===selected.id)
  $: editorPose=active&&keyframeEditingId===active.id?layerAtTime({...active,animation:{}},time,spec.document.duration):active

  onMount(()=>{const setTheme=()=>{try{theme=localStorage.getItem('agent:theme')==='light'?'light':'dark'}catch{theme='dark'}};const storage=e=>e.key==='agent:theme'&&setTheme();const leave=()=>{if(spec.metadata.projectId)void persist()};const register=event=>{const action=event.detail;if(!action?.id||headerActions.some(item=>item.id===action.id))return;headerActions=[...headerActions,action].sort((a,b)=>(a.order||100)-(b.order||100))};const registerFormats=declaration=>{const formats=normalizeCreativeFormats(declaration);if(formats.length)registeredFormats=[...registeredFormats,...formats].filter((format,index,all)=>all.findIndex(item=>item.package===format.package&&item.id===format.id)===index)};const formatEvent=event=>registerFormats(event.detail);setTheme();const projectId=new URLSearchParams(window.location.search).get('project')||'';window.CreativeCanvasHeader={protocol:'thinkiac.creative-canvas.header-actions/v1',register:action=>register({detail:action})};window.CreativeCanvasFormats={protocol:'thinkiac.creative-canvas.formats/v1',register:registerFormats};window.addEventListener('creative-canvas:header-register',register);window.addEventListener('creative-canvas:format-register',formatEvent);window.addEventListener('storage',storage);window.addEventListener('pagehide',leave);void loadProjects(projectId);void loadHtmlStatus();void loadGenerator();void loadRemotion();void loadSupoclip();void loadAdaStudio();void loadCodeCinema();void loadHeaderActions();void loadSources();void loadLayerEditors();return()=>{window.removeEventListener('creative-canvas:header-register',register);window.removeEventListener('creative-canvas:format-register',formatEvent);window.removeEventListener('storage',storage);window.removeEventListener('pagehide',leave);clearTimeout(saveTimer);htmlPreviewController?.abort();cancelAnimationFrame(frame);stopFrameHold()}})
  async function api(url,options){const response=await fetch(url,options);if(!response.ok)throw new Error(`HTTP ${response.status}`);return response.json()}
  async function loadHeaderActions(){try{const data=await api('/creative-canvas/api/header-actions');if(data.success&&data.protocol==='thinkiac.creative-canvas.header-actions/v1')headerActions=(data.actions||[]).sort((a,b)=>(a.order||100)-(b.order||100))}catch{headerActions=[]}}
  let projectLoadError = '', projectListRequest = 0, projectOpenRequest = 0
  let extractingAudio = '', cropFields, cropEdit, cropRequest = 0
  $: if (cropEdit && (playing || active?.id !== cropEdit.id)) cropEdit = null
  async function loadProjects(projectId = '') {
    const request = ++projectListRequest
    loading = true
    projectLoadError = ''
    try {
      const data = await api('/creative-canvas/api/projects?summary=1')
      if (request !== projectListRequest) return
      if (!data.success || !Array.isArray(data.projects)) throw new Error(data.error || 'Invalid project list.')
      projects = data.projects
      if (projectId && screen === 'home') {
        const project = projects.find(item => item.id === projectId) || { id: projectId, name: 'Project' }
        await openProject({ detail: { project } })
      }
    } catch (error) {
      if (request !== projectListRequest) return
      if (!projects.length) projects = legacyProjects()
      projectLoadError = `Could not load saved projects. ${error.message}`
    } finally {
      if (request === projectListRequest) loading = false
    }
  }
  function legacyProjects(){try{return JSON.parse(localStorage.getItem('creative-canvas:projects')||localStorage.getItem('creatice-cabaca:projects')||localStorage.getItem('creative-builder:projects')||localStorage.getItem('icon-builder:projects')||'[]')}catch{return[]}}
  async function createProject(event){projectOpenRequest++;const {template,width,height}=event.detail;stopPlayback();time=0;spec=parseSpec(blank(template,width||template.width,height||template.height));selected=null;resetPanels();screen='editor';history=[projectSnapshot(spec)];future=[];saveState='New project';setTimeout(()=>{stage?.reload();void persist(true)},0)}
  async function openProject(event) {
    const request = ++projectOpenRequest
    let project = event.detail.project
    try {
      if (!project.spec) {
        const data = await api(`/creative-canvas/api/projects/${encodeURIComponent(project.id)}?canonical=1`)
        if (!data.success || !data.project?.spec) throw new Error(data.error || 'Project not found.')
        project = data.project
      }
      if (request !== projectOpenRequest) return
      const document = parseSpec(project.spec)
      document.metadata.projectId = project.id
      document.metadata.revision = project.revision || 1
      stopPlayback()
      time = 0
      spec = document
      selected = null
      resetPanels()
      screen = 'editor'
      history = [projectSnapshot(spec)]
      future = []
      notice = ''
    } catch (error) {
      if (request === projectOpenRequest) notice = `Could not open ${project.name}. ${error.message}`
    }
  }
  let duplicatingProject = false
  async function duplicateProject(project) {
    if (duplicatingProject) return
    duplicatingProject = true
    const sourceName = project?.name || spec.document.name
    try {
      let source = project
      if (!project) {
        source = { spec, thumbnail: stage?.toDataURL?.() || '' }
      } else if (!project.spec) {
        const data = await api(`/creative-canvas/api/projects/${encodeURIComponent(project.id)}?canonical=1`)
        if (!data.success || !data.project?.spec) throw new Error(data.error || 'Project not found.')
        source = data.project
      }
      const copy = parseSpec(structuredClone(source.spec))
      const suffix = ' (Copy)'
      const name = copy.document.name.slice(0, 80 - suffix.length).trimEnd() + suffix
      copy.document.name = name
      copy.metadata.name = name
      delete copy.metadata.projectId
      delete copy.metadata.revision
      const data = await api('/creative-canvas/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ spec: copy, thumbnail: source.thumbnail })
      })
      if (!data.success || !data.project?.spec) throw new Error(data.error || 'Could not save the copy.')
      const { spec: savedSpec, ...summary } = data.project
      const { width, height } = savedSpec.document
      projects = [{ ...summary, width, height }, ...projects.filter(item => item.id !== summary.id)]
      if (loading) void loadProjects()
      notice = `Created “${summary.name}”.`
    } catch (error) {
      notice = `Could not duplicate “${sourceName}”. ${error.message}`
    } finally {
      duplicatingProject = false
    }
  }
  function persist(first=false){
    const target=spec, snapshot=projectSnapshot(spec, history.at(-1)), thumbnail=stage?.toDataURL?.()||''
    saveChain=saveChain.then(async()=>{
      saveState='Saving…'
      try{
        const id=target.metadata.projectId
        const url = id ? `/creative-canvas/api/projects/${encodeURIComponent(id)}` : '/creative-canvas/api/projects'
        const data=await api(`${url}?receipt=1`,{method:id?'PUT':'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({spec:snapshot,thumbnail,revision:target.metadata.revision})})
        if(!data.success)throw new Error(data.error)
        target.metadata.projectId=data.project.id;target.metadata.revision=data.project.revision
        if(spec.metadata===target.metadata){saveState='Saved';if(first&&history.length===1)history=[projectSnapshot(spec)]}
      }catch(error){try{localStorage.setItem('creative-canvas:recovery',JSON.stringify(snapshot));saveState='Saved locally'}catch{saveState='Could not save'}notice=error.message}
    })
    return saveChain
  }
  function scheduleSave(){saveState='Unsaved changes';clearTimeout(saveTimer);saveTimer=setTimeout(()=>persist(),700)}
  function record(){spec.layers=spec.pages[0].layers;spec.canvas=spec.pages[0].canvas;const validIds=new Set(spec.layers.map(layer=>layer.id));spec.groups=(spec.groups||[]).map(group=>({...group,layerIds:group.layerIds.filter(id=>validIds.has(id))})).filter(group=>group.layerIds.length);if(focusedGroupId&&history.length){const old=history.at(-1);const ids=new Set((old.pages[0].layers||[]).map(layer=>layer.id));const added=spec.layers.filter(layer=>!ids.has(layer.id)).map(layer=>layer.id);if(added.length)spec.groups=(spec.groups||[]).map(group=>group.id===focusedGroupId?{...group,layerIds:[...new Set([...group.layerIds,...added])]}:group)}const state=projectSnapshot(spec,history.at(-1));if(history.at(-1)!==state)history=[...history.slice(-49),state];future=[];scheduleSave()}
  function canvasChanged(event){
    const { layers: rendered, removedIds = [] } = event.detail
    const represented = new Set([...rendered.map(layer => layer.id), ...removedIds])
    const merged = [...rendered]
    // A stage reload can still be loading media when another layer is edited.
    page.layers.forEach((layer, index) => {
      if (!represented.has(layer.id)) merged.splice(index, 0, layer)
    })
    page.layers=merged
    spec.layers=page.layers
    spec={...spec}
    record()
    if(event.detail.keyframed)void tick().then(()=>stage?.reload())
  }
  async function loadAiProviders(){
    aiProvidersLoading=true
    try{
      const data=await api('/creative-canvas/api/info')
      aiProviders=(data.providers||[]).filter(provider=>provider.enabled)
      if(aiPool&&!aiProviders.some(provider=>provider.id===aiPool)){aiPool='';aiModel=''}
    }catch{aiProviders=[]}
    finally{aiProvidersLoading=false}
  }
  $: selectedAiModel=aiPool?JSON.stringify([aiPool,aiModel]):''
  function chooseAiModel(value){if(!value){aiPool='';aiModel='';return}try{[aiPool,aiModel]=JSON.parse(value)}catch{aiPool='';aiModel=''}}
  function aiContentSnapshot(document){
    const snapshot=structuredClone(document)
    delete snapshot.metadata.projectId
    delete snapshot.metadata.revision
    return JSON.stringify(snapshot)
  }
  async function aiPreview(document, previewTime){
    const width=Math.max(16,Math.round(480*Math.min(1,document.document.width/document.document.height)))
    const result=await api('/creative-canvas/api/frame',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({spec:document,time:previewTime,size:width})})
    if(!result.success||!result.src)throw new Error(result.error||'Could not render the preview')
    return result.src
  }
  async function applyAiEdit(){
    const prompt=aiPrompt.trim()
    if(!prompt||aiEditing)return
    aiEditing=true
    aiProposal=null
    const generation=++aiGeneration
    stopPlayback()
    const base=structuredClone(spec), previewTime=time
    const ids=selectedIds.length?selectedIds:scopeIds
    const scoped=ids?{...base,layers:base.layers.filter(layer=>ids.includes(layer.id)),pages:[{...base.pages[0],layers:base.layers.filter(layer=>ids.includes(layer.id))}]}:base
    try{
      const data=await api('/creative-canvas/api/ai-edit',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({prompt,currentSpec:scoped,pool:aiPool||null,model:aiModel||null,time:previewTime})})
      if(!data.success)throw new Error(data.error||'The AI edit did not finish')
      if(ids && data.operations.some(op=>!['update','replaceKeyframes','remove'].includes(op.action)||!ids.includes(op.id)))throw new Error('The proposed edit exceeds the current selection. Try a more specific request.')
      if(generation!==aiGeneration||screen!=='editor')return
      const candidate=reconcileAiOperations(base,base,data.operations)
      const [before,after]=await Promise.all([aiPreview(base,previewTime),aiPreview(candidate.spec,previewTime)])
      if(generation!==aiGeneration||screen!=='editor')return
      aiProposal={base,operations:candidate.operations,summary:candidate.summary,before,after,previewTime,model:data.model,frameTimes:data.frameTimes||[],reviewedSnapshot:aiContentSnapshot(base),conflicts:[]}
    }catch(error){
      if(generation===aiGeneration)notice=`Could not prepare the proposal: ${error.message}`
    }finally{
      if(generation===aiGeneration)aiEditing=false
    }
  }
  async function acceptAiProposal(){
    if(!aiProposal||aiPreviewBusy)return
    const proposal=aiProposal, generation=aiGeneration
    let result
    try{result=reconcileAiOperations(proposal.base,spec,proposal.operations)}
    catch(error){proposal.conflicts=[error.message];aiProposal={...proposal};return}
    if(result.conflicts.length){
      aiProposal={...proposal,conflicts:result.conflicts}
      return
    }
    const currentSnapshot=aiContentSnapshot(spec)
    if(currentSnapshot!==proposal.reviewedSnapshot){
      aiPreviewBusy=true
      const current=structuredClone(spec)
      try{
        const [before,after]=await Promise.all([aiPreview(current,proposal.previewTime),aiPreview(result.spec,proposal.previewTime)])
        if(generation!==aiGeneration||aiProposal!==proposal)return
        aiProposal={...proposal,before,after,reviewedSnapshot:currentSnapshot,conflicts:[],refreshed:true}
      }catch(error){notice=`Could not refresh the preview: ${error.message}`}
      finally{aiPreviewBusy=false}
      return
    }
    stopPlayback()
    result.spec.metadata={...result.spec.metadata,projectId:spec.metadata.projectId,revision:spec.metadata.revision,brandKit:spec.metadata.brandKit}
    spec=result.spec
    selected=null
    aiProposal=null
    aiPrompt=''
    record()
    await tick()
    await stage?.reload()
    notice='AI edit applied. Use Undo to revert.'
  }

  function update(values){
    if (active?.type === 'iconify' && ['color', 'iconFill', 'iconStroke'].some(key => key in values)) {
      if (Object.entries(values).every(([key, value]) => (active[key] ?? null) === value)) return
      void patchLayer({detail:{id:active.id,changes:values}})
      return
    }
    if(active&&keyframeEditingId===active.id&&['opacity','rotation','scale'].some(key=>key in values)){
      const start=active.timing?.start||0
      const end=Math.min(spec.document.duration,start+(active.timing?.duration??spec.document.duration-start))
      if(time<start||time>=end){notice='Move the playhead inside the layer first.';return}
    }
    stage?.updateSelected(values)
  }
  function undo(){stopPlayback();if(history.length<2)return;future=[history.pop(),...future];spec=restoreProjectSnapshot(history.at(-1),spec.metadata);selected=null;selectedIds=[];selectedZoomId='';stage?.reload();scheduleSave()}
  function redo(){stopPlayback();if(!future.length)return;const state=future.shift();history=[...history,state];spec=restoreProjectSnapshot(state,spec.metadata);selected=null;selectedIds=[];selectedZoomId='';stage?.reload();scheduleSave()}
  async function removeProject(event){const project=event.detail.project;if(!confirm(`Delete “${project.name}” ?`))return;try{await api(`/creative-canvas/api/projects/${project.id}`,{method:'DELETE'});projects=projects.filter(item=>item.id!==project.id)}catch(error){notice=error.message}}
  async function searchIcons(){try{const data=await api(`/creative-canvas/api/icons?q=${encodeURIComponent(query)}&limit=60`);icons=data.icons||[]}catch{icons=[]}}
  async function addIcon(item){const layer={id:crypto.randomUUID(),type:'iconify',icon:item.id,color:'#1a1a1a',scale:.25,x:.5,y:.5,rotation:0,opacity:1,stroke:{width:0,color:'#111111'}};page.layers=[...page.layers,layer];spec.layers=page.layers;spec={...spec};record();await tick();await stage?.reload();stage?.selectLayer(layer.id);panel='layers';mobileSheet=null}
  function showPanel(next){
    if (panel === 'html' && next !== 'html') resetHtmlPreview()
    const side=next==='properties'?'inspector':'library'
    const mobile=viewportWidth<=760
    const open=side==='inspector'?inspectorOpen:libraryOpen&&panel===next
    if(open&&(!mobile||mobileSheet===side)){
      closePanel(side)
      return
    }
    if(side==='inspector')inspectorOpen=true
    else {
      panel=next
      libraryOpen=true
    }
    mobileSheet=side
    if(next==='icons')void searchIcons()
    if(next==='ai')void loadAiProviders()
  }
  const recentKey=source=>`creative-canvas:source:${source.package}:${source.id}:recent`
  function recentSourceItems(source){try{const items=JSON.parse(localStorage.getItem(recentKey(source))||'[]');return Array.isArray(items)?items.filter(item=>item?.title&&item?.audioUrl).slice(0,8):[]}catch{return[]}}
  function saveRecentSourceItem(source,item){try{const next=[item,...recentSourceItems(source).filter(old=>old.audioUrl!==item.audioUrl)].slice(0,8);localStorage.setItem(recentKey(source),JSON.stringify(next))}catch{/* Recentes são apenas uma conveniência local. */}}
  function openSource(source){sourceQuery='';sourceResults=recentSourceItems(source);sourcePreview='';sourceNotice=sourceResults.length?'Recent sounds this session':'Search for a sound to get started.';showPanel(`source:${source.package}:${source.id}`)}
  function activeSource(){return sources.find(source=>`source:${source.package}:${source.id}`===panel)}
  async function searchSource(source){const query=sourceQuery.trim();if(query.length<2){sourceNotice='Enter at least two characters to search.';return}sourceLoading=true;sourceNotice='';sourcePreview='';try{const data=await api(`${source.searchEndpoint}?query=${encodeURIComponent(query)}&limit=12`);if(!data.success)throw new Error(data.error||'Could not search for sounds');sourceResults=data.results||[];sourceNotice=sourceResults.length?'':'No sounds found.'}catch(error){sourceResults=[];sourceNotice=error.message}finally{sourceLoading=false}}
  function previewSource(item){sourcePreview=sourcePreview===item.audioUrl?'':item.audioUrl}
  async function addSourceAudio(source, item) {
    if (sourceAdding) return
    const request = projectOpenRequest
    sourceAdding = item.audioUrl
    sourceNotice = 'Downloading and preparing audio…'
    try {
      const headers = {'Content-Type':'application/json'}
      const downloaded = await api(source.importEndpoint, {method:'POST', headers, body:JSON.stringify({audioUrl:item.audioUrl, title:item.title})})
      if (request !== projectOpenRequest) return
      if (!downloaded.success || !downloaded.audio?.base64) throw new Error(downloaded.error || 'Could not prepare the audio')
      const imported = await api('/creative-canvas/api/media', {method:'POST', headers, body:JSON.stringify({name:downloaded.audio.name, base64:downloaded.audio.base64})})
      if (request !== projectOpenRequest) return
      if (!imported.success || !imported.asset) throw new Error(imported.error || 'Could not import the audio')
      const asset = imported.asset, start = time, duration = Math.min(asset.duration, 600 - start)
      if (duration <= 0) throw new Error('Move the playhead before 10:00 to insert audio')
      const layer = {
        id:crypto.randomUUID(), type:'audio', assetId:asset.id, value:`${item.title} — Myinstants`,
        scale:1, x:.5, y:.5, opacity:1, rotation:0, timing:{start, duration, offset:0}, volume:1,
      }
      page.layers = [...page.layers, layer]
      spec.layers = page.layers
      spec.assets = [...(spec.assets || []), {id:asset.id, type:'audio', name:layer.value}]
      spec.document.duration = Math.max(spec.document.duration || 0, start + duration)
      spec.timeline = {duration:spec.document.duration, fps:spec.document.fps || 30}
      spec.version = '2.0'
      spec = {...spec}
      selectAudioLayer(layer)
      record()
      saveRecentSourceItem(source, item)
      panel = 'layers'
      mobileSheet = null
      sourcePreview = ''
      sourceNotice = ''
      notice = `“${item.title}” was added at ${start.toFixed(1)}s.`
      await tick()
      await stage?.reload()
    } catch (error) {
      if (request === projectOpenRequest) sourceNotice = error.message
    } finally {
      sourceAdding = ''
    }
  }
  function selectAudioLayer(layer) {
    stage?.clearSelection()
    selectedZoomId = ''
    selected = layer
    selectedIds = [layer.id]
  }
  async function duplicateSelectedLayer() {
    if (active?.type !== 'audio') return stage?.duplicateSelected()
    if (layers.length >= 100) { notice = 'This project already has 100 layers.'; return }
    stopPlayback()
    const copy = {...active, id:crypto.randomUUID()}
    page.layers = [...page.layers, copy]
    spec.layers = page.layers
    spec = {...spec}
    selectAudioLayer(copy)
    record()
    await tick()
    await stage?.reload()
  }
  function deleteLayer(layer){
    if(!layer)return
    deleteTimelineLayer(layer.id)
  }

  function closePanel(side){
    if(side==='library')libraryOpen=false
    else inspectorOpen=false
    if(mobileSheet===side)mobileSheet=null
  }
  function resetPanels(){
    keyframeEditingId=''
    selectedIds=[];focusedGroupId='';selectedZoomId='';contextMenu=null
    aiGeneration++
    aiProposal=null
    aiEditing=false
    libraryOpen=false
    inspectorOpen=false
    mobileSheet=null
    projectMenuOpen=false
    beforeProjectIds=[]
    afterProjectIds=[]
  }
  function closeProjectMenu(){projectMenuOpen=false}
  function runProjectAction(action){projectMenuOpen=false;action()}
  async function addText(){await stage?.addText();mobileSheet=null}
  async function loadHtmlStatus() {
    try { htmlAvailable = (await api('/creative-canvas/api/html-status')).available === true }
    catch { htmlAvailable = false }
  }
  function openHtml(layer=null){if(!layer&&!htmlAvailable)return;resetHtmlPreview();htmlEditingId=layer?.id||'';htmlCode=layer?.scene?.source?.html||'';htmlDuration=layer?.timing?.duration??5;htmlPrompt='';htmlChoice='';htmlPreview='';htmlNotice='';htmlMode='insert';panel='html';libraryOpen=true;mobileSheet='library';void loadAiProviders()}
  function htmlScene(){return {protocol:'thinkiac.scene',version:'1.0',engine:'web-html',type:'html',duration:Math.max(1,Math.min(600,Number(htmlDuration)||5)),source:{html:htmlCode},description:htmlEditingId?'HTML':'HTML source'}}
  async function generateHtml(){if(!htmlPrompt.trim()||htmlBusy)return;htmlBusy=true;htmlNotice='';htmlPreview='';try{const [pool,model]=htmlChoice?JSON.parse(htmlChoice):[null,null];const result=await api('/creative-canvas/api/html-generate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({prompt:htmlPrompt,pool:pool||null,model:model||null})});if(!result.success)throw new Error(result.error||'Could not generate HTML');htmlCode=result.html;htmlMode='insert';htmlNotice='HTML generated. Review the code and preview before inserting.'}catch(error){htmlNotice=error.message}finally{htmlBusy=false}}
  function resetHtmlPreview() {
    htmlPreviewController?.abort()
    htmlPreview = ''
    htmlNotice = ''
    htmlRendering = false
  }
  async function previewHtml() {
    if (!htmlCode.trim() || htmlBusy || htmlRendering) return
    resetHtmlPreview()
    htmlPreviewController = new AbortController()
    const { signal } = htmlPreviewController
    htmlRendering = true
    try {
      const scene = htmlScene()
      const result = await loadHtmlPreview(spec.document, scene, scene.duration, signal)
      if (signal.aborted) return
      htmlPreview = result.videoUrl
      htmlNotice = result.warnings.join(' · ')
    } catch (error) {
      if (!signal.aborted) htmlNotice = error.message
    } finally {
      if (!signal.aborted) htmlRendering = false
    }
  }
  async function saveHtml(){if(!htmlEditingId&&!htmlAvailable)return;if(!htmlCode.trim()){htmlNotice='Paste or generate HTML first.';return}if(htmlCode.length>1000000){htmlNotice='HTML must be no larger than 1,000,000 characters.';return}stopPlayback();const scene=htmlScene();if(htmlEditingId){const existing=layers.find(layer=>layer.id===htmlEditingId);if(!existing){htmlNotice='The HTML source no longer exists.';return}page.layers=page.layers.map(layer=>layer.id===htmlEditingId?{...layer,scene}:layer);spec.layers=page.layers;spec={...spec};record();notice='HTML source updated.';await tick();await stage?.reload();stage?.selectLayer(htmlEditingId);showPanel('layers');return}const start=Math.max(0,Number(time)||0);if(start>=600){htmlNotice='Move the playhead before 10:00 to add HTML.';return}const duration=Math.min(scene.duration,600-start),layer={id:crypto.randomUUID(),type:'scene',value:'HTML',scene,x:.5,y:.5,scale:.5,opacity:1,rotation:0,timing:{start,duration,offset:0},animation:{enter:'none',exit:'none',duration:0}};page.layers=[...page.layers,layer];spec.layers=page.layers;spec.document.duration=Math.max(spec.document.duration||0,start+duration);spec.timeline={duration:spec.document.duration,fps:spec.document.fps||30};spec.version='2.0';spec={...spec};selected=layer;selectedIds=[layer.id];record();notice='HTML added to the timeline.';await tick();await stage?.reload();stage?.selectLayer(layer.id);showPanel('layers')}
  async function insertNarration(event){
    const result=event.detail, start=time, duration=Number(result.duration)||0
    const added=(result.layers||[]).map(layer=>({ ...layer, id:crypto.randomUUID(), timing:{...layer.timing,start:start+(layer.timing?.start||0)}, ...(layer.type==='audio'?{value:'Narration'}:{}) }))
    page.layers=[...page.layers,...added]; spec.layers=page.layers; spec.assets=[...(spec.assets||[]),result.audio]
    spec.document.duration=Math.max(spec.document.duration||0,start+duration); spec.timeline={duration:spec.document.duration,fps:spec.document.fps||30}
    if(result.transcript) spec.metadata.transcript=result.transcript
    spec={...spec}; record(); await tick(); await stage?.reload(); mobileSheet=null; panel='layers'; notice=result.captionAlignment==='script-aligned-local-stt'?'Narration and synced words added.':'Narration added. You can adjust timing in the timeline.'
  }
  async function insertMotionElement(event){
    const {scene,topic,duration}=event.detail,start=Math.min(time,Number(spec.document.duration)||time)
    const layer={id:crypto.randomUUID(),type:'composition',value:topic.slice(0,80)||scene.description||'Motion Canvas',renderer:'motion-canvas',composition:{scene},x:.5,y:.5,scale:.5,opacity:1,rotation:0,timing:{start,duration:Number(scene.duration)||duration||5,offset:0},animation:{enter:'none',exit:'none',duration:0}}
    page.layers=[...page.layers,layer];spec.layers=page.layers
    if(!(spec.packages||[]).some(item=>item.name==='motion-canvas'))spec.packages=[...(spec.packages||[]),{name:'motion-canvas',version:'^0.1.0',required:true}]
    spec.document.duration=Math.max(Number(spec.document.duration)||0,start+layer.timing.duration);spec.timeline={duration:spec.document.duration,fps:spec.document.fps||30};spec={...spec};selected=layer;record();await tick();await stage?.reload();stage?.selectLayer(layer.id);panel='layers';mobileSheet=null;notice='Motion Canvas element added to the timeline.'
  }
  async function addShape(shape){await stage?.addShape(shape);mobileSheet=null}
  function importProject(event){
    const file=event.detail.currentTarget.files?.[0]
    if(!file)return
    const reader=new FileReader()
    reader.onerror=()=>notice='Could not read the project file'
    reader.onload=()=>{
      try{
        const imported=parseSpec(reader.result)
        stopPlayback()
        time=0
        spec=imported
        spec.metadata.projectId=''
        delete spec.metadata.revision
        history=[projectSnapshot(spec)]
        future=[]
        resetPanels()
        screen='editor'
        selected=null
        saveState='New project'
        notice='Project imported'
        setTimeout(()=>{stage?.reload();void persist(true)},0)
      }catch{
        notice='Invalid project file'
      }
    }
    reader.readAsText(file)
  }
  let exportButton, exportHistoryVersion = 0
  function openExport(){
    exportPath=''
    exportError=''
    exportModalOpen=true
    projectMenuOpen=false
  }
  function showExportDialog(dialog){
    dialog.showModal()
    return {destroy:()=>dialog.close()}
  }
  async function closeExport(){
    if(exporting)return
    exportModalOpen=false
    await tick()
    exportButton?.focus()
  }
  function cancelExport(event){
    event.preventDefault()
    void closeExport()
  }
  $: sequenceProjects=projects.filter(project=>project.id!==spec.metadata.projectId)
  const addToSequence=place=>{if(!sequenceProjects.length)return;if(place==='before')beforeProjectIds=[...beforeProjectIds,sequenceProjects[0].id];else afterProjectIds=[...afterProjectIds,sequenceProjects[0].id]}
  const updateSequence=(place,index,id)=>{if(place==='before')beforeProjectIds=beforeProjectIds.map((value,item)=>item===index?id:value);else afterProjectIds=afterProjectIds.map((value,item)=>item===index?id:value)}
  const removeFromSequence=(place,index)=>{if(place==='before')beforeProjectIds=beforeProjectIds.filter((_,item)=>item!==index);else afterProjectIds=afterProjectIds.filter((_,item)=>item!==index)}
  let exportPreviewUrl = ''
  async function exportFile(format){
    if(exporting)return
    exporting=true
    exportPath=''
    exportPreviewUrl=''
    exportError=''
    stopPlayback()
    try{
      if (!spec.metadata.projectId) {
        await saveChain
        if (!spec.metadata.projectId) await persist()
      }
      const data=await api('/creative-canvas/api/export',{
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({spec,time,format,size:spec.document.width,destination:'public',beforeProjectIds,afterProjectIds,preview:format==='gif'})
      })
      if(!data.success)throw new Error(data.error)
      exportPath=data.url||`/${data.path}`
      exportPreviewUrl=data.previewUrl||''
      exportHistoryVersion++
    }catch(error){
      exportError=error.message
    }finally{
      exporting=false
    }
  }
  async function runHeaderAction(action) {
    if (analyzingAudio) return
    const transcriptAction = action.id === 'audio-transcript'
    const media = layers.filter(layer => ['audio', 'video'].includes(layer.type) && (layer.src || layer.assetId))
    if (action.requiresAudio && !media.length) {
      notice = 'Add audio or video before analyzing'
      return
    }
    const selectedMedia = media.filter(layer => selectedIds.includes(layer.id) || selected?.id === layer.id)
    const request = projectOpenRequest
    analyzingAudio = true
    notice = transcriptAction ? 'Analyzing audio with Whisper…' : action.label
    try {
      const data = await api(action.endpoint, {
        method: action.method || 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: action.method === 'GET' ? undefined : JSON.stringify(transcriptAction
          ? { spec: projectSnapshot(spec), layerIds: selectedMedia.map(layer => layer.id) }
          : { spec })
      })
      if (request !== projectOpenRequest) return
      if (!data.success) throw new Error(data.error)
      if (transcriptAction) {
        spec.metadata.transcript = { source: data.transcript.engine, createdAt: new Date().toISOString(), text: data.transcript.text, words: data.transcript.words }
        spec = { ...spec }
        record()
        notice = `Transcribed ${data.transcript.words.length} words. Choose Add captions in the project menu.`
      } else {
        window.dispatchEvent(new CustomEvent('creative-canvas:header-result', { detail: { action, data, spec } }))
        notice = `${action.label} completed`
      }
    } catch (error) {
      if (request === projectOpenRequest) notice = error.message
    } finally { analyzingAudio = false }
  }

  async function addTranscriptCaptions() {
    const transcript = spec.metadata.transcript
    const words = transcript?.words || []
    const duration = spec.document.duration || words.at(-1)?.end || 0
    const prefix = `transcript-${(transcript?.createdAt || '').replace(/\D/g, '') || 'saved'}`
    const blocks = groupCaptions(words, 4).map((block, index) => ({ ...block, id: `${prefix}-${index}` }))
      .filter(block => block.start < duration && block.end > block.start)
    if (!blocks.length) { notice = 'No timed words to add.'; return }
    const existing = new Set(layers.map(layer => layer.id))
    const missing = blocks.filter(block => !existing.has(block.id))
    if (!missing.length) { notice = 'These captions are already on the timeline.'; return }
    if (layers.length + missing.length > 100) {
      notice = 'These captions would exceed the 100-layer limit. Analyze a shorter selection.'
      return
    }
    stopPlayback()
    const captions = missing.map(block => ({
      id: block.id, type: 'text', value: block.text,
      font: 'Ubuntu', fontSize: Math.round(Math.min(spec.document.width, spec.document.height) * .065),
      textWidth: .84, color: '#ffffff', stroke: { color: '#111111', width: .003 },
      x: .5, y: .76, scale: .5,
      timing: { start: block.start, duration: Math.min(duration, block.end) - block.start, offset: 0 },
    }))
    page.layers = [...page.layers, ...captions]
    spec.layers = page.layers
    spec.document.duration = duration
    spec.timeline = { duration, fps: spec.document.fps }
    spec = { ...spec }
    record()
    await tick()
    await stage?.reload()
    notice = `Added ${captions.length} timed captions.`
  }
  function addPhoto(event){const file=event.currentTarget.files?.[0];if(!file)return;if(!/^image\/(png|jpeg|webp|svg\+xml)$/.test(file.type)){notice='Use PNG, JPG, WebP ou SVG';return}if(file.size>8*1024*1024){notice='Images must be 8 MB or smaller';return}const reader=new FileReader();reader.onload=async()=>{await stage?.addImage(String(reader.result));mobileSheet=null};reader.readAsDataURL(file);event.currentTarget.value=''}
  async function openCanvasSize(){
    stage?.clearSelection()
    inspectorOpen=true
    mobileSheet='inspector'
    await tick()
    widthField?.focus()
  }
  function submitCanvasSize(event){
    const fields=new FormData(event.currentTarget)
    resizeCanvas({detail:{width:fields.get('width'),height:fields.get('height')}})
  }
  function resizeCanvas(event){const width=Number(event.detail.width),height=Number(event.detail.height);if(!Number.isFinite(width)||!Number.isFinite(height)||width<16||height<16||width>8192||height>8192){notice='Invalid size. Use 16 to 8192 px.';return}spec.document.width=Math.round(width);spec.document.height=Math.round(height);spec.metadata.template='custom';spec={...spec};stage?.reload();record()}
  async function deleteCurrent(){if(!spec.metadata.projectId){back();return}if(!confirm(`Delete “${spec.document.name}”? This action cannot be undone.`))return;try{await api(`/creative-canvas/api/projects/${spec.metadata.projectId}`,{method:'DELETE'});projects=projects.filter(item=>item.id!==spec.metadata.projectId);screen='home';selected=null;notice='Project deleted'}catch(error){notice=error.message}}
  function stopPlayback(){playing=false;cancelAnimationFrame(frame);stage?.setTime(time,false)}
  function seek(value){stopPlayback();time=Math.max(scopeStart,Math.min(scopeEnd||0,value));stage?.setTime(time,false)}
  function play(){if(playing){stopPlayback();return}const lastFrameTime=Math.max(scopeStart,scopeEnd-1/(spec.document.fps||30));if(time<scopeStart||time>=lastFrameTime-1e-7)time=scopeStart;playing=true;lastFrame=performance.now();const advance=now=>{if(!playing)return;time=Math.min(scopeEnd,time+(now-lastFrame)/1000);lastFrame=now;stage?.setTime(time,true);if(time>=scopeEnd){time=Math.max(scopeStart,scopeEnd-1/(spec.document.fps||30));stopPlayback();}else frame=requestAnimationFrame(advance)};frame=requestAnimationFrame(advance)}
  function stopFrameHold(){
    frameHoldKey=''
    cancelAnimationFrame(frameHoldRequest)
    frameHoldRequest=0
  }
  function timelineKeyup(event){
    if(event.key===frameHoldKey)stopFrameHold()
  }
  function holdFrame(key,direction){
    stopFrameHold()
    frameHoldKey=key
    stepFrame(direction)
    frameHoldTime=performance.now()
    const advance=now=>{
      if(frameHoldKey!==key||screen!=='editor'||!spec.document.duration){stopFrameHold();return}
      const elapsed=now-frameHoldTime, interval=1000/(spec.document.fps||30)
      const count=Math.floor(elapsed/interval)
      if(count>0){
        stepFrame(direction,count)
        frameHoldTime+=count*interval
      }
      frameHoldRequest=requestAnimationFrame(advance)
    }
    frameHoldRequest=requestAnimationFrame(advance)
  }
  function groupSelection(){if(selectedIds.length<2){notice='Select at least two elements to create a group.';return}const name=prompt('Group name','New group');if(name===null)return;const group={id:crypto.randomUUID(),name:name.trim().slice(0,80)||'New group',layerIds:[...selectedIds]};spec.groups=[...(spec.groups||[]),group];spec={...spec};record();contextMenu=null;showPanel('layers');notice=`Group “${group.name}” created.`}
  function arrangeSelection(mode) {
    stage?.arrangeLayers(selectedIds.length > 1 ? selectedIds : focusedGroup?.layerIds || [], mode, selectionGap)
  }
  function setLayerSelection(ids) {
    selectedZoomId = ''
    selectedIds = ids
    selected = ids.length === 1 ? layers.find(layer => layer.id === ids[0]) : null
    stage?.selectLayers(ids, false)
  }
  function toggleSelectedLayer(id) {
    if (!layers.some(layer => layer.id === id)) return
    stopPlayback()
    setLayerSelection(selectedIds.includes(id) ? selectedIds.filter(item => item !== id) : [...selectedIds, id])
  }
  function toggleLayerSelection(event, id) {
    if (event.shiftKey || event.ctrlKey || event.metaKey) toggleSelectedLayer(id)
    else selectTimelineLayer(id)
  }
  function renameGroup(){if(!focusedGroup)return;const name=prompt('Group name',focusedGroup.name);if(name===null)return;spec.groups=spec.groups.map(group=>group.id===focusedGroupId?{...group,name:name.trim().slice(0,80)||group.name}:group);spec={...spec};record()}
  function removeGroup(){if(!focusedGroup||!confirm('Delete this group? Its elements will remain in the project.'))return;spec.groups=spec.groups.filter(group=>group.id!==focusedGroupId);spec={...spec};focusGroup('');record()}
  function focusGroup(id){stopPlayback();focusedGroupId=id;selectedIds=[];selected=null;selectedZoomId='';stage?.clearSelection();contextMenu=null;void tick().then(()=>{if(focusedGroup&&(time<scopeStart||time>=scopeEnd))time=scopeStart;stage?.setTime(time)})}
  function openContext(event){event.preventDefault();contextMenu={x:Math.min(event.clientX,window.innerWidth-190),y:Math.min(event.clientY,window.innerHeight-150)}}
  async function splitSelection(){const ids=selectedIds.length?selectedIds:active?[active.id]:[];const candidates=page.layers.filter(layer=>ids.includes(layer.id));try{const replacements=new Map(candidates.map(layer=>[layer.id,splitLayer(layer,time,spec.document.duration,crypto.randomUUID())]));if(!replacements.size)return;stopPlayback();page.layers=page.layers.flatMap(layer=>replacements.get(layer.id)||[layer]);spec.layers=page.layers;spec.groups=(spec.groups||[]).map(group=>({...group,layerIds:group.layerIds.flatMap(id=>replacements.has(id)?[id,replacements.get(id)[1].id]:[id])}));selected=null;selectedIds=[];contextMenu=null;spec={...spec};record();await tick();await stage?.reload()}catch(error){notice=error.message;contextMenu=null}}
  function deleteSelection(){const ids=selectedIds.length?selectedIds:active?[active.id]:[];if(!ids.length||!confirm(`Delete ${ids.length} selected element(s)? You can undo this action.`))return;page.layers=page.layers.filter(layer=>!ids.includes(layer.id));spec.layers=page.layers;spec.groups=(spec.groups||[]).map(group=>({...group,layerIds:group.layerIds.filter(id=>!ids.includes(id))})).filter(group=>group.layerIds.length);selectedIds=[];selected=null;contextMenu=null;spec={...spec};record();void tick().then(()=>stage?.reload())}
  function timelineKeydown(event){
    if (cropEdit) {
      if (event.key === 'Escape') { event.preventDefault(); cropEdit = null }
      return
    }
    const progressFocused=event.target?.matches?.('input[aria-label="Timeline position"]')
    if(screen!=='editor'||event.defaultPrevented||(!progressFocused&&event.target?.closest?.('input,textarea,select,[contenteditable=true]'))||stage?.isEditingText()||document.querySelector('dialog[open]'))return
    const key=event.key.toLowerCase()
    if(key==='escape'&&contextMenu){contextMenu=null;return}
    if ((event.ctrlKey || event.metaKey) && key === 'd' && !playing &&
        (active?.type === 'audio' || (!progressFocused && !event.target?.closest?.('button')))) {
      event.preventDefault()
      if (!event.repeat) void duplicateSelectedLayer()
      return
    }
    if((event.ctrlKey||event.metaKey)&&!event.altKey&&key==='g'){event.preventDefault();if(!event.repeat)groupSelection();return}
    if((event.ctrlKey||event.metaKey)&&!event.altKey&&key==='z'){
      event.preventDefault()
      if(!event.repeat){stopFrameHold();event.shiftKey?redo():undo()}
      return
    }
    if(!event.ctrlKey&&!event.metaKey&&!event.altKey&&key==='t'){
      if(!event.repeat&&spec.document.duration){event.preventDefault();timeline?.toggle()}
      return
    }
    if(!spec.document.duration)return
    if ((event.key==='ArrowLeft'||event.key==='ArrowRight') && selectedIds.length && !selectedZoomId && !progressFocused) return
    if(event.key===' '||event.code==='Space'){
      if(event.repeat)return
      event.preventDefault()
      stopFrameHold()
      if(event.ctrlKey||event.metaKey){stopPlayback();seek(scopeStart);play()}
      else if(!event.altKey)play()
    }else if(!event.ctrlKey&&!event.metaKey&&!event.altKey&&(event.key==='ArrowLeft'||event.key==='ArrowRight'||event.key==='<'||event.key==='>')){
      event.preventDefault()
      if(!event.repeat&&frameHoldKey!==event.key)holdFrame(event.key,event.key==='>'||event.key==='ArrowRight'?1:-1)
    }
  }
  function stepFrame(direction,count=1){
    const fps=spec.document.fps||30
    const target=Math.round(time*fps)+direction*count
    seek(Math.max(Math.ceil(scopeStart*fps),Math.min(Math.ceil(scopeEnd*fps)-1,target))/fps)
  }
  function addZoom(){
    stopPlayback(); if(!spec.document.duration){spec.document.duration=5;spec.timeline={duration:5,fps:spec.document.fps||30}}
    const effects=spec.zoomEffects||[], fps=spec.document.fps||30; let start=time
    const containing=effects.find(e=>start>=e.start&&start<e.start+e.duration); if(containing)start=containing.start+containing.duration
    const next=effects.filter(e=>e.start>=start).sort((a,b)=>a.start-b.start)[0]; const end=Math.min(spec.document.duration,next?.start??spec.document.duration,start+3)
    if(end-start<1/fps){notice='No room for a zoom effect at the playhead.';return}
    const effect={id:crypto.randomUUID(),start,duration:end-start,zoom:2,x:.5,y:.5,enter:0,exit:0,keyframes:[]}
    spec.zoomEffects=[...effects,effect].sort((a,b)=>a.start-b.start);spec={...spec};selected=null;selectedZoomId=effect.id;stage?.clearSelection();timeline?.show();inspectorOpen=true;mobileSheet='inspector';seek(start);record();void tick().then(()=>stage?.setTime(time))
  }
  function selectZoom(id){const effect=(spec.zoomEffects||[]).find(item=>item.id===id);if(!effect)return;stopPlayback();selected=null;stage?.clearSelection();selectedZoomId=id;inspectorOpen=true;mobileSheet='inspector';if(time<effect.start||time>=effect.start+effect.duration)seek(effect.start);void tick().then(()=>stage?.setTime(time))}
  function patchZoom(changes, commit=true){if(!selectedZoom)return;spec.zoomEffects=spec.zoomEffects.map(e=>e.id===selectedZoomId?{...e,...changes}:e);spec={...spec};if(commit)record();void tick().then(()=>stage?.setTime(time,playing))}
  function changeZoom(value){const zoom=Math.max(1,Math.min(8,Number(value)/100||1));if(selectedZoom.keyframes?.length){const t=Math.max(0,time-selectedZoom.start), pose=zoomAtTime([{...selectedZoom,enter:0,exit:0}],time);patchZoom({zoom,keyframes:[...selectedZoom.keyframes.filter(f=>Math.abs(f.time-t)>1/(spec.document.fps||30)/2),{time:t,...pose,zoom}].sort((a,b)=>a.time-b.time)})}else patchZoom({zoom})}
  function panZoom(event){const pose=zoomAtTime([{...selectedZoom,enter:0,exit:0}],time);const half=.5/pose.zoom;const x=Math.max(half,Math.min(1-half,event.detail.x)),y=Math.max(half,Math.min(1-half,event.detail.y));if(selectedZoom?.keyframes?.length){const t=Math.max(0,time-selectedZoom.start), frames=selectedZoom.keyframes.filter(f=>Math.abs(f.time-t)>1/(spec.document.fps||30)/2);patchZoom({keyframes:[...frames,{time:t,zoom:zoomAtTime([{...selectedZoom,enter:0,exit:0}],time).zoom,x,y}].sort((a,b)=>a.time-b.time)},false)}else patchZoom({x,y},false)}
  function addZoomKeyframe(){if(time<selectedZoom.start||time>=selectedZoom.start+selectedZoom.duration){notice='Move the playhead inside the zoom effect.';return}const t=Math.max(0,time-selectedZoom.start), pose=zoomAtTime([{...selectedZoom,enter:0,exit:0}],time);patchZoom({keyframes:[...(selectedZoom.keyframes||[]).filter(f=>Math.abs(f.time-t)>1/(spec.document.fps||30)/2),{time:t,...pose}].sort((a,b)=>a.time-b.time)})}
  function zoomTiming(event){const {id,timing}=event.detail, effect=(spec.zoomEffects||[]).find(e=>e.id===id);if(!effect)return;const others=spec.zoomEffects.filter(e=>e.id!==id), start=timing.start, end=start+timing.duration;if(others.some(e=>start<e.start+e.duration-1e-7&&end>e.start+1e-7))return;spec.zoomEffects=spec.zoomEffects.map(e=>e.id===id?{...e,start,duration:timing.duration}:e).sort((a,b)=>a.start-b.start);spec={...spec};void tick().then(()=>stage?.setTime(time))}
  function deleteZoom(){if(!selectedZoom||!confirm('Delete this zoom effect? You can undo this action.'))return;spec.zoomEffects=spec.zoomEffects.filter(e=>e.id!==selectedZoomId);selectedZoomId='';spec={...spec};record();void tick().then(()=>stage?.setTime(time))}
  function selectTimelineLayer(id, seekToLayer = true){
    selectedZoomId=''
    const layer=layers.find(item=>item.id===id)
    if(!layer)return
    stopPlayback()
    const start=layer.timing?.start||0
    const end=Math.min(spec.document.duration,start+(layer.timing?.duration??(spec.document.duration-start)))
    const outside = spec.document.duration > 0 && (time < start || time >= end)
    if(seekToLayer && outside && end > start) seek(start)
    setLayerSelection([id])
  }
  async function moveTrack({ detail: { id, targetId } }) {
    const ordered = reorderTracks(layers, scopedLayers.map(layer => layer.id), id, targetId)
    if (ordered === layers) return
    stopPlayback()
    page.layers = ordered
    spec = { ...spec, layers: ordered }
    record()
    await tick()
    await stage?.reload()
  }
  function renameTrack({ detail: { id, name } }) {
    const layer = layers.find(item => item.id === id)
    const trackName = name.trim().slice(0, 80)
    if (layer && trackName !== (layer.trackName || '')) {
      void patchLayer({ detail: { id, changes: { trackName } } })
    }
  }
  function changeTimelineTiming(event){
    const {id, timing, updated, projectDuration} = event.detail
    page.layers = page.layers.map(layer => layer.id === id ? (updated || {...layer, timing}) : layer)
    spec.layers = page.layers
    if (updated) {
      const previous = spec.document.duration
      const duration = Math.max(projectDuration, updated.timing.start + updated.timing.duration)
      if (duration !== previous) {
        spec.document = {...spec.document, duration}
        spec.timeline = {...spec.timeline, duration}
      }
    }
    spec = {...spec}
  }
  async function commitTimelineTiming(){
    record()
    await tick()
    await stage?.reload()
    if(selected?.id)selectTimelineLayer(selected.id, false)
  }
  async function separateTrackAudio(id) {
    const original = layers.find(layer => layer.id === id && layer.type === 'video')
    if (!original || extractingAudio || layers.some(layer => layer.detachedFrom === id)) return
    if (layers.length >= 100) { notice = 'This project already has 100 layers.'; return }
    const request = projectOpenRequest
    extractingAudio = id
    const progress = 'Separating audio…'
    notice = progress
    try {
      const name = `${original.value || 'Video'} · Audio`
      const result = await api('/creative-canvas/api/media/separate-audio', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, src: original.src, assetId: original.assetId }),
      })
      if (request !== projectOpenRequest) return
      if (!result.success) throw new Error(result.error || 'Could not separate audio.')
      const video = layers.find(layer => layer.id === id && layer.type === 'video')
      if (!video || video.src !== original.src || video.assetId !== original.assetId) return
      if (layers.length >= 100) throw new Error('This project already has 100 layers.')
      const audio = {
        id: crypto.randomUUID(), type: 'audio', value: name, detachedFrom: id, assetId: result.asset.id,
        timing: { ...video.timing }, playbackRate: video.playbackRate, volume: video.volume ?? 1, muted: video.muted === true,
        audioFadeIn: video.audioFadeIn, audioFadeOut: video.audioFadeOut,
      }
      stopPlayback()
      page.layers = layers.flatMap(layer => layer.id === id ? [{ ...video, muted: true }, audio] : [layer])
      spec.assets = [...(spec.assets || []), result.asset]
      spec.groups = (spec.groups || []).map(group => group.layerIds.includes(id)
        ? { ...group, layerIds: [...group.layerIds, audio.id] } : group)
      record()
      spec = { ...spec }
      await tick()
      await stage?.reload()
      if (request === projectOpenRequest) selectAudioLayer(audio)
    } catch (error) {
      if (request === projectOpenRequest) notice = error.message
    } finally {
      if (notice === progress) notice = ''
      extractingAudio = ''
    }
  }
  async function openSourceCrop(id) {
    selectTimelineLayer(id)
    inspectorOpen = true
    mobileSheet = 'inspector'
    await tick()
    cropFields?.querySelector('input')?.focus()
  }
  async function toggleVisualCrop(id) {
    const request = ++cropRequest
    const project = spec.metadata
    if (cropEdit?.id === id) { cropEdit = null; return }
    const layer = layers.find(item => item.id === id)
    if (!layer || (layer.type !== 'video' && (layer.type !== 'image' || !layer.src))) return
    selectTimelineLayer(id)
    stopFrameHold()
    try {
      const source = await stage?.captureCropSource(id)
      if (request !== cropRequest || spec.metadata !== project || selected?.id !== id || screen !== 'editor' || playing) return
      if (!source) throw new Error('The source is not ready to crop.')
      cropEdit = { id, source, crop: layer.crop }
      if (viewportWidth <= 760) mobileSheet = null
    } catch (error) { if (request === cropRequest) notice = error.message }
  }
  function applyVisualCrop({ detail: edges }) {
    if (!cropEdit) return
    const { id, source, crop } = cropEdit
    cropEdit = null
    const original = normalizeCropEdges(crop)
    if (Object.keys(original).every(edge => original[edge] === edges[edge])) return
    void patchLayer({ detail: { id, changes: { crop: {
      ...crop, ...edges, sourceWidth: source.width, sourceHeight: source.height, reference: crop?.reference || original,
    } } } })
  }
  function changeSourceCrop(edge, input) {
    const dimensions = stage?.sourceDimensions(active.id)
    if (!dimensions) { notice = 'The source is not ready to crop.'; return }
    const crop = { ...active.crop, sourceWidth: dimensions.width, sourceHeight: dimensions.height }
    const max = MAX_CROP - (crop[CROP_OPPOSITE[edge]] || 0)
    crop[edge] = Math.max(0, Math.min(max, (input.valueAsNumber || 0) / 100))
    input.value = Math.round(crop[edge] * 10000) / 100
    void patchLayer({ detail: { id: active.id, changes: { crop } } })
  }
  function deleteTimelineLayer(id){
    const layer=layers.find(item=>item.id===id)
    if(!layer||!confirm('Delete this layer? You can undo this action.'))return
    stopPlayback()
    page.layers=page.layers.filter(item=>item.id!==id)
    spec.layers=page.layers
    if(selected?.id===id)selected=null
    spec={...spec}
    record()
    void tick().then(()=>stage?.reload())
  }
  async function durationChanged(event){stopPlayback();const duration=Math.max(0,Math.min(600,event.detail||0));spec.document.duration=duration;spec.timeline={duration,fps:spec.document.fps||30};spec.version='2.0';time=Math.min(time,duration);spec={...spec};record();await tick();stage?.setTime(time);await stage?.reload()}
  async function changeLayerSpeed(event){
    const {id, value} = event.detail
    const layer = page.layers.find(item => item.id === id)
    if (!layer) return
    const {duration, fps} = spec.document
    try {
      const updated = event.type === 'speed'
        ? speedLayer(layer, value, duration, fps)
        : retimeLayer(layer, value, duration, fps)
      stopPlayback()
      changeTimelineTiming({detail:{id, updated, projectDuration:duration}})
      const start = updated.timing.start
      const end = start + updated.timing.duration
      if (time >= end) time = Math.max(start, end - 1 / fps)
      await commitTimelineTiming()
    } catch (error) { notice = error.message }
  }
  async function addLayerKeyframe(){
    if(!active||!spec.document.duration)return
    const start=active.timing?.start||0
    const end=Math.min(spec.document.duration,start+(active.timing?.duration??spec.document.duration-start))
    if(time<start||time>=end){notice='Move the playhead inside the layer first.';return}
    try{
      const frames=upsertKeyframe(active,keyframeAt(active,time,spec.document.duration))
      keyframeEditingId=active.id
      await patchLayer({detail:{id:active.id,changes:{keyframes:frames}}})
    }catch(error){notice=error.message}
  }
  async function patchLayer(event){stopPlayback();const {id,changes}=event.detail;if(id===keyframeEditingId&&Array.isArray(changes.keyframes)&&!changes.keyframes.length)keyframeEditingId='';page.layers=page.layers.map(layer=>layer.id===id?{...layer,...changes}:layer);spec.layers=page.layers;spec={...spec};record();await tick();await stage?.reload()}
  async function split(event){try{stopPlayback();const index=page.layers.findIndex(layer=>layer.id===event.detail);const pieces=splitLayer(page.layers[index],time,spec.document.duration,crypto.randomUUID());page.layers.splice(index,1,...pieces);spec.groups=(spec.groups||[]).map(group=>group.layerIds.includes(pieces[0].id)?{...group,layerIds:[...group.layerIds,pieces[1].id]}:group);spec.layers=page.layers;spec={...spec};record();await tick();await stage?.reload()}catch(error){notice=error.message}}
  let models3d = [], models3dOpen = false
  async function loadModels3d(){try{const result=await api('/creative-canvas/api/models3d');if(!result.success)throw new Error(result.error);models3d=result.models;models3dOpen=true}catch(error){notice=error.message}}
  async function addModel3d(model){
    try {
    notice='Checking publication in 3D Maker…'
    const resolved=await api('/creative-canvas/api/models3d/resolve',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({projectId:model.id,sourceId:model.sourceId,revision:model.revision})})
    if(!resolved.success)throw new Error(resolved.error||'Publication unavailable')
    const publication=resolved.model
    const layer={id:crypto.randomUUID(),type:'model3d',value:publication.name,model3d:{protocol:'thinkiac.model3d/v1',projectId:publication.projectId,revision:publication.revision,document:publication.document,publication:{...publication.publication,sourceId:publication.sourceId,clipId:''},pose:{x:0,y:0,z:0,rx:0,ry:0,rz:0,scale:1}},x:.5,y:.5,scale:.65,opacity:1,rotation:0,timing:{start:time,duration:6}}
    page.layers=[...page.layers,layer];spec.layers=page.layers;spec.document.duration=Math.max(spec.document.duration||0,time+6);spec={...spec};selected=layer;record();await tick();await stage?.reload();stage?.selectLayer(layer.id);inspectorOpen=true;mobileSheet='inspector';models3dOpen=false
    notice=`Publication verified · SHA-256 ${publication.publication.assetSha256.slice(0,12)}… · choose a GLB clip in the inspector or keep the static preview`
    } catch(error) { notice=`Could not add the model: ${error.message}` }
  }
  async function updateModelMotion(key,value){
    const model3d={...active.model3d,motion:{...active.model3d.motion,[key]:key==='period'||key==='intensity'?Number(value):value}}
    page.layers=page.layers.map(layer=>layer.id===active.id?{...layer,model3d}:layer);spec.layers=page.layers;spec={...spec};record();await tick();await stage?.reload();stage?.selectLayer(selected.id)
  }
  $: modelEditorPose=active?.type==='model3d' && keyframeEditingId===active.id
    ? modelPoseAt({...active,model3d:{...active.model3d,motion:{type:'none'}}},time)
    : active?.model3d?.pose
  async function updateModelPose(key,value){
    if(keyframeEditingId===active.id&&spec.document.duration){
      const start=active.timing?.start||0
      const end=Math.min(spec.document.duration,start+(active.timing?.duration??spec.document.duration-start))
      if(time<start||time>=end){notice='Move the playhead inside the layer first.';return}
      try{
        const frame=keyframeAt(active,time,spec.document.duration)
        frame.pose={...frame.pose,[key]:Number(value)}
        await patchLayer({detail:{id:active.id,changes:{keyframes:upsertKeyframe(active,frame)}}})
      }catch(error){notice=error.message}
    }else{
      const model3d={...active.model3d,pose:{...active.model3d.pose,[key]:Number(value)}}
      await patchLayer({detail:{id:active.id,changes:{model3d}}})
    }
  }
  async function updateModelClip(value){const model3d={...active.model3d,publication:{...active.model3d.publication,clipId:value}};page.layers=page.layers.map(layer=>layer.id===active.id?{...layer,model3d}:layer);spec.layers=page.layers;spec={...spec};record();await tick();await stage?.reload();stage?.selectLayer(selected.id)}
  function setVideoCanvasSize(width,height){
    const ratio=Math.min(1,8192/Math.max(width,height))
    spec.document.width=Math.max(16,Math.round(width*ratio))
    spec.document.height=Math.max(16,Math.round(height*ratio))
    spec.metadata.template='custom'
  }

  async function fitCanvasToVideo(){
    const dimensions=stage?.videoDimensions(active?.id)
    if(!dimensions)return
    setVideoCanvasSize(dimensions.width,dimensions.height)
    await patchLayer({detail:{id:active.id,changes:{x:.5,y:.5,scale:1,rotation:0,videoFit:'contain'}}})
  }

  async function importMedia(event){
    const file=event.currentTarget.files?.[0]
    event.currentTarget.value=''
    if(!file)return
    if(file.size>24*1024*1024){notice='Use media up to 24 MB';return}
    const type=file.type.startsWith('video/')?'video':'audio'
    const element=document.createElement(type)
    try{
      const src=await new Promise((resolve,reject)=>{
        const reader=new FileReader()
        reader.onload=()=>resolve(reader.result)
        reader.onerror=reject
        reader.readAsDataURL(file)
      })
      await new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>reject(new Error('Could not read the media')),15000)
        element.onloadedmetadata=()=>{clearTimeout(timer);resolve()}
        element.onerror=()=>{clearTimeout(timer);reject(new Error('Unsupported media format'))}
        element.src=src
      })
      const length=element.duration
      if(!Number.isFinite(length)||length<=0||time>=600)throw new Error('Invalid duration for the current playhead position')
      if(type==='video'&&element.videoWidth&&element.videoHeight&&!page.layers.length&&!spec.document.duration){
        setVideoCanvasSize(element.videoWidth,element.videoHeight)
      }
      const layer={
        id:crypto.randomUUID(),type,src,value:file.name,scale:1,x:.5,y:.5,opacity:1,rotation:0,
        ...(type==='video'?{videoFit:'contain'}:{}),
        timing:{start:time,duration:Math.min(length,600-time),offset:0},volume:1,
      }
      page.layers=[...page.layers,layer]
      spec.layers=page.layers
      spec.document.duration=Math.max(spec.document.duration||0,time+layer.timing.duration)
      spec.timeline={duration:spec.document.duration,fps:spec.document.fps||30}
      spec.version='2.0'
      spec={...spec}
      if(type==='audio')selectAudioLayer(layer)
      record()
      mobileSheet=null
      await tick()
      await stage?.reload()
      if(type==='video')stage?.selectLayer(layer.id)
    }catch(error){
      notice=error.message||'Could not import media'
    }finally{
      element.removeAttribute('src')
      element.load()
    }
  }
  function ensureBrand(){if(!spec.metadata.brandKit)spec.metadata.brandKit=defaultBrandKit();return spec.metadata.brandKit}
  function changeBrand(update){spec.metadata.brandKit=normalizeBrandKit({...ensureBrand(),...update});spec={...spec};record()}
  function changeBrandColor(index,value){const colors=ensureBrand().colors.map((item,i)=>i===index?{...item,value}:item);changeBrand({colors})}
  function addBrandColor(){const kit=ensureBrand();if(kit.colors.length>=8)return;changeBrand({colors:[...kit.colors,{id:`color-${Date.now()}`,name:`Color ${kit.colors.length+1}`,value:'#777777'}]})}
  function applyBrandColor(value){if(active)update({color:value});else{canvas.background={...canvas.background,type:'solid',color:value};spec={...spec};stage?.reload();record()}}
  async function importLogo(event,slot='primary'){const file=event.currentTarget.files?.[0];event.currentTarget.value='';if(!file)return;if(!/^image\/(png|jpeg|webp|svg\+xml)$/.test(file.type)||file.size>4*1024*1024){notice='Use a PNG, JPG, WebP, or SVG logo up to 4 MB';return}const src=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=reject;reader.readAsDataURL(file)});changeBrand({logos:{...ensureBrand().logos,[slot]:src}})}
  async function addBrandLogo(slot='primary'){const src=ensureBrand().logos[slot];if(!src){logoInput?.click();return}await stage?.addImage(src);mobileSheet=null}
  async function applyWholeBrand(){if(!confirm('Apply the brand kit to the background, text, shapes, and icons? You can undo this.'))return;spec=applyBrandKit(spec,ensureBrand());selected=null;record();await tick();await stage?.reload();notice='Brand kit applied to the project'}
  function applyTextStyle(style){if(!active||active.type!=='text'){notice='Select a text layer to apply the style';return}const preset=ensureBrand().textStyles[style];update(preset)}
  function back(){projectOpenRequest++;stopFrameHold();stopPlayback();void persist();void loadProjects();screen='home';selected=null;resetPanels()}

</script>

<svelte:window on:click={()=>contextMenu=null} bind:innerWidth={viewportWidth} on:keydown={timelineKeydown} on:keyup={timelineKeyup} on:blur={stopFrameHold}/>
<svelte:head><title>Creative Canvas</title></svelte:head>
<main data-theme={theme} lang="en">
{#if screen==='home'}<ProjectHome {generator} formats={externalFormats} on:refreshGenerator={loadGenerator} on:generated={generated} {projects} {templates} {loading} {projectLoadError} {duplicatingProject} on:retry={()=>loadProjects(new URLSearchParams(window.location.search).get('project')||'')} on:create={createProject} on:open={openProject} on:duplicate={event=>duplicateProject(event.detail.project)} on:delete={removeProject} on:import={importProject}/>
{:else}<div class="editor">
<header class="topbar">
  <div class="left">
    <button class="icon" on:click={back} aria-label="Back to projects" title="Back to projects">{@html lucideIcon('arrow-left')}</button>
    <div class="project-title">
      <input bind:value={spec.document.name} on:input={()=>{spec.metadata.name=spec.document.name;record()}} aria-label="Project name">
      <span aria-live="polite">{saveState}</span>
    </div>
  </div>
  <div class="actions">
    <button class="icon history-action" on:click={undo} disabled={history.length<2} aria-label="Undo" title="Undo">{@html lucideIcon('undo-2')}</button>
    <button class="icon history-action" on:click={redo} disabled={!future.length} aria-label="Redo" title="Redo">{@html lucideIcon('redo-2')}</button>
    <div class="project-menu">
      <button class="icon" aria-label="More actions" title="More actions" aria-expanded={projectMenuOpen} on:click={()=>projectMenuOpen=!projectMenuOpen}>{@html lucideIcon('ellipsis')}</button>
      {#if projectMenuOpen}
        <button class="menu-backdrop" aria-label="Close menu" on:click={closeProjectMenu}></button>
        <div class="project-options">
          <button class="menu-history" on:click={()=>runProjectAction(undo)} disabled={history.length<2}>Undo</button>
          <button class="menu-history" on:click={()=>runProjectAction(redo)} disabled={!future.length}>Redo</button>
          <button on:click={()=>runProjectAction(openCanvasSize)}>Canvas size</button>
          <button on:click={()=>runProjectAction(()=>showPanel('ai'))}>Edit with AI</button>
          {#each headerActions as action}
            <button title={action.title} disabled={analyzingAudio} on:click={()=>runProjectAction(()=>runHeaderAction(action))}>{analyzingAudio&&action.id==='audio-transcript'?'Analyzing…':action.label}</button>
          {/each}
          {#if spec.metadata.transcript?.words?.length}
            <button on:click={()=>runProjectAction(addTranscriptCaptions)}>Add captions</button>
          {/if}
          <button disabled={duplicatingProject} on:click={()=>runProjectAction(duplicateProject)}>Duplicate project</button>
          <button on:click={()=>runProjectAction(deleteCurrent)}>Delete project</button>
        </div>
      {/if}
    </div>
    <button class="primary export-button" bind:this={exportButton} aria-label="Export" title="Export" disabled={exporting} on:click={openExport}>{@html lucideIcon('share-2')}<span>Export</span></button>
  </div>
</header>
<section aria-label="Workspace" class="workspace" class:with-library={libraryOpen} class:with-inspector={inspectorOpen} class:with-sheet={mobileSheet!==null}>
    <nav class="tools" aria-label="Editor tools">
      {#each tools as tool}
        {@const open = tool.id==='properties'?inspectorOpen:libraryOpen&&(tool.id==='add'?panel!=='layers'&&panel!=='ai':panel===tool.id)}
        <button class:active={open} aria-label={tool.label} aria-expanded={open} on:click={()=>showPanel(tool.id)}>
          {@html lucideIcon(tool.icon)}<span>{tool.id==='ai'?'AI':tool.label}</span>
        </button>
      {/each}
    </nav>
    <aside class:mobile-open={mobileSheet==='library'} class:panel-visible={libraryOpen} class="library">
      <button class="panel-close" aria-label="Close tools" on:click={()=>closePanel('library')}>{@html lucideIcon('x')}</button>
      {#if panel==='ai'}<div class="ai-panel"><div class="ai-heading"><h2>Edit with AI</h2><p>Describe a change and review it before applying.</p></div><label>Model<select aria-label="AI model" value={selectedAiModel} on:change={e=>chooseAiModel(e.currentTarget.value)} disabled={aiEditing||aiProvidersLoading}><option value="">{aiProvidersLoading?'Loading models…':'Automatic'}</option>{#each aiProviders as provider}<optgroup label={provider.label}><option value={JSON.stringify([provider.id,''])}>Provider default</option>{#each provider.models as model}<option value={JSON.stringify([provider.id,model.id])}>{model.name}</option>{/each}</optgroup>{/each}</select></label><div class="ai-scope"><span>Editing</span><strong>{selectedIds.length ? `${selectedIds.length} selected element(s)` : focusedGroup ? focusedGroup.name : 'All elements'}</strong></div><label>What would you like to change?<textarea bind:value={aiPrompt} maxlength="2000" rows="5" placeholder="e.g. Make the title larger and add a fade-in animation"></textarea></label><button class="primary ai-generate" disabled={aiEditing||aiPreviewBusy||!aiPrompt.trim()} on:click={applyAiEdit}>{aiEditing?'Preparing proposal…':'Generate proposal'}</button>
      {#if aiProposal}
        <section class="ai-review" aria-label="AI proposal">
          <h3>Proposed changes</h3>
          {#if aiProposal.model}<small>Model: {aiProposal.model}</small>{/if}
          {#if aiProposal.frameTimes.length}<small>Frames sent: {aiProposal.frameTimes.map(value=>`${value.toFixed(2)}s`).join(', ')}</small>{/if}
          <ul>{#each aiProposal.operations as operation}<li><strong>{operation.action}{operation.id ? ` · ${operation.id}` : ''}</strong>{#if operation.changes || operation.layer || operation.keyframes}<code>{JSON.stringify(operation.changes || operation.layer || operation.keyframes, null, 2)}</code>{:else if operation.action==='move'}<code>Position: {operation.index+1}</code>{/if}</li>{/each}</ul>
          <div class="ai-previews">
            <figure><figcaption>Before · {aiProposal.previewTime.toFixed(2)}s</figcaption><img src={aiProposal.before} alt="Current composition before the proposed edit"></figure>
            <figure><figcaption>After · {aiProposal.previewTime.toFixed(2)}s</figcaption><img src={aiProposal.after} alt="Composition with the proposed edit"></figure>
          </div>
          {#if aiProposal.refreshed}<p role="status">The project changed. Review the updated preview before applying.</p>{/if}
          {#if aiProposal.conflicts.length}<p role="alert">These changes conflict with your edits: {aiProposal.conflicts.join(', ')}. Generate a new proposal to continue.</p>{/if}
          <div class="ai-review-actions">
            <button class="primary" disabled={aiPreviewBusy||aiProposal.conflicts.length>0} on:click={acceptAiProposal}>{aiPreviewBusy?'Updating preview…':'Apply proposal'}</button>
            <button disabled={aiPreviewBusy} on:click={()=>aiProposal=null}>Discard</button>
          </div>
        </section>
      {/if}{#if htmlAvailable}<button on:click={()=>{openHtml();htmlMode='generate'}}>Generate HTML</button>{/if}<small>The edit preserves your media and updates the composition.</small></div>
      {:else if panel==='add'}
        <h2>Add</h2>
        <div class="asset-list">
          <button class="asset" on:click={addText}>{@html lucideIcon('type')}<strong>Text</strong></button>
          <label class="asset photo">
            <input aria-label="Upload image" type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" on:change={addPhoto}>
            {@html lucideIcon('image')}<strong>Image</strong>
          </label>
          <label class="asset photo">
            <input aria-label="Upload video or audio" type="file" accept="video/mp4,video/webm,audio/mpeg,audio/wav,audio/ogg,audio/mp4" on:change={importMedia}>
            {@html lucideIcon('film')}<strong>Video or audio</strong>
          </label>
          {#each layerEditors as editor (editor.id)}
            <button class="asset" on:click={() => openLayerEditor(editor)}>{@html lucideIcon('box')}<strong>{editor.label}</strong></button>
          {/each}
          {#if htmlAvailable}<button class="asset" on:click={()=>openHtml()}>{@html lucideIcon('code')}<strong>HTML</strong></button>{/if}
          <button class="asset" on:click={addZoom}>{@html lucideIcon('zoom-in')}<strong>Zoom effect</strong></button>
          <button class="asset" on:click={()=>showPanel('icons')}>{@html lucideIcon('shapes')}<strong>Icons</strong></button>
        </div>
        <h3>Shapes</h3>
        <div class="shapes">
          <button on:click={()=>addShape('rounded-square')} aria-label="Rounded rectangle" title="Rounded rectangle">{@html lucideIcon('square-round-corner')}</button>
          <button on:click={()=>addShape('square')} aria-label="Rectangle" title="Rectangle">{@html lucideIcon('square')}</button>
          <button on:click={()=>addShape('circle')} aria-label="Circle" title="Circle">{@html lucideIcon('circle')}</button>
        </div>
        <h3>Project resources</h3>
        <div class="asset-list">
          <button class="asset" on:click={()=>showPanel('brand')}>{@html lucideIcon('palette')}<strong>Brand Kit</strong></button>

          <button class="asset" aria-expanded={models3dOpen} on:click={loadModels3d}>{@html lucideIcon('box')}<strong>3D Maker model</strong></button>
          {#if models3dOpen}
            {#each models3d as model}<button class="asset" on:click={()=>addModel3d(model)}>{model.name} · v{model.revision}</button>{/each}
            {#if !models3d.length}<p>No models in 3D Maker.</p>{/if}
          {/if}
          {#each sources as source}
            <button class="asset source-launch" on:click={()=>openSource(source)}>{@html lucideIcon('music')}<div><strong>{source.label}</strong><small>{source.description}</small></div></button>
          {/each}
          {#each externalFormats.filter(format=>format.kind==='element') as format}
            <button class="asset narration-launch" on:click={()=>showPanel(`element:${format.package}:${format.id}`)}>{@html lucideIcon('plug')}<div><strong>{format.label}</strong><small>{format.description}</small></div></button>
          {/each}
        </div>
      {:else if panel.startsWith('source:')}<div class="source-panel"><h2>{activeSource()?.label || 'Audio source'}</h2><p>Audio will be added at the playhead: {time.toFixed(1)}s.</p><form class="search" on:submit|preventDefault={()=>searchSource(activeSource())}><input bind:value={sourceQuery} maxlength="100" placeholder="Search memes, effects, or reactions" aria-label="Search sounds"><button disabled={sourceLoading}>{sourceLoading?'Searching…':'Search'}</button></form>{#if sourceNotice}<small class="source-note">{sourceNotice}</small>{/if}{#if sourcePreview}<audio class="source-preview" controls autoplay src={sourcePreview}>Your browser cannot play this preview.</audio>{/if}<div class="source-results">{#each sourceResults as item}<article><div><strong>{item.title}</strong><small>Myinstants</small></div><div class="source-actions"><button aria-label={`Listen ${item.title}`} on:click={()=>previewSource(item)}>{sourcePreview===item.audioUrl?'Close preview':'Listen'}</button><button class="primary" disabled={!!sourceAdding} on:click={()=>addSourceAudio(activeSource(),item)}>{sourceAdding===item.audioUrl?'Adding…':'Add'}</button></div></article>{/each}</div></div>
      {:else if panel.startsWith('element:')}<h2>{externalFormats.find(format=>`element:${format.package}:${format.id}`===panel)?.label || 'Element'}</h2>{#if externalFormats.find(format=>`element:${format.package}:${format.id}`===panel)?.capabilities?.includes('motion-canvas')}<MotionElementForm format={externalFormats.find(format=>`element:${format.package}:${format.id}`===panel) || {}} on:generated={insertMotionElement}/>{:else}<NarrationForm {generator} format={externalFormats.find(format=>`element:${format.package}:${format.id}`===panel) || {}} on:generated={insertNarration}/>{/if}
      {:else if panel==='html'}<div class="html-tool"><div class="html-heading"><h2>{htmlEditingId?'Edit HTML':'HTML'}</h2><p>Create a visual layer from a complete HTML document.</p></div><div class="html-tabs" role="group" aria-label="HTML creation method"><button class:active={htmlMode==='insert'} aria-pressed={htmlMode==='insert'} on:click={()=>htmlMode='insert'}>Insert HTML</button>{#if htmlAvailable}<button class:active={htmlMode==='generate'} aria-pressed={htmlMode==='generate'} on:click={()=>htmlMode='generate'}>Generate</button>{/if}</div>{#if htmlMode==='generate'}<label>Model<select aria-label="HTML generation model" bind:value={htmlChoice} disabled={htmlBusy||aiProvidersLoading}><option value="">{aiProvidersLoading?'Loading models…':'Automatic'}</option>{#each aiProviders as provider}<optgroup label={provider.label}><option value={JSON.stringify([provider.id,''])}>Provider default</option>{#each provider.models as model}<option value={JSON.stringify([provider.id,model.id])}>{model.name}</option>{/each}</optgroup>{/each}</select></label><label>What would you like to create?<textarea aria-label="HTML generation prompt" bind:value={htmlPrompt} maxlength="4000" rows="5" placeholder="Describe the visual you want to create"></textarea></label><button class="primary" disabled={htmlBusy||!htmlPrompt.trim()} on:click={generateHtml}>{htmlBusy?'Generating…':'Generate HTML'}</button>{:else}<label>HTML document<textarea class="html-code" aria-label="HTML document" bind:value={htmlCode} on:input={resetHtmlPreview} maxlength="1000000" rows="12" spellcheck="false" placeholder="<!doctype html>
<html>…</html>"></textarea></label><p class="html-help">Public script and style imports are supported. To sync JavaScript animation with the timeline, define <code>window.renderFrame(timeSeconds)</code>.</p>{#if !htmlEditingId}<label>Duration (seconds)<input aria-label="HTML duration" type="number" min="1" max="600" step=".1" bind:value={htmlDuration} on:input={resetHtmlPreview}></label>{/if}<div class="html-actions"><button disabled={htmlBusy||htmlRendering||!htmlCode.trim()} on:click={previewHtml}>Preview</button><button class="primary" disabled={htmlBusy||!htmlCode.trim()} on:click={saveHtml}>{htmlEditingId?'Save changes':'Add to timeline'}</button></div>{/if}{#if htmlNotice}<p class="html-notice" role="status">{htmlNotice}</p>{/if}{#if htmlRendering}<div class="html-preview html-rendering" role="status" style:aspect-ratio={spec.document.width / spec.document.height}>Rendering HTML…</div>{:else if htmlPreview}<div class="html-preview"><video src={htmlPreview} aria-label="HTML preview" controls muted playsinline></video></div>{/if}</div>
      {:else if panel==='icons'}<h2>Icons</h2><div class="search"><input bind:value={query} on:input={searchIcons} aria-label="Search icons" placeholder="Search icons"></div><div class="icon-grid">{#each icons as item}<button on:click={()=>addIcon(item)} aria-label={`Add ${item.name}`} title={item.name}>{@html item.svg}</button>{/each}</div>
      {:else if panel==='brand'}<div><div class="brand-heading"><div><h2>Brand Kit</h2><small>Project brand identity</small></div><label class="strict"><input type="checkbox" checked={ensureBrand().strict} on:change={e=>changeBrand({strict:e.currentTarget.checked})}>Strict</label></div><label class="brand-name">Name<input value={ensureBrand().name} maxlength="80" on:change={e=>changeBrand({name:e.currentTarget.value})}></label><h3>Palette</h3><div class="brand-colors">{#each ensureBrand().colors as item,index}<button class="brand-color" title={`Apply ${item.name}`} on:click={()=>applyBrandColor(item.value)}><span style={`background:${item.value}`}></span><small>{item.name}</small><input aria-label={`Edit ${item.name}`} type="color" value={item.value} on:click|stopPropagation on:input={e=>changeBrandColor(index,e.currentTarget.value)}></button>{/each}<button class="add-color" on:click={addBrandColor} disabled={ensureBrand().colors.length>=8}>+</button></div><h3>Text styles</h3><div class="text-presets"><button on:click={()=>applyTextStyle('title')}><strong>Title</strong><small>Ubuntu 700</small></button><button on:click={()=>applyTextStyle('subtitle')}><strong>Subtitle</strong><small>Ubuntu 500</small></button><button on:click={()=>applyTextStyle('body')}><strong>Body</strong><small>Ubuntu 400</small></button></div><h3>Logo</h3><input bind:this={logoInput} class="hidden-file" type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" on:change={e=>importLogo(e,'primary')}>{#if ensureBrand().logos.primary}<div class="logo-card"><img src={ensureBrand().logos.primary} alt="Primary logo"><div><button on:click={()=>addBrandLogo('primary')}>Add to canvas</button><button on:click={()=>logoInput?.click()}>Replace</button></div></div>{:else}<button class="asset" on:click={()=>logoInput?.click()}><div><strong>Upload logo</strong><small>PNG, JPG, WebP ou SVG</small></div></button>{/if}<button class="apply-brand" on:click={applyWholeBrand}>Apply brand kit to project</button><small class="brand-note">You can undo changes made to the project.</small></div>
      {:else}
        <h2>Layers</h2>
        {#if focusedGroup}<div class="group-actions"><button on:click={renameGroup}>Rename</button><button on:click={removeGroup}>Delete group</button></div>{/if}
        {#if selectedIds.length>1}<button class="group-action" on:click={groupSelection}>Group {selectedIds.length} selected · Ctrl+G</button>{/if}
        {#if selectedIds.length > 1 || focusedGroup?.layerIds.length > 1}
          <div class="selection-layout">
            <div class="selection-align" role="group" aria-label="Align selected elements">
              {#each alignments as alignment}
                <button class="icon" aria-label={alignment.label} title={alignment.label} disabled={playing} on:click={()=>arrangeSelection(alignment.id)}>{@html lucideIcon(alignment.icon)}</button>
              {/each}
            </div>
            <label>Gap (px)<input type="number" min="0" step="1" bind:value={selectionGap}></label>
            <div class="group-actions">
              <button disabled={playing} on:click={()=>arrangeSelection('space-x')}>Space horizontally</button>
              <button disabled={playing} on:click={()=>arrangeSelection('space-y')}>Space vertically</button>
            </div>
          </div>
        {/if}
        {#if !layers.length}<p>Add an element to get started.</p>{/if}
        <div class="layer-list">
          {#each [...scopedLayers].reverse() as layer (layer.id)}
            <div class:active={selectedIds.includes(layer.id)} class="layer-row">
              <button class="layer-select" aria-pressed={selectedIds.includes(layer.id)} on:click={e=>toggleLayerSelection(e,layer.id)}>
                {@html lucideIcon(layerIcons[layer.type]||'layers')}
                <span class="layer-name" title={layer.trackName||layer.value||layer.icon||layerLabels[layer.type]||'Layer'}>{layer.trackName||layer.value||layer.icon||layerLabels[layer.type]||'Layer'}</span>
              </button>
              <button class="layer-action" on:click={()=>stage?.moveLayer(layer.id,'up')} aria-label="Bring layer forward" title="Bring forward">{@html lucideIcon('arrow-up')}</button>
              <button class="layer-action" on:click={()=>stage?.moveLayer(layer.id,'down')} aria-label="Send layer backward" title="Send backward">{@html lucideIcon('arrow-down')}</button>
              <button class="layer-action" on:click={()=>deleteLayer(layer)} aria-label="Delete layer" title="Delete layer">{@html lucideIcon('x')}</button>
            </div>
          {/each}
        </div>
      {/if}
    </aside>
    <div class="stage-wrap" on:contextmenu={event=>cropEdit?event.preventDefault():openContext(event)} role="presentation">
      <CanvasStage bind:this={stage} {spec} {time} {playing} {keyframeEditingId} {selectedZoom} {scopeIds} cropping={!!cropEdit} on:cropsource={event=>toggleVisualCrop(event.detail)} on:zoompan={panZoom} on:zoomcommit={record} on:change={canvasChanged} on:select={(e)=>{selected=e.detail.layer;selectedIds=e.detail.ids||[];if(e.detail.layer||selectedIds.length)selectedZoomId=''}} on:error={(e)=>notice=e.detail.message}/>
      {#if cropEdit}
        {#key cropEdit.id}
          <SourceCrop source={cropEdit.source} crop={cropEdit.crop} on:cancel={()=>cropEdit=null} on:apply={applyVisualCrop}/>
        {/key}
      {/if}
    </div>
    <aside class:mobile-open={mobileSheet==='inspector'} class:panel-visible={inspectorOpen} class="inspector"><button class="panel-close" aria-label="Close settings" on:click={()=>closePanel('inspector')}>{@html lucideIcon('x')}</button><header><small>{selectedZoom?'Global effect':active?'Selected element':'Page'}</small><h2>{selectedZoom?'Zoom':active?(layerLabels[active.type]||'Layer'):'Canvas properties'}</h2></header>{#if selectedZoom}<div class="zoom-settings">
      <div class="zoom-intro">Drag the preview to adjust the framing.</div>
      <div class="fields"><label class="wide">Zoom (%)<input aria-label="Zoom percentage" type="number" min="100" max="800" step="5" value={Math.round((selectedZoom.keyframes?.length ? zoomAtTime([{...selectedZoom,enter:0,exit:0}],time).zoom : selectedZoom.zoom)*100)} on:change={e=>changeZoom(e.target.value)}></label></div>
      <section class="zoom-section"><div class="zoom-section-heading"><h3>Transitions</h3><span>seconds</span></div><div class="fields"><label>Fade in<input aria-label="Zoom fade in" type="number" min="0" max="30" step=".1" value={selectedZoom.enter} on:change={e=>patchZoom({enter:Math.max(0,Math.min(30,Number(e.target.value)||0))})}></label><label>Fade out<input aria-label="Zoom fade out" type="number" min="0" max="30" step=".1" value={selectedZoom.exit} on:change={e=>patchZoom({exit:Math.max(0,Math.min(30,Number(e.target.value)||0))})}></label></div></section>
      <section class="zoom-section"><div class="zoom-section-heading"><h3>Keyframes</h3><span>{(selectedZoom.keyframes||[]).length}</span></div><p>Animate zoom and framing over time.</p><button class="zoom-add" on:click={addZoomKeyframe}>+ Add keyframe at {time.toFixed(2)}s</button>{#if selectedZoom.keyframes?.length}<div class="zoom-keyframes">{#each selectedZoom.keyframes as frame}<div class="zoom-keyframe"><button class="zoom-keyframe-time" on:click={()=>seek(selectedZoom.start+frame.time)}><span>◆</span> {(selectedZoom.start+frame.time).toFixed(2)}s</button><span>{Math.round(frame.zoom*100)}%</span><button class="zoom-keyframe-delete" aria-label={`Delete keyframe at ${(selectedZoom.start+frame.time).toFixed(2)} seconds`} on:click={()=>patchZoom({keyframes:selectedZoom.keyframes.filter(item=>item!==frame)})}>×</button></div>{/each}</div>{:else}<small class="zoom-empty">No keyframes yet. The framing stays the same throughout this effect.</small>{/if}</section>
      <div class="zoom-actions"><button on:click={()=>{selectedZoomId='';void tick().then(()=>stage?.setTime(time))}}>Done framing</button><button class="zoom-delete" on:click={deleteZoom}>Delete effect</button></div>
    </div>{:else if active}{#if active.type !== 'audio'}<div class="fields">
      {#each layerEditors.filter(editor => active.type === 'image' && Object.hasOwn(active.extensions || {}, editor.id)) as editor (editor.id)}
        <button class="wide" on:click={() => openLayerEditor(editor, active)}>Edit {editor.label}</button>
      {/each}
      {#if active.type==='scene' && active.scene?.engine==='web-html'}<button class="wide resize-action" on:click={()=>openHtml(active)}>Edit HTML</button>{/if}
      {#if active.type==='video'}
        <label class="wide">Framing
          <select value={active.videoFit||'width'} on:change={e=>patchLayer({detail:{id:active.id,changes:{videoFit:e.target.value}}})}>
            <option value="width">Fit to width</option>
            <option value="contain">Show entire video</option>
            <option value="cover">Fill canvas (crop)</option>
          </select>
        </label>
        <button class="resize-action wide" on:click={fitCanvasToVideo}>Resize canvas to video</button>
      {/if}
      {#if active.type==='model3d'}{#if active.model3d.publication?.clips?.length}<label class="wide">GLB clip<select value={active.model3d.publication.clipId||''} on:change={e=>updateModelClip(e.target.value)}><option value="">Static preview</option>{#each active.model3d.publication.clips as clip}<option value={clip.id}>{clip.id} · {clip.duration.toFixed(2)} s</option>{/each}</select></label><small class="wide">The published clip is sampled at the layer’s local time.</small>{/if}<label class="wide">3D motion<select value={active.model3d.motion?.type||'none'} on:change={e=>updateModelMotion('type',e.target.value)}><option value="none">Keyframes only</option><option value="spin">Continuous spin</option><option value="float">Float</option><option value="swing">Swing</option><option value="orbit">Local orbit</option></select></label><label>Period (s)<input type="number" min=".0125" max="60" step=".0125" value={active.model3d.motion?.period||4} on:change={e=>updateModelMotion('period',e.target.value)}></label><label>Intensity<input type="number" min="0" max="2" step=".1" value={active.model3d.motion?.intensity??1} on:change={e=>updateModelMotion('intensity',e.target.value)}></label><label>Spin axis<select value={active.model3d.motion?.axis||'z'} on:change={e=>updateModelMotion('axis',e.target.value)}>{#each ['x','y','z'] as axis}<option value={axis}>{axis.toUpperCase()}</option>{/each}</select></label>{#each ['x','y','z','rx','ry','rz','scale'] as axis}<label>{axis.startsWith('r')?`Rotation ${axis.slice(1).toUpperCase()} (°)`:axis==='scale'?'3D scale':`Position ${axis.toUpperCase()} (radii)`}<input type="number" step={axis.startsWith('r')?15:.1} value={modelEditorPose[axis]} on:change={e=>updateModelPose(axis,e.target.value)}></label>{/each}{/if}{#if active.type==='text'}<label class="wide">Text<textarea value={active.value} on:input={(e)=>update({value:e.target.value})}></textarea></label><label class="wide">Alignment<select value={active.textAlign||'center'} on:change={(e)=>update({textAlign:e.target.value})}><option value="left">Left</option><option value="center">Center</option><option value="right">Right</option><option value="justify">Justify</option></select></label><label>Font size (px)<input type="number" min="1" max="2048" value={active.fontSize||Math.min(spec.document.width,spec.document.height)*active.scale*.28} on:change={(e)=>update({fontSize:e.target.value})}></label><label>Text box width<input type="number" min=".01" max="2" step=".01" value={active.textWidth||.8} on:change={(e)=>update({textWidth:e.target.value})}></label><label>Line height<input type="number" min=".5" max="3" step=".05" value={active.lineHeight||1.16} on:change={(e)=>update({lineHeight:e.target.value})}></label><label>Letter spacing<input type="number" min="-.1" max=".3" step=".01" value={active.letterSpacing||0} on:change={(e)=>update({letterSpacing:e.target.value})}></label>{/if}{#if active.type === 'iconify'}
        {@const outlined = active.icon?.startsWith('lucide:')}
        <div class="wide color-field">
          <span>Outline</span>
          <ColorPicker value={outlined ? active.color : active.iconStroke || '#111111'} label="Outline color" on:change={e=>update(outlined ? {color:e.detail} : {iconStroke:e.detail})}/>
          {#if !outlined && active.iconStroke}<button on:click={()=>update({iconStroke:null})}>Remove outline</button>{/if}
        </div>
        <div class="wide color-field">
          <span>Fill</span>
          <ColorPicker value={outlined ? active.iconFill || '#ffffff' : active.color} label="Fill color" on:change={e=>update(outlined ? {iconFill:e.detail} : {color:e.detail})}/>
          {#if outlined && active.iconFill}<button on:click={()=>update({iconFill:null})}>Clear fill</button>{/if}
        </div>
      {:else if active.type !== 'scene'}
        <div class="wide color-field"><span>Color</span><ColorPicker value={active.color} label="Color" on:change={e=>update({color:e.detail})}/></div>
      {/if}<label>Opacity<input type="range" min="0" max="1" step=".01" value={editorPose.opacity} on:input={(e)=>update({opacity:e.target.value})}></label><label>Rotation<input type="number" value={editorPose.rotation} on:change={(e)=>update({rotation:e.target.value})}></label>{#if active.type==='shape'}<label>Corners<input type="range" min="0" max=".5" step=".01" value={active.radius} on:input={(e)=>update({radius:e.target.value})}></label>{/if}</div>{/if}<div class="object-actions"><button on:click={duplicateSelectedLayer}>Duplicate</button><button on:click={()=>deleteLayer(active)}>Delete</button></div>{:else}<div class="fields"><div class="wide color-field"><span>Background</span><ColorPicker value={canvas.background.color} label="Background" on:change={e=>{canvas.background.color=e.detail;spec={...spec};stage.reload();record()}}/></div></div>{/if}
      {#if !active && !selectedZoom}
        <form class="fields dimensions" on:submit|preventDefault={submitCanvasSize}>
          <label>Width (px)<input bind:this={widthField} name="width" type="number" min="16" max="8192" required value={spec.document.width}></label>
          <label>Height (px)<input name="height" type="number" min="16" max="8192" required value={spec.document.height}></label>
          <button class="resize-action wide">Apply size</button>
        </form>
      {:else if active}
        {#if active.type !== 'audio' && (spec.zoomEffects?.length || active.ignoreZoom)}
          <label class="zoom-layer-option">
            <input type="checkbox" checked={active.ignoreZoom === true} on:change={e=>patchLayer({detail:{id:active.id,changes:{ignoreZoom:e.currentTarget.checked}}})}>
            <span>Keep outside zoom</span>
          </label>
        {/if}
        {#if active.type === 'video' || (active.type === 'image' && active.src)}
          <section bind:this={cropFields} aria-label="Crop source">
            <h3>Crop source</h3>
            <div class="fields">
              <button class="wide resize-action crop-toggle" aria-pressed={cropEdit?.id===active.id} on:click={()=>toggleVisualCrop(active.id)}>{cropEdit?.id===active.id?'Crop active':'Activate crop'}</button>
              {#each [['left', 'Left'], ['right', 'Right'], ['top', 'Top'], ['bottom', 'Bottom']] as [edge, label]}
                <label>{label} (%)<input type="number" disabled={!!cropEdit} min="0" max={Math.round((MAX_CROP - (active.crop?.[CROP_OPPOSITE[edge]] || 0)) * 10000) / 100} step="any" value={Math.round((active.crop?.[edge] || 0) * 10000) / 100} on:change={e=>changeSourceCrop(edge,e.currentTarget)}></label>
              {/each}
              {#if hasSourceCrop(active.crop)}
                <button class="wide resize-action" disabled={!!cropEdit} on:click={()=>patchLayer({detail:{id:active.id,changes:{crop:{...active.crop,left:0,right:0,top:0,bottom:0,reference:undefined}}}})}>Reset crop</button>
              {/if}
            </div>
          </section>
        {/if}
        {#if spec.document.duration}
          <LayerTiming layer={active} {time} duration={spec.document.duration} keyframeEditing={keyframeEditingId===active.id} on:change={patchLayer} fps={spec.document.fps} on:speed={changeLayerSpeed} on:length={changeLayerSpeed} on:seek={e=>seek(e.detail)} on:split={split} on:keyframe={addLayerKeyframe} on:finish={()=>keyframeEditingId=''}/>
        {/if}
        <h3>Align to canvas</h3>
        <div class="align-actions">
          {#each alignments as alignment}
            <button class="icon" aria-label={alignment.label} title={alignment.label} on:click={()=>stage?.align(alignment.id)}>{@html lucideIcon(alignment.icon)}</button>
          {/each}
        </div>
      {/if}
    </aside>
  </section><Timeline bind:this={timeline} spec={{...spec,layers:scopedLayers}} {time} {playing} {selectedIds} {selectedZoomId} {focusedGroupId} on:focusgroup={e=>focusGroup(e.detail)} on:context={e=>openContext(e.detail)} on:selectzoom={e=>selectZoom(e.detail)} on:zoomtiming={zoomTiming} on:zoomcommit={record} on:duration={durationChanged} on:play={play} on:seek={e=>seek(e.detail)} on:select={e=>selectTimelineLayer(e.detail,false)} on:toggle={e=>toggleSelectedLayer(e.detail)} on:reorder={moveTrack} on:rename={renameTrack} {extractingAudio} on:extractaudio={e=>separateTrackAudio(e.detail)} on:cropsource={e=>openSourceCrop(e.detail)} on:change={patchLayer} on:fps={e=>{spec.document.fps=e.detail;spec={...spec};record()}} on:timing={changeTimelineTiming} on:commit={commitTimelineTiming} on:delete={e=>deleteTimelineLayer(e.detail)} on:split={split}/>
  {#if contextMenu}<div class="canvas-context" role="menu" tabindex="-1" on:keydown={e=>{if(e.key==='Escape')contextMenu=null}} style:left={`${contextMenu.x}px`} style:top={`${contextMenu.y}px`} on:click|stopPropagation><button role="menuitem" disabled={selectedIds.length<2} on:click={groupSelection}>Group selection <small>Ctrl+G</small></button><button role="menuitem" disabled={!selectedIds.length} on:click={splitSelection}>Split at playhead</button><button role="menuitem" disabled={!selectedIds.length} on:click={deleteSelection}>Delete selection</button></div>{/if}
  <nav class="mobile-tools" aria-label="Editor tools">
    {#each tools.filter(tool=>tool.mobile) as tool}
      {@const open = tool.id==='properties'?mobileSheet==='inspector':mobileSheet==='library'&&(tool.id==='layers'?panel==='layers':panel!=='layers')}
      <button class:active={open} aria-expanded={open} on:click={()=>showPanel(tool.id)}>
        {@html lucideIcon(tool.icon)}<span>{tool.id==='properties'&&active?'Edit layer':tool.label}</span>
      </button>
    {/each}
  </nav>
</div>{/if}
{#if layerEditor}
  <LayerEditor editor={layerEditor.editor} layer={layerEditor.layer} documentSize={spec.document} {theme}
    on:apply={applyLayerEditor} on:close={() => layerEditor = null}/>
{/if}
{#if exportModalOpen}
  <dialog class="export-modal" aria-labelledby="export-title" use:showExportDialog on:cancel={cancelExport}>
    <header class="modal-heading">
      <h2 id="export-title">Export project</h2>
      <button class="icon" aria-label="Close export" disabled={exporting} on:click={closeExport}>{@html lucideIcon('x')}</button>
    </header>
    {#if exporting}
      <div class="export-progress" role="status">
        <i></i>
        <strong>Generating your file…</strong>
        <span>Video exports may take a moment.</span>
      </div>
    {:else if exportPath}
      <div class="export-ready">
        <div>
          <strong>File ready</strong>
          <p>{exportFormat === 'gif' ? 'Download the GIF or copy its public link.' : 'Preview and public link.'}</p>
        </div>
        {#if ['mp4','webm'].includes(exportFormat)}
          <!-- svelte-ignore a11y-media-has-caption -->
          <video class="export-preview" controls src={exportPath}>Your browser cannot display this preview.</video>
        {:else if exportFormat === 'gif' && exportPreviewUrl}
          <img class="export-preview" src={exportPreviewUrl} alt="First frame of the exported GIF">
        {:else if ['png','webp','svg'].includes(exportFormat)}
          <img class="export-preview" src={exportPath} alt="Export preview">
        {/if}
        {#if exportFormat === 'gif'}
          <a href={exportPath} download>Download GIF</a>
        {:else}
          <a href={exportPath} target="_blank" rel="noreferrer">Open file</a>
        {/if}
        <code>{exportPath}</code>
        <button class="sequence-add" on:click={()=>exportPath=''}>Export again</button>
      </div>
    {:else}
      <div class="format-options" role="group" aria-label="Export format">
        {#each exportOptions as option}
          <button class:chosen={exportFormat===option.id} aria-pressed={exportFormat===option.id} on:click={()=>exportFormat=option.id}>
            <strong>{option.label}</strong>
            <small>{option.description}</small>
          </button>
        {/each}
      </div>
      <details class="export-sequence">
        <summary>Add projects to the sequence</summary>
        <div class="sequence-group">
          <strong>Before the current project</strong>
          {#each beforeProjectIds as id,index}
            <div class="sequence-item">
              <select aria-label={`Project before ${index+1}`} value={id} on:change={event=>updateSequence('before',index,event.currentTarget.value)}>
                {#each sequenceProjects as project}<option value={project.id}>{project.name}</option>{/each}
              </select>
              <button aria-label={`Remove project before ${index+1}`} on:click={()=>removeFromSequence('before',index)}>Remove</button>
            </div>
          {/each}
          <button class="sequence-add" disabled={!sequenceProjects.length} on:click={()=>addToSequence('before')}>Add before</button>
        </div>
        <div class="sequence-current">
          <strong>Current project</strong>
          <small>{spec.document.name} · {Number(spec.document.duration||0).toFixed(1)} s</small>
        </div>
        <div class="sequence-group">
          <strong>After the current project</strong>
          {#each afterProjectIds as id,index}
            <div class="sequence-item">
              <select aria-label={`Project after ${index+1}`} value={id} on:change={event=>updateSequence('after',index,event.currentTarget.value)}>
                {#each sequenceProjects as project}<option value={project.id}>{project.name}</option>{/each}
              </select>
              <button aria-label={`Remove project after ${index+1}`} on:click={()=>removeFromSequence('after',index)}>Remove</button>
            </div>
          {/each}
          <button class="sequence-add" disabled={!sequenceProjects.length} on:click={()=>addToSequence('after')}>Add after</button>
        </div>
        <small class="export-help">{sequenceProjects.length?'Projects can repeat. Each uses its full duration.':'Save another project to add it to the sequence.'}</small>
      </details>
      {#if exportError}<p class="export-error" role="alert">{exportError}</p>{/if}
      <button class="primary export-confirm" on:click={()=>exportFile(exportFormat)}>Generate {exportFormat.toUpperCase()}</button>
    {/if}
    {#key spec.metadata.projectId}
      <ExportHistory projectId={spec.metadata.projectId} version={exportHistoryVersion} busy={exporting}
        on:deleted={event=>{if(event.detail.url===exportPath)exportPath=''}}/>
    {/key}
  </dialog>
{/if}
{#if notice}<button class="notice" on:click={()=>notice=''}>{notice}</button>{/if}
</main>

<style>
.stage-wrap { position:relative; min-width:0; min-height:0; display:flex; }
.stage-wrap :global(.stage) { flex:1; }
.canvas-context {position:fixed;z-index:100;display:grid;min-width:180px;padding:4px;background:var(--tk-surface);border:1px solid var(--tk-border);border-radius:var(--tk-radius-md);box-shadow:var(--tk-shadow)}
.canvas-context button {text-align:left;padding:8px;color:var(--tk-text);background:transparent;border:0;cursor:pointer}.canvas-context button:disabled{opacity:.45}.canvas-context small{float:right;color:var(--tk-muted)}
  @import url('https://fonts.googleapis.com/css2?family=Ubuntu:wght@300;400;500;700&family=Ubuntu+Mono:wght@400;700&display=swap');
  :global(*) { box-sizing: border-box }
  :global(body) { margin: 0 }
  main {
    --tk-font: 'Ubuntu', system-ui, sans-serif;
    --tk-mono: 'Ubuntu Mono', monospace;
    --tk-radius-md: 8px;
    --tk-radius-lg: 14px;
    min-height: 100dvh;
    background: var(--tk-bg);
    color: var(--tk-text);
    font-family: var(--tk-font);
  }
  main[data-theme=dark] {
    --tk-bg: #111111; --tk-surface: #181818; --tk-surface-2: #1f1f1f;
    --tk-border: rgba(255,255,255,.09); --tk-border-hi: rgba(255,255,255,.16);
    --tk-text: #f5f5f5; --tk-muted: #888888; --tk-muted-2: rgba(136,136,136,.5);
    --tk-accent: #f5f5f5; --tk-on-accent: #111111;
    --tk-shadow: 0 8px 24px rgba(0,0,0,.3);
  }
  main[data-theme=light] {
    --tk-bg: #ffffff; --tk-surface: #f5f5f5; --tk-surface-2: #ececec;
    --tk-border: rgba(0,0,0,.10); --tk-border-hi: rgba(0,0,0,.18);
    --tk-text: #1a1a1a; --tk-muted: #666666; --tk-muted-2: rgba(0,0,0,.4);
    --tk-accent: #111111; --tk-on-accent: #ffffff;
    --tk-shadow: 0 2px 8px rgba(0,0,0,.08);
  }
  button, input, select, textarea { font: inherit }
  button { cursor: pointer }
  .editor button:disabled, .export-modal button:disabled { cursor: default; opacity: .42 }
  .editor :is(button, input, textarea, select):focus-visible { outline: 2px solid var(--tk-accent); outline-offset: -2px }
  .editor {
    display: flex;
    flex-direction: column;
    height: 100dvh;
    overflow: hidden;
    font-size: 13px;
  }
  .topbar {
    flex: none;
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    min-height: 54px;
    padding: 4px 12px;
    border-bottom: 1px solid var(--tk-border);
    background: var(--tk-bg);
    z-index: 5;
  }
  .left, .actions { display: flex; align-items: center; gap: 4px }
  .left { min-width: 0; flex: 1 }
  .actions { flex: none }
  .project-title { min-width: 0; display: flex; flex-wrap: wrap; align-items: center; column-gap: 8px }
  .project-title input {
    min-width: 0;
    width: min(230px, 33vw);
    height: 28px;
    padding: 0 6px;
    color: var(--tk-text);
    background: transparent;
    border: 1px solid transparent;
    border-radius: var(--tk-radius-md);
    text-overflow: ellipsis;
    font-weight: 500;
  }
  .project-title span { padding-left: 6px; color: var(--tk-muted); font-size: 11px }
  .icon, .panel-close {
    display: grid;
    place-items: center;
    width: 36px;
    height: 36px;
    flex: none;
    padding: 0;
    border: 1px solid transparent;
    background: transparent;
    border-radius: var(--tk-radius-md);
    color: var(--tk-muted);
  }
  .icon:hover, .panel-close:hover { background: var(--tk-surface-2); color: var(--tk-text) }
  .icon :global(svg), .panel-close :global(svg), .export-button :global(svg), .tools :global(svg), .mobile-tools :global(svg), .asset :global(svg), .shapes :global(svg), .layer-select :global(svg) {
    width: 18px;
    height: 18px;
    flex: none;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.7;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .primary {
    background: var(--tk-accent);
    color: var(--tk-on-accent);
    border: 1px solid transparent;
    border-radius: var(--tk-radius-md);
    font-weight: 500;
  }
  .export-button { display: flex; align-items: center; gap: 7px; height: 36px; padding: 0 12px; margin-left: 4px }
  .project-menu { position: relative }
  .menu-backdrop { position: fixed; inset: 0; border: 0; background: transparent; cursor: default }
  .project-options {
    position: absolute;
    display: grid;
    top: calc(100% + 8px);
    right: 0;
    width: min(230px, 85vw);
    max-height: 75dvh;
    overflow: auto;
    padding: 4px;
    background: var(--tk-surface);
    border: 1px solid var(--tk-border-hi);
    border-radius: var(--tk-radius-md);
    box-shadow: var(--tk-shadow);
  }
  .project-options button { text-align: left; min-height: 38px; padding: 0 10px; border: 0; border-radius: var(--tk-radius-md); background: transparent; color: var(--tk-text) }
  .project-options button:hover { background: var(--tk-surface-2) }
  .menu-history { display: none }
  .workspace {
    display: grid;
    flex: 1;
    min-width: 0;
    min-height: 0;
    grid-template-columns: 66px var(--library-width, 0px) minmax(0, 1fr) var(--inspector-width, 0px);
    grid-template-rows: minmax(0, 1fr);
    grid-template-areas: 'tools library stage inspector';
  }
  .workspace.with-library { --library-width: clamp(170px, 20vw, 276px) }
  .workspace.with-inspector { --inspector-width: clamp(204px, 22vw, 300px) }
  .stage-wrap { grid-area: stage; min-height: 0 }
  .selection-layout {display:grid;gap:6px;margin-bottom:8px}
  .selection-align {display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px}
  .selection-align .icon {width:100%}
  .selection-layout label {display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:12px}
  .selection-layout input {width:5rem;max-width:100%;padding:5px;color:var(--tk-text);background:var(--tk-surface);border:1px solid var(--tk-border);border-radius:var(--tk-radius-md)}
  .group-action {min-height:34px;background:var(--tk-surface);color:var(--tk-text);border:1px solid var(--tk-border);border-radius:var(--tk-radius-md);padding:5px}
  .group-action {width:100%;margin-bottom:8px}
  .group-actions {display:flex;gap:6px;margin-bottom:8px}.group-actions button{padding:5px;background:var(--tk-surface);color:var(--tk-text);border:1px solid var(--tk-border);border-radius:var(--tk-radius-md)}
  .tools, .mobile-tools {
    display: flex;
    gap: 3px;
    padding: 5px;
    background: var(--tk-bg);
  }
  .tools { grid-area: tools; flex-direction: column; overflow: auto; border-right: 1px solid var(--tk-border) }
  .mobile-tools { display: none }
  .tools button, .mobile-tools button {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 4px;
    min-height: 48px;
    border: 1px solid transparent;
    border-radius: var(--tk-radius-md);
    background: transparent;
    color: var(--tk-muted);
    font-size: 10px;
  }
  .tools button:hover, .mobile-tools button:hover { background: var(--tk-surface-2); color: var(--tk-text) }
  .tools button.active, .mobile-tools button.active { background: var(--tk-surface-2); border-color: var(--tk-border-hi); color: var(--tk-text) }
  .library, .inspector {
    display: none;
    min-height: 0;
    min-width: 0;
    padding: 12px;
    overflow: auto;
    overscroll-behavior: contain;
    background: var(--tk-surface);
  }
  .library { grid-area: library; border-right: 1px solid var(--tk-border) }
  .inspector { grid-area: inspector; border-left: 1px solid var(--tk-border) }
  .panel-visible { display: block }
  .panel-close { position: sticky; top: 0; z-index: 1; float: right; width: 32px; height: 32px; margin: -5px -5px 4px 5px }
  h2 { font-size: 15px; margin: 3px 0 14px; font-weight: 500 }
  h3 { font-size: 11px; color: var(--tk-muted); margin: 18px 0 7px; font-weight: 500 }
  .asset-list { display: grid; gap: 4px; clear: both }
  .asset { width: 100%; min-height: 40px; display: flex; align-items: center; gap: 8px; padding: 7px 9px; text-align: left; cursor: pointer }
  .asset, .shapes button, .icon-grid button, .layer-action, .object-actions button, .resize-action {
    background: var(--tk-bg);
    border: 1px solid var(--tk-border);
    color: var(--tk-text);
    border-radius: var(--tk-radius-md);
  }
  .asset-list p, .library > p { margin: 2px 0; color: var(--tk-muted) }
  .asset:hover, .shapes button:hover, .icon-grid button:hover, .layer-action:hover, .object-actions button:hover, .resize-action:hover { background: var(--tk-surface-2); border-color: var(--tk-border-hi) }
  .asset strong { font-weight: 500 }
  .asset small { display: block; margin-top: 2px; color: var(--tk-muted); font-size: 11px }
  .asset input[type=file], .hidden-file { position: absolute; width: 1px; height: 1px; opacity: 0 }
  .asset:focus-within { outline: 2px solid var(--tk-accent); outline-offset: -2px }
  .shapes, .icon-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(42px, 1fr)); gap: 4px }
  .icon-grid { margin-top: 6px }
  .shapes button, .icon-grid button { display: grid; place-items: center; height: 40px; padding: 0 }
  .icon-grid :global(svg) { width: 18px; height: 18px }
  .layer-list { display: grid; gap: 4px; clear: both }
  .layer-row { min-height: 36px; display: flex; align-items: center; gap: 3px; padding: 2px; border: 1px solid transparent; border-radius: var(--tk-radius-md) }
  .layer-row.active { background: var(--tk-surface-2); border-color: var(--tk-border-hi) }
  .layer-select { flex: 1; min-width: 0; min-height: 32px; display: flex; align-items: center; gap: 6px; color: var(--tk-text); background: transparent; border: 0; text-align: left }
  .layer-name { display: block; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis }
  .layer-action { display: grid; place-items: center; flex: none; width: 28px; height: 28px; padding: 0 }
  .layer-action :global(svg) { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round }
  .fields { display: grid; grid-template-columns: 1fr 1fr; gap: 9px; clear: both }
  .fields label { min-width: 0; display: grid; gap: 4px; color: var(--tk-muted); font-size: 11px }
  .fields .wide { grid-column: 1/-1 }
  .color-field { display: grid; gap: 4px; color: var(--tk-muted); font-size: 11px }
  .search input, .fields input, .fields textarea, .fields select, .ai-panel textarea {
    width: 100%;
    min-height: 34px;
    padding: 5px 7px;
    color: var(--tk-text);
    background: var(--tk-bg);
    border: 1px solid var(--tk-border-hi);
    border-radius: var(--tk-radius-md);
    font-size: 13px;
  }
  .fields textarea { min-height: 64px; resize: vertical }
  .fields input[type=range] { padding: 0; accent-color: var(--tk-accent) }
  .inspector header small { color: var(--tk-muted); font-size: 11px }
  .object-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 5px; margin-top: 12px }
  .object-actions button, .resize-action { min-height: 36px }
  .resize-action { width: 100% }
  .crop-toggle[aria-pressed="true"] { border-color: var(--tk-accent); background: var(--tk-surface-2) }
  .dimensions { margin-top: 12px }
  .align-actions { display: grid; grid-template-columns: repeat(auto-fit,minmax(38px,1fr)); }
  .align-actions .icon { width: 100% }
  .brand-heading { padding-right: 4px }
  .zoom-layer-option {display:flex;align-items:center;gap:8px;margin-top:12px;color:var(--tk-text);font-size:12px}
  .zoom-layer-option input {accent-color:var(--tk-accent)}
  .zoom-settings {display:grid;gap:14px}
  .zoom-intro {padding:9px 10px;border-radius:var(--tk-radius-md);background:var(--tk-surface-2);color:var(--tk-muted);font-size:11px;line-height:1.45}
  .zoom-section {display:grid;gap:9px;padding-top:12px;border-top:1px solid var(--tk-border)}
  .zoom-section-heading {display:flex;align-items:center;justify-content:space-between;gap:8px}.zoom-section-heading h3 {margin:0;font-size:12px}.zoom-section-heading span,.zoom-section p,.zoom-empty {color:var(--tk-muted);font-size:11px}.zoom-section p {margin:0;line-height:1.4}
  .zoom-add,.zoom-actions button,.zoom-keyframe button {min-height:34px;border:1px solid var(--tk-border);border-radius:var(--tk-radius-md);background:var(--tk-surface);color:var(--tk-text);cursor:pointer}.zoom-add {width:100%;padding:7px 9px;text-align:left}.zoom-keyframes {display:grid;gap:5px}.zoom-keyframe {display:flex;align-items:center;gap:8px;padding:4px;border:1px solid var(--tk-border);border-radius:var(--tk-radius-md);color:var(--tk-muted);font-size:11px}.zoom-keyframe-time {flex:1;text-align:left;border:0!important;background:transparent!important}.zoom-keyframe-time span {color:var(--tk-accent);margin-right:5px}.zoom-keyframe-delete {width:32px;flex:none;font-size:17px}.zoom-empty {line-height:1.4}.zoom-actions {display:grid;gap:6px;padding-top:12px;border-top:1px solid var(--tk-border)}.zoom-actions button {width:100%;padding:7px}.zoom-delete {color:var(--tk-muted)!important}
  .html-tool {display:grid;gap:12px}.html-heading h2,.html-heading p {margin:0}.html-heading p,.html-notice,.html-help {color:var(--tk-muted);font-size:12px;line-height:1.45}.html-help {margin:0}.html-help code {overflow-wrap:anywhere}.html-tool label {display:grid;gap:5px;color:var(--tk-muted);font-size:11px}.html-tool textarea,.html-tool select,.html-tool input {width:100%;min-width:0;padding:8px;background:var(--tk-bg);color:var(--tk-text);border:1px solid var(--tk-border-hi);border-radius:var(--tk-radius-md);font:inherit}.html-tool textarea {resize:vertical;line-height:1.45}.html-tool .html-code {min-height:230px;font:11px/1.5 var(--tk-mono);tab-size:2;white-space:pre}.html-tabs,.html-actions {display:grid;grid-template-columns:1fr 1fr;gap:6px}.html-tool button {min-height:36px;padding:6px;border:1px solid var(--tk-border);border-radius:var(--tk-radius-md);background:var(--tk-surface);color:var(--tk-text);cursor:pointer}.html-tool button.active {background:var(--tk-surface-2);border-color:var(--tk-border-hi)}.html-tool button.primary {background:var(--tk-accent);color:var(--tk-on-accent);border-color:var(--tk-accent)}.html-tool button:disabled {opacity:.5;cursor:default}.html-preview {padding:8px;border:1px solid var(--tk-border);border-radius:var(--tk-radius-md);background:repeating-conic-gradient(#ddd 0% 25%,#aaa 0% 50%) 50%/16px 16px}.html-preview video {display:block;width:100%;max-height:240px;object-fit:contain}.html-rendering {display:grid;place-items:center;min-height:36px;max-height:240px;background:var(--tk-surface-2);color:var(--tk-text)}
  .ai-panel { display: grid; gap: 14px }
  .ai-heading { display:grid; gap:5px }.ai-heading p {color:var(--tk-muted);line-height:1.45;font-size:12px}
  .ai-scope {display:flex;align-items:center;justify-content:space-between;gap:8px;padding:9px 10px;border:1px solid var(--tk-border);border-radius:var(--tk-radius-md);color:var(--tk-muted);font-size:11px}.ai-scope strong {color:var(--tk-text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .ai-panel textarea {width:100%;resize:vertical;line-height:1.45}.ai-generate {width:100%}
  .ai-panel p, .ai-panel h2 { margin: 0 }
  .ai-panel button, .ai-panel select { min-height: 36px }
  .ai-review { display: grid; gap: 8px; padding-top: 10px; border-top: 1px solid var(--tk-border-hi) }
  .ai-review h3, .ai-review p { margin: 0 }
  .ai-review ul { display: grid; gap: 6px; margin: 0; padding-left: 18px; overflow-wrap: anywhere }
  .ai-review code { display: block; max-height: 140px; overflow: auto; white-space: pre-wrap; font: 11px var(--tk-mono); color: var(--tk-muted) }
  .ai-review small, .ai-review figcaption { color: var(--tk-muted) }
  .ai-previews { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 6px }
  .ai-previews figure { margin: 0; min-width: 0 }
  .ai-previews img { display: block; width: 100%; max-height: 180px; object-fit: contain; background: var(--tk-bg); border: 1px solid var(--tk-border); border-radius: var(--tk-radius-md) }
  .ai-review-actions { display: flex; flex-wrap: wrap; gap: 6px }
  .ai-panel label { display: grid; gap: 4px; color: var(--tk-muted); font-size: 11px }
  .ai-panel select { width: 100%; padding: 6px; background: var(--tk-bg); color: var(--tk-text); border: 1px solid var(--tk-border-hi); border-radius: var(--tk-radius-md) }
  .notice { position: fixed; left: 50%; bottom: 12px; transform: translateX(-50%); z-index: 100; width: max-content; max-width: calc(100vw - 24px); padding: 8px 12px; border: 1px solid var(--tk-border-hi); border-radius: var(--tk-radius-md); background: var(--tk-surface); color: var(--tk-text); }

.brand-color input{inset:auto 4px 3px auto;width:18px;height:14px;opacity:.85;pointer-events:auto}
.brand-heading{display:flex;align-items:flex-start;justify-content:space-between}.brand-heading h2{margin-bottom:2px}.brand-heading small,.brand-note{color:var(--tk-muted);font-size:10px}.strict{display:flex;align-items:center;gap:5px;font-size:10px;color:var(--tk-muted)}.strict input{accent-color:var(--tk-accent)}.brand-name{display:grid;gap:5px;margin-top:18px;color:var(--tk-muted);font-size:10px}.brand-name input{width:100%;padding:8px;background:var(--tk-bg);color:var(--tk-text);border:1px solid var(--tk-border);border-radius:var(--tk-radius-md)}.brand-colors{display:grid;grid-template-columns:repeat(4,1fr);gap:6px}.brand-color,.add-color{position:relative;min-width:0;height:62px;padding:5px;border:1px solid var(--tk-border);background:var(--tk-bg);color:var(--tk-text);border-radius:var(--tk-radius-md)}.brand-color>span{display:block;height:28px;border-radius:3px;border:1px solid var(--tk-border)}.brand-color small{display:block;margin-top:4px;overflow:hidden;text-overflow:ellipsis;font-size:8px}.brand-color input{position:absolute;inset:0;width:100%;height:100%;opacity:0;pointer-events:none}.brand-color:hover input,.brand-color:focus-within input{pointer-events:auto}.add-color{font-size:20px;color:var(--tk-muted)}.text-presets{display:grid;gap:5px}.text-presets button{min-height:42px;padding:7px 10px;border:1px solid var(--tk-border);background:var(--tk-bg);color:var(--tk-text);border-radius:var(--tk-radius-md);display:flex;align-items:center;justify-content:space-between}.text-presets small{color:var(--tk-muted);font-size:9px}.hidden-file{position:absolute;width:1px;height:1px;opacity:0}.logo-card{display:grid;grid-template-columns:64px 1fr;gap:8px;align-items:center;padding:8px;border:1px solid var(--tk-border);background:var(--tk-bg);border-radius:var(--tk-radius-md)}.logo-card img{width:64px;height:50px;object-fit:contain}.logo-card div{display:grid;gap:4px}.logo-card button,.apply-brand{min-height:32px;border:1px solid var(--tk-border);background:var(--tk-surface);color:var(--tk-text);border-radius:var(--tk-radius-md)}.apply-brand{width:100%;height:40px;margin-top:18px;background:var(--tk-accent);color:var(--tk-on-accent);border:0}.brand-note{display:block;text-align:center;margin-top:6px}
.export-modal::backdrop { background: color-mix(in srgb, var(--tk-bg) 82%, transparent) }
.export-modal {
    width: min(480px, calc(100vw - 24px));
    margin: auto;
    padding: 16px;
    background: var(--tk-surface);
    color: var(--tk-text);
    border: 1px solid var(--tk-border-hi);
    border-radius: var(--tk-radius-lg);
    box-shadow: var(--tk-shadow);
    font-size: 13px;
}
.export-error { border-left: 2px solid var(--tk-accent); padding-left: 8px }
.modal-heading{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:17px}.modal-heading h2{margin:0}.modal-heading .icon{width:30px;height:30px;border:1px solid var(--tk-border);background:transparent;color:var(--tk-text);border-radius:5px;font-size:20px}.format-options{display:grid;grid-template-columns:repeat(2,1fr);gap:7px}.format-options button{min-height:62px;padding:10px;text-align:left;border:1px solid var(--tk-border);background:var(--tk-bg);color:var(--tk-text);border-radius:5px}.format-options button.chosen{border-color:var(--tk-text);box-shadow:inset 0 0 0 1px var(--tk-text)}.format-options strong,.format-options small{display:block}.format-options small{margin-top:3px;color:var(--tk-muted);font-size:10px}.export-confirm{width:100%;height:40px;margin-top:14px;border:0;border-radius:5px}.export-progress,.export-ready{min-height:154px;display:grid;place-content:center;justify-items:center;gap:8px;text-align:center}.export-progress i{width:28px;height:28px;border:2px solid var(--tk-border-hi);border-top-color:var(--tk-text);border-radius:50%;animation:spin .8s linear infinite}.export-progress span,.export-ready p{margin:0;color:var(--tk-muted);font-size:12px}.export-ready a{padding:9px 12px;background:var(--tk-text);color:var(--tk-bg);border-radius:5px;font-size:12px;text-decoration:none}.export-ready code{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--tk-muted);font:10px var(--tk-mono)}@keyframes spin{to{transform:rotate(360deg)}}
.export-sequence { margin: 10px 0 }
.export-sequence summary { cursor: pointer; padding: 10px 0; color: var(--tk-text) }
.export-sequence[open] > * + * { margin-top: 6px }.sequence-group{display:grid;gap:6px;padding:10px;border:1px solid var(--tk-border);border-radius:6px}.sequence-group>strong,.sequence-current strong{font-size:11px}.sequence-item{display:flex;gap:6px}.sequence-item select{min-width:0;flex:1;padding:7px;background:var(--tk-bg);color:var(--tk-text);border:1px solid var(--tk-border);border-radius:4px}.sequence-item button,.sequence-add{padding:7px 9px;border:1px solid var(--tk-border);border-radius:4px;background:var(--tk-surface-2);color:var(--tk-text);font-size:11px}.sequence-add{justify-self:start}.sequence-current{display:grid;gap:2px;padding:9px 10px;border-left:2px solid var(--tk-text);background:var(--tk-bg)}.sequence-current small,.export-help{color:var(--tk-muted);font-size:10px}.export-preview{display:block;width:min(100%,360px);max-height:240px;object-fit:contain;background:#000;border-radius:5px}
.source-panel{display:grid;gap:10px}.source-panel p,.source-note{margin:0;color:var(--tk-muted);font-size:11px;line-height:1.4}.source-panel .search{display:flex;gap:6px}.source-panel .search input{min-width:0;flex:1;padding:8px;background:var(--tk-bg);color:var(--tk-text);border:1px solid var(--tk-border);border-radius:var(--tk-radius-md)}.source-panel .search button,.source-actions button{min-height:32px;padding:0 9px;border:1px solid var(--tk-border);border-radius:var(--tk-radius-md);background:var(--tk-bg);color:var(--tk-text);cursor:pointer}.source-actions .primary{border:0;background:var(--tk-accent);color:var(--tk-on-accent)}.source-actions button:disabled{opacity:.55;cursor:wait}.source-preview{width:100%;height:34px}.source-results{display:grid;gap:6px}.source-results article{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px;border:1px solid var(--tk-border);border-radius:var(--tk-radius-md);background:var(--tk-bg)}.source-results article>div:first-child{min-width:0;display:grid;gap:2px}.source-results strong{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;font-weight:500}.source-results small{color:var(--tk-muted);font-size:10px}.source-actions{display:flex;gap:4px;flex-shrink:0}
  .export-modal { max-height: calc(100dvh - 24px); overflow: auto; overscroll-behavior: contain }
  .export-modal .primary { min-height: 40px }
  @media (max-width: 760px) {
    .topbar { min-height: 52px; padding: 3px 6px }
    .icon, .panel-close, .export-button, .modal-heading .icon { min-width: 44px; height: 44px }
    .actions { gap: 0 }
    .history-action { display: none }
    .menu-history { display: block }
    .project-title { display: block; flex: 1 }
    .project-title input { display: block; width: 100%; height: 23px; font-size: 16px }
    .project-title span { display: block; font-size: 10px }
    .export-button { justify-content: center; padding: 0 9px; font-size: 12px }
    .project-options button { min-height: 44px }
    .workspace {
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: minmax(0, 1fr);
      grid-template-areas: 'stage';
    }
    .workspace.with-sheet {
      grid-template-rows: minmax(0, 1fr) minmax(0, 54%);
      grid-template-areas: 'stage' 'sheet';
    }
    .workspace .library, .workspace .inspector { display: none; grid-area: sheet }
    .workspace .mobile-open { display: block; border: 0; border-top: 1px solid var(--tk-border-hi); padding: 8px 11px }
    .tools { display: none }
    .mobile-tools { flex: none; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); border-top: 1px solid var(--tk-border); padding: 3px 6px max(3px, env(safe-area-inset-bottom)) }
    .mobile-tools button { min-height: 44px; font-size: 11px }
    .brand-heading { flex-wrap: wrap; gap: 6px }
    .panel-close { margin: -3px -4px 0 4px }
    .asset-list { grid-template-columns: repeat(2, minmax(0, 1fr)) }
    .asset, .shapes button, .icon-grid button, .layer-select, .object-actions button, .resize-action { min-height: 44px }
    .shapes, .icon-grid { grid-template-columns: repeat(auto-fill, minmax(44px, 1fr)) }
    .align-actions { grid-template-columns: repeat(auto-fit,minmax(44px,1fr)) }
    .layer-action { width: 44px; height: 44px }
    .search input, .fields input, .fields select, .fields textarea, .ai-panel textarea { min-height: 44px; font-size: 16px }
    .export-modal { width: calc(100vw - 24px); padding: 12px }
    .export-modal .format-options button, .export-modal .primary, .export-sequence summary { min-height: 44px }
    .notice { bottom: calc(56px + env(safe-area-inset-bottom)) }
  }
  @media (max-width: 350px) {
    .export-button span { display: none }
  }
  @media (prefers-reduced-motion: reduce) {
    *, *::before, *::after { animation-duration: .01ms !important; transition-duration: .01ms !important }
  }
</style>

<script>
  import { onMount, tick } from 'svelte'
  import { splitLayer } from '../lib/time.js'
  import CanvasStage from './CanvasStage.svelte'
  import LayerEditor from './LayerEditor.svelte'
  import { LAYER_EDITOR_PROTOCOL } from '../lib/layer-editor-contract.js'
  import Timeline from './Timeline.svelte'
  import { parseSpec } from '../lib/protocol.js'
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
  const layerIcons = { text: 'type', shape: 'square', iconify: 'shapes', image: 'image', video: 'film', audio: 'music', model3d: 'box' }
  const layerLabels = { text: 'Text', shape: 'Shape', iconify: 'Icon', image: 'Image', video: 'Video', audio: 'Audio', model3d: 'Model 3D' }
  const lucideIcon=name=>{const icon=lucide.icons[name];return icon?`<svg viewBox="0 0 ${icon.width||24} ${icon.height||24}" aria-hidden="true">${icon.body}</svg>`:''}
  const blank=(template=templates[0],width=template.width,height=template.height)=>({protocol:'thinkiac.creative-spec',version:'2.0',document:{name:`Untitled — ${template.name}`,width,height,unit:'px',duration:0,fps:30},pages:[{id:'page-1',name:'Page 1',canvas:{shape:template.id==='icon'?'rounded-square':'square',radius:template.id==='icon'?.22:0,safeArea:template.id==='story'?.08:.06,background:{type:'solid',color:'#ffffff'},border:{width:0,color:'#ffffff'},pattern:{type:'none',color:'#ffffff',opacity:.1,scale:1}},layers:[]}],metadata:{name:`Untitled — ${template.name}`,template:template.id,projectId:''}})
  let theme='dark',screen='home',projects=[],loading=true,spec=parseSpec(blank()),selected=null,stage,saveState='Saved',notice='',panel='add',icons=[],query='',saveTimer,history=[],future=[],mobileSheet=null,libraryOpen=false,inspectorOpen=false,viewportWidth=1024,projectMenuOpen=false,logoInput,headerActions=[],analyzingAudio=false,aiPrompt='',aiEditing=false,exportModalOpen=false,exportPath='',exportError=''
  let motionPrompt='',motionDuration=5,motionPlacement='current',motionBusy=false,motionScene=null,motionPreview=''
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
  let time=0,playing=false,frame=0,lastFrame=0,exporting=false,exportFormat='png',beforeProjectIds=[],afterProjectIds=[]
  $: page=spec.pages[0];$: canvas=page.canvas;$: layers=page.layers;$: active=selected&&layers.find(item=>item.id===selected.id)

  onMount(()=>{const setTheme=()=>{try{theme=localStorage.getItem('agent:theme')==='light'?'light':'dark'}catch{theme='dark'}};const storage=e=>e.key==='agent:theme'&&setTheme();const leave=()=>{if(spec.metadata.projectId)void persist()};const register=event=>{const action=event.detail;if(!action?.id||headerActions.some(item=>item.id===action.id))return;headerActions=[...headerActions,action].sort((a,b)=>(a.order||100)-(b.order||100))};const registerFormats=declaration=>{const formats=normalizeCreativeFormats(declaration);if(formats.length)registeredFormats=[...registeredFormats,...formats].filter((format,index,all)=>all.findIndex(item=>item.package===format.package&&item.id===format.id)===index)};const formatEvent=event=>registerFormats(event.detail);setTheme();const projectId=new URLSearchParams(window.location.search).get('project')||'';window.CreativeCanvasHeader={protocol:'thinkiac.creative-canvas.header-actions/v1',register:action=>register({detail:action})};window.CreativeCanvasFormats={protocol:'thinkiac.creative-canvas.formats/v1',register:registerFormats};window.addEventListener('creative-canvas:header-register',register);window.addEventListener('creative-canvas:format-register',formatEvent);window.addEventListener('storage',storage);window.addEventListener('pagehide',leave);void loadProjects(projectId);void loadGenerator();void loadRemotion();void loadSupoclip();void loadAdaStudio();void loadCodeCinema();void loadHeaderActions();void loadSources();void loadLayerEditors();return()=>{window.removeEventListener('creative-canvas:header-register',register);window.removeEventListener('creative-canvas:format-register',formatEvent);window.removeEventListener('storage',storage);window.removeEventListener('pagehide',leave);clearTimeout(saveTimer);cancelAnimationFrame(frame)}})
  async function api(url,options){const response=await fetch(url,options);if(!response.ok)throw new Error(`HTTP ${response.status}`);return response.json()}
  async function loadHeaderActions(){try{const data=await api('/creative-canvas/api/header-actions');if(data.success&&data.protocol==='thinkiac.creative-canvas.header-actions/v1')headerActions=(data.actions||[]).sort((a,b)=>(a.order||100)-(b.order||100))}catch{headerActions=[]}}
  async function loadProjects(projectId=''){loading=true;try{const data=await api('/creative-canvas/api/projects');projects=data.success?data.projects:legacyProjects();const project=projectId&&projects.find(item=>item.id===projectId);if(project)openProject({detail:{project}});else if(projectId)notice='Project not found.'}catch{projects=legacyProjects()}finally{loading=false}}
  function legacyProjects(){try{return JSON.parse(localStorage.getItem('creative-canvas:projects')||localStorage.getItem('creatice-cabaca:projects')||localStorage.getItem('creative-builder:projects')||localStorage.getItem('icon-builder:projects')||'[]')}catch{return[]}}
  async function createProject(event){const {template,width,height}=event.detail;stopPlayback();time=0;spec=parseSpec(blank(template,width||template.width,height||template.height));selected=null;resetPanels();screen='editor';history=[JSON.stringify(spec)];future=[];saveState='New project';setTimeout(()=>{stage?.reload();void persist(true)},0)}
  function openProject(event){const project=event.detail.project;stopPlayback();time=0;spec=parseSpec(project.spec);spec.metadata.projectId=project.id;spec.metadata.revision=project.revision||1;selected=null;resetPanels();screen='editor';history=[JSON.stringify(spec)];future=[]}
  function persist(first=false){
    const target=spec, snapshot=structuredClone(spec), thumbnail=stage?.toDataURL?.()||''
    saveChain=saveChain.then(async()=>{
      saveState='Saving…'
      try{
        const id=target.metadata.projectId
        const data=await api(id?`/creative-canvas/api/projects/${id}`:'/creative-canvas/api/projects',{method:id?'PUT':'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({spec:snapshot,thumbnail,revision:target.metadata.revision})})
        if(!data.success)throw new Error(data.error)
        target.metadata.projectId=data.project.id;target.metadata.revision=data.project.revision
        if(spec.metadata===target.metadata){saveState='Saved';if(first&&history.length===1)history=[JSON.stringify(spec)]}
      }catch(error){try{localStorage.setItem('creative-canvas:recovery',JSON.stringify(snapshot));saveState='Saved locally'}catch{saveState='Could not save'}notice=error.message}
    })
    return saveChain
  }
  function scheduleSave(){saveState='Unsaved changes';clearTimeout(saveTimer);saveTimer=setTimeout(()=>persist(),700)}
  function record(){spec.layers=spec.pages[0].layers;spec.canvas=spec.pages[0].canvas;const raw=JSON.stringify(spec);if(history.at(-1)!==raw)history=[...history.slice(-49),raw];future=[];scheduleSave()}
  function canvasChanged(event){page.layers=event.detail.layers;spec.layers=page.layers;spec={...spec};record()}
  async function applyAiEdit(){const prompt=aiPrompt.trim();if(!prompt||aiEditing)return;aiEditing=true;notice='Preparing your AI edit…';stopPlayback();try{const data=await api('/creative-canvas/api/ai-edit',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({prompt,currentSpec:spec})});if(!data.success)throw new Error(data.error||'The AI edit did not finish');const next=parseSpec(data.spec);next.metadata={...next.metadata,projectId:spec.metadata.projectId,revision:spec.metadata.revision,brandKit:spec.metadata.brandKit};spec=next;selected=null;record();await tick();await stage?.reload();aiPrompt='';notice=`Edit applied: ${(data.summary||[]).slice(0,3).join(', ')||'changes saved'}. Use Undo to compare or revert.`}catch(error){notice=`No changes were made: ${error.message}`}finally{aiEditing=false}}
  function update(values){stage?.updateSelected(values)}
  function undo(){stopPlayback();if(history.length<2)return;future=[history.pop(),...future];spec={...JSON.parse(history.at(-1)),metadata:spec.metadata};selected=null;stage?.reload();scheduleSave()}
  function redo(){stopPlayback();if(!future.length)return;const raw=future.shift();history=[...history,raw];spec={...JSON.parse(raw),metadata:spec.metadata};selected=null;stage?.reload();scheduleSave()}
  async function removeProject(event){const project=event.detail.project;if(!confirm(`Delete “${project.name}” ?`))return;try{await api(`/creative-canvas/api/projects/${project.id}`,{method:'DELETE'});projects=projects.filter(item=>item.id!==project.id)}catch(error){notice=error.message}}
  async function searchIcons(){try{const data=await api(`/creative-canvas/api/icons?q=${encodeURIComponent(query)}&limit=60`);icons=data.icons||[]}catch{icons=[]}}
  async function addIcon(item){const layer={id:crypto.randomUUID(),type:'iconify',icon:item.id,color:'#1a1a1a',scale:.25,x:.5,y:.5,rotation:0,opacity:1,stroke:{width:0,color:'#111111'}};page.layers=[...page.layers,layer];spec.layers=page.layers;spec={...spec};record();await tick();await stage?.reload();stage?.selectLayer(layer.id);panel='layers';mobileSheet=null}
  function showPanel(next){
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
  }
  const recentKey=source=>`creative-canvas:source:${source.package}:${source.id}:recent`
  function recentSourceItems(source){try{const items=JSON.parse(localStorage.getItem(recentKey(source))||'[]');return Array.isArray(items)?items.filter(item=>item?.title&&item?.audioUrl).slice(0,8):[]}catch{return[]}}
  function saveRecentSourceItem(source,item){try{const next=[item,...recentSourceItems(source).filter(old=>old.audioUrl!==item.audioUrl)].slice(0,8);localStorage.setItem(recentKey(source),JSON.stringify(next))}catch{/* Recentes são apenas uma conveniência local. */}}
  function openSource(source){sourceQuery='';sourceResults=recentSourceItems(source);sourcePreview='';sourceNotice=sourceResults.length?'Recent sounds this session':'Search for a sound to get started.';showPanel(`source:${source.package}:${source.id}`)}
  function activeSource(){return sources.find(source=>`source:${source.package}:${source.id}`===panel)}
  async function searchSource(source){const query=sourceQuery.trim();if(query.length<2){sourceNotice='Enter at least two characters to search.';return}sourceLoading=true;sourceNotice='';sourcePreview='';try{const data=await api(`${source.searchEndpoint}?query=${encodeURIComponent(query)}&limit=12`);if(!data.success)throw new Error(data.error||'Could not search for sounds');sourceResults=data.results||[];sourceNotice=sourceResults.length?'':'No sounds found.'}catch(error){sourceResults=[];sourceNotice=error.message}finally{sourceLoading=false}}
  function previewSource(item){sourcePreview=sourcePreview===item.audioUrl?'':item.audioUrl}
  async function addSourceAudio(source,item){if(sourceAdding)return;sourceAdding=item.audioUrl;sourceNotice='Downloading and preparing audio…';try{const downloaded=await api(source.importEndpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({audioUrl:item.audioUrl,title:item.title})});if(!downloaded.success||!downloaded.audio?.base64)throw new Error(downloaded.error||'Could not prepare the audio');const imported=await api('/creative-canvas/api/media',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:downloaded.audio.name,base64:downloaded.audio.base64})});if(!imported.success||!imported.asset)throw new Error(imported.error||'Could not import the audio');const asset=imported.asset,start=time,duration=Math.min(asset.duration,Math.max(0,600-start));if(duration<=0)throw new Error('Move the playhead before 10:00 to insert audio');const layer={id:crypto.randomUUID(),type:'audio',assetId:asset.id,value:`${item.title} — Myinstants`,scale:1,x:.5,y:.5,opacity:1,rotation:0,timing:{start,duration,offset:0},volume:1};page.layers=[...page.layers,layer];spec.layers=page.layers;spec.assets=[...(spec.assets||[]),{id:asset.id,type:'audio',name:layer.value}];spec.document.duration=Math.max(spec.document.duration||0,start+duration);spec.timeline={duration:spec.document.duration,fps:spec.document.fps||30};spec.version='2.0';spec={...spec};selected=layer;record();saveRecentSourceItem(source,item);await tick();await stage?.reload();stage?.selectLayer(layer.id);panel='layers';mobileSheet=null;sourceNotice='';notice=`“${item.title}” was added at ${start.toFixed(1)}s.`}catch(error){sourceNotice=error.message}finally{sourceAdding=''}}
  function deleteLayer(layer){
    if(!layer || !confirm('Delete this layer? You can undo this action.'))return
    stage?.removeLayer(layer.id)
  }

  function closePanel(side){
    if(side==='library')libraryOpen=false
    else inspectorOpen=false
    if(mobileSheet===side)mobileSheet=null
  }
  function resetPanels(){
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
  async function generateMotion(){
    const topic=motionPrompt.trim();if(!topic||motionBusy)return;motionBusy=true;motionScene=null;motionPreview='';notice='Generating the HTML Animation scene…'
    try{const result=await api('/canvas-generator/api/scene',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({topic,duration:Number(motionDuration),type:'html'})});if(!result.success||!result.scene)throw new Error(result.error||'Could not generate the scene');motionScene=result.scene;const preview=await api('/creative-canvas/api/motion-preview',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({spec,scene:motionScene})});if(!preview.success)throw new Error(preview.error||'Could not render the preview');motionPreview=preview.preview;notice='HTML Animation preview ready. Review it and choose where to insert it.'}catch(error){notice=error.message;motionScene=null}finally{motionBusy=false}}
  async function insertMotion(){
    if(!motionScene)return;const duration=Number(motionScene.duration)||Number(motionDuration)||5,start=motionPlacement==='end'?Number(spec.document.duration)||0:Math.min(time,Number(spec.document.duration)||time);const layer={id:crypto.randomUUID(),type:'scene',value:motionPrompt.trim().slice(0,80)||'HTML Animation scene',scene:motionScene,x:.5,y:.5,scale:.5,width:1,height:1,opacity:1,rotation:0,timing:{start,duration,offset:0},animation:{enter:'fade',exit:'fade',duration:.25}}
    page.layers=[...page.layers,layer];spec.layers=page.layers;spec.document.duration=Math.max(Number(spec.document.duration)||0,start+duration);spec.timeline={duration:spec.document.duration,fps:spec.document.fps||30};spec={...spec};selected=layer;record();await tick();await stage?.reload();stage?.selectLayer(layer.id);motionScene=null;motionPreview='';motionPrompt='';panel='layers';mobileSheet=null;notice='HTML Animation scene added to the timeline.'
  }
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
        history=[JSON.stringify(spec)]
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
  let exportButton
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
  async function exportFile(format){
    if(exporting)return
    exporting=true
    exportPath=''
    exportError=''
    stopPlayback()
    try{
      const data=await api('/creative-canvas/api/export',{
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({spec,time,format,size:spec.document.width,destination:'public',beforeProjectIds,afterProjectIds})
      })
      if(!data.success)throw new Error(data.error)
      exportPath=data.url||`/${data.path}`
    }catch(error){
      exportError=error.message
    }finally{
      exporting=false
    }
  }
  async function runHeaderAction(action){if(analyzingAudio)return;if(action.requiresAudio&&!layers.some(layer=>['audio','video'].includes(layer.type)&&layer.src)){notice='Add audio or video before analyzing';return}analyzingAudio=true;notice='Analyzing audio with Whisper…';try{const data=await api(action.endpoint,{method:action.method||'POST',headers:{'Content-Type':'application/json'},body:action.method==='GET'?undefined:JSON.stringify({spec})});if(!data.success)throw new Error(data.error||'Action could not finish');if(action.id==='audio-transcript'){spec.metadata.transcript={source:data.transcript.engine,createdAt:new Date().toISOString(),text:data.transcript.text,words:data.transcript.words};spec={...spec};record();notice=`${data.transcript.words.length} words with timestamps`}else{window.dispatchEvent(new CustomEvent('creative-canvas:header-result',{detail:{action,data,spec}}));notice=`${action.label} completed`}}catch(error){notice=error.message}finally{analyzingAudio=false}}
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
  function seek(value){stopPlayback();time=value;stage?.setTime(time,false)}
  function play(){if(playing){stopPlayback();return}if(time>=spec.document.duration)time=0;playing=true;lastFrame=performance.now();const advance=now=>{if(!playing)return;time=Math.min(spec.document.duration,time+(now-lastFrame)/1000);lastFrame=now;stage?.setTime(time,true);if(time>=spec.document.duration)stopPlayback();else frame=requestAnimationFrame(advance)};frame=requestAnimationFrame(advance)}
  async function durationChanged(event){stopPlayback();const duration=Math.max(0,Math.min(600,event.detail||0));spec.document.duration=duration;spec.timeline={duration,fps:spec.document.fps||30};spec.version='2.0';time=Math.min(time,duration);spec={...spec};record();await tick();stage?.setTime(time);await stage?.reload()}
  async function patchLayer(event){stopPlayback();const {id,changes}=event.detail;page.layers=page.layers.map(layer=>layer.id===id?{...layer,...changes}:layer);spec.layers=page.layers;spec={...spec};record();await tick();await stage?.reload()}
  async function split(event){try{stopPlayback();const index=page.layers.findIndex(layer=>layer.id===event.detail);const pieces=splitLayer(page.layers[index],time,spec.document.duration,crypto.randomUUID());page.layers.splice(index,1,...pieces);spec.layers=page.layers;spec={...spec};record();await tick();await stage?.reload()}catch(error){notice=error.message}}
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
  async function updateModelPose(key,value){const model3d={...active.model3d,pose:{...active.model3d.pose,[key]:Number(value)}};page.layers=page.layers.map(layer=>layer.id===active.id?{...layer,model3d}:layer);spec.layers=page.layers;spec={...spec};record();await tick();await stage?.reload();stage?.selectLayer(selected.id)}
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
      record()
      mobileSheet=null
      await tick()
      await stage?.reload()
      stage?.selectLayer(layer.id)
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
  function back(){stopPlayback();void persist();void loadProjects();screen='home';selected=null;resetPanels()}

</script>

<svelte:window bind:innerWidth={viewportWidth}/>
<svelte:head><title>Creative Canvas</title></svelte:head>
<main data-theme={theme} lang="en">
{#if screen==='home'}<ProjectHome {generator} formats={externalFormats} on:refreshGenerator={loadGenerator} on:generated={generated} {projects} {templates} {loading} on:create={createProject} on:open={openProject} on:delete={removeProject} on:import={importProject}/>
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
      {#if panel==='ai'}<div class="ai-panel"><h2>Edit with AI</h2><p>Describe the change. You can undo it from the edit history.</p><textarea bind:value={aiPrompt} maxlength="2000" rows="5" placeholder="e.g. Darken the background, emphasize the title, and fade in the text."></textarea><button class="primary" disabled={aiEditing||!aiPrompt.trim()} on:click={applyAiEdit}>{aiEditing?'Editing…':'Apply edit'}</button><button on:click={()=>showPanel('motion')}>Generate HTML Animation</button><small>The edit preserves your media and updates the composition.</small></div>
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
          <button class="asset motion-launch" on:click={()=>showPanel('motion')}>{@html lucideIcon('square-play')}<strong>HTML Animation</strong></button>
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
      {:else if panel==='motion'}<div class="motion-tool"><h2>Generate HTML Animation</h2><p>Describe an animated scene and preview it before adding it.</p><textarea bind:value={motionPrompt} maxlength="2000" rows="4" placeholder="e.g. A player runs and kicks the ball as it curves into the goal"></textarea><label>Duration <input type="number" bind:value={motionDuration} min="1" max="10"></label><button class="primary" disabled={motionBusy||motionPrompt.trim().length<4} on:click={generateMotion}>{motionBusy?'Generating…':'Generate preview'}</button>{#if motionPreview}<img class="motion-preview" src={motionPreview} alt="HTML Animation preview">{/if}{#if motionScene}<label>Insert <select bind:value={motionPlacement}><option value="current">At the playhead ({time.toFixed(1)}s)</option><option value="end">At the end ({Number(spec.document.duration||0).toFixed(1)}s)</option></select></label><button class="primary" on:click={insertMotion}>Add HTML Animation to the timeline</button>{/if}</div>
      {:else if panel==='icons'}<h2>Icons</h2><div class="search"><input bind:value={query} on:input={searchIcons} aria-label="Search icons" placeholder="Search icons"></div><div class="icon-grid">{#each icons as item}<button on:click={()=>addIcon(item)} aria-label={`Add ${item.name}`} title={item.name}>{@html item.svg}</button>{/each}</div>
      {:else if panel==='brand'}<div><div class="brand-heading"><div><h2>Brand Kit</h2><small>Project brand identity</small></div><label class="strict"><input type="checkbox" checked={ensureBrand().strict} on:change={e=>changeBrand({strict:e.currentTarget.checked})}>Strict</label></div><label class="brand-name">Name<input value={ensureBrand().name} maxlength="80" on:change={e=>changeBrand({name:e.currentTarget.value})}></label><h3>Palette</h3><div class="brand-colors">{#each ensureBrand().colors as item,index}<button class="brand-color" title={`Apply ${item.name}`} on:click={()=>applyBrandColor(item.value)}><span style={`background:${item.value}`}></span><small>{item.name}</small><input aria-label={`Edit ${item.name}`} type="color" value={item.value} on:click|stopPropagation on:input={e=>changeBrandColor(index,e.currentTarget.value)}></button>{/each}<button class="add-color" on:click={addBrandColor} disabled={ensureBrand().colors.length>=8}>+</button></div><h3>Text styles</h3><div class="text-presets"><button on:click={()=>applyTextStyle('title')}><strong>Title</strong><small>Ubuntu 700</small></button><button on:click={()=>applyTextStyle('subtitle')}><strong>Subtitle</strong><small>Ubuntu 500</small></button><button on:click={()=>applyTextStyle('body')}><strong>Body</strong><small>Ubuntu 400</small></button></div><h3>Logo</h3><input bind:this={logoInput} class="hidden-file" type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" on:change={e=>importLogo(e,'primary')}>{#if ensureBrand().logos.primary}<div class="logo-card"><img src={ensureBrand().logos.primary} alt="Primary logo"><div><button on:click={()=>addBrandLogo('primary')}>Add to canvas</button><button on:click={()=>logoInput?.click()}>Replace</button></div></div>{:else}<button class="asset" on:click={()=>logoInput?.click()}><div><strong>Upload logo</strong><small>PNG, JPG, WebP ou SVG</small></div></button>{/if}<button class="apply-brand" on:click={applyWholeBrand}>Apply brand kit to project</button><small class="brand-note">You can undo changes made to the project.</small></div>
      {:else}
        <h2>Layers</h2>
        {#if !layers.length}<p>Add an element to get started.</p>{/if}
        <div class="layer-list">
          {#each [...layers].reverse() as layer (layer.id)}
            <div class:active={selected?.id===layer.id} class="layer-row">
              <button class="layer-select" aria-pressed={selected?.id===layer.id} on:click={()=>stage?.selectLayer(layer.id)}>
                {@html lucideIcon(layerIcons[layer.type]||'layers')}
                <span class="layer-name" title={layer.value||layer.icon||layerLabels[layer.type]||'Layer'}>{layer.value||layer.icon||layerLabels[layer.type]||'Layer'}</span>
              </button>
              <button class="layer-action" on:click={()=>stage?.moveLayer(layer.id,'up')} aria-label="Bring layer forward" title="Bring forward">{@html lucideIcon('arrow-up')}</button>
              <button class="layer-action" on:click={()=>stage?.moveLayer(layer.id,'down')} aria-label="Send layer backward" title="Send backward">{@html lucideIcon('arrow-down')}</button>
              <button class="layer-action" on:click={()=>deleteLayer(layer)} aria-label="Delete layer" title="Delete layer">{@html lucideIcon('x')}</button>
            </div>
          {/each}
        </div>
      {/if}
    </aside>
    <CanvasStage bind:this={stage} {spec} {time} {playing} on:change={canvasChanged} on:select={(e)=>selected=e.detail.layer} on:error={(e)=>notice=e.detail.message}/>
    <aside class:mobile-open={mobileSheet==='inspector'} class:panel-visible={inspectorOpen} class="inspector"><button class="panel-close" aria-label="Close settings" on:click={()=>closePanel('inspector')}>{@html lucideIcon('x')}</button><header><small>{active?'Selected element':'Page'}</small><h2>{active?(layerLabels[active.type]||'Layer'):'Canvas properties'}</h2></header>{#if active}<div class="fields">
      {#each layerEditors.filter(editor => active.type === 'image' && Object.hasOwn(active.extensions || {}, editor.id)) as editor (editor.id)}
        <button class="wide" on:click={() => openLayerEditor(editor, active)}>Edit {editor.label}</button>
      {/each}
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
      {#if active.type==='model3d'}{#if active.model3d.publication?.clips?.length}<label class="wide">GLB clip<select value={active.model3d.publication.clipId||''} on:change={e=>updateModelClip(e.target.value)}><option value="">Static preview</option>{#each active.model3d.publication.clips as clip}<option value={clip.id}>{clip.id} · {clip.duration.toFixed(2)} s</option>{/each}</select></label><small class="wide">The published clip is sampled at the layer’s local time.</small>{/if}<label class="wide">3D motion<select value={active.model3d.motion?.type||'none'} on:change={e=>updateModelMotion('type',e.target.value)}><option value="none">Keyframes only</option><option value="spin">Continuous spin</option><option value="float">Float</option><option value="swing">Swing</option><option value="orbit">Local orbit</option></select></label><label>Period (s)<input type="number" min=".1" max="60" step=".1" value={active.model3d.motion?.period||4} on:change={e=>updateModelMotion('period',e.target.value)}></label><label>Intensity<input type="number" min="0" max="2" step=".1" value={active.model3d.motion?.intensity??1} on:change={e=>updateModelMotion('intensity',e.target.value)}></label><label>Spin axis<select value={active.model3d.motion?.axis||'z'} on:change={e=>updateModelMotion('axis',e.target.value)}>{#each ['x','y','z'] as axis}<option value={axis}>{axis.toUpperCase()}</option>{/each}</select></label>{#each ['x','y','z','rx','ry','rz','scale'] as axis}<label>{axis.startsWith('r')?`Rotation ${axis.slice(1).toUpperCase()} (°)`:axis==='scale'?'3D scale':`Position ${axis.toUpperCase()} (radii)`}<input type="number" step={axis.startsWith('r')?15:.1} value={active.model3d.pose[axis]} on:change={e=>updateModelPose(axis,e.target.value)}></label>{/each}{/if}{#if active.type==='text'}<label class="wide">Text<textarea value={active.value} on:input={(e)=>update({value:e.target.value})}></textarea></label><label class="wide">Alignment<select value={active.textAlign||'center'} on:change={(e)=>update({textAlign:e.target.value})}><option value="left">Left</option><option value="center">Center</option><option value="right">Right</option><option value="justify">Justify</option></select></label><label>Font size (px)<input type="number" min="1" max="2048" value={active.fontSize||Math.min(spec.document.width,spec.document.height)*active.scale*.28} on:change={(e)=>update({fontSize:e.target.value})}></label><label>Text box width<input type="number" min=".01" max="2" step=".01" value={active.textWidth||.8} on:change={(e)=>update({textWidth:e.target.value})}></label><label>Line height<input type="number" min=".5" max="3" step=".05" value={active.lineHeight||1.16} on:change={(e)=>update({lineHeight:e.target.value})}></label><label>Letter spacing<input type="number" min="-.1" max=".3" step=".01" value={active.letterSpacing||0} on:change={(e)=>update({letterSpacing:e.target.value})}></label>{/if}<label>Color<input type="color" value={active.color} on:input={(e)=>update({color:e.target.value})}></label><label>Opacity<input type="range" min="0" max="1" step=".01" value={active.opacity} on:input={(e)=>update({opacity:e.target.value})}></label><label>Rotation<input type="number" value={active.rotation} on:change={(e)=>update({rotation:e.target.value})}></label>{#if active.type==='shape'}<label>Corners<input type="range" min="0" max=".5" step=".01" value={active.radius} on:input={(e)=>update({radius:e.target.value})}></label>{/if}</div><div class="object-actions"><button on:click={()=>stage.duplicateSelected()}>Duplicate</button><button on:click={()=>deleteLayer(active)}>Delete</button></div>{:else}<div class="fields"><label class="wide">Background<input type="color" bind:value={canvas.background.color} on:input={()=>{spec={...spec};stage.reload();record()}}></label></div>{/if}
      {#if !active}
        <form class="fields dimensions" on:submit|preventDefault={submitCanvasSize}>
          <label>Width (px)<input bind:this={widthField} name="width" type="number" min="16" max="8192" required value={spec.document.width}></label>
          <label>Height (px)<input name="height" type="number" min="16" max="8192" required value={spec.document.height}></label>
          <button class="resize-action wide">Apply size</button>
        </form>
      {:else}
        <h3>Align to canvas</h3>
        <div class="align-actions">
          {#each alignments as alignment}
            <button class="icon" aria-label={alignment.label} title={alignment.label} on:click={()=>stage?.align(alignment.id)}>{@html lucideIcon(alignment.icon)}</button>
          {/each}
        </div>
      {/if}
    </aside>
  </section><Timeline {spec} {time} {playing} selectedId={selected?.id} on:duration={durationChanged} on:play={play} on:seek={e=>seek(e.detail)} on:select={e=>{selected=layers.find(layer=>layer.id===e.detail);stage?.selectLayer(e.detail)}} on:change={patchLayer} on:fps={e=>{spec.document.fps=e.detail;spec={...spec};record()}} on:move={e=>{const layer=layers.find(l=>l.id===e.detail.id);if(layer){layer.timing={...layer.timing,start:e.detail.start};spec={...spec}}}} on:commit={()=>{record();stage?.reload()}} on:split={split}/>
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
          <p>Preview and public link.</p>
        </div>
        {#if ['mp4','webm'].includes(exportFormat)}
          <!-- svelte-ignore a11y-media-has-caption -->
          <video class="export-preview" controls src={exportPath}>Your browser cannot display this preview.</video>
        {:else if ['png','webp','gif','svg'].includes(exportFormat)}
          <img class="export-preview" src={exportPath} alt="Export preview">
        {/if}
        <a href={exportPath} target="_blank" rel="noreferrer">Open file</a>
        <code>{exportPath}</code>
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
  </dialog>
{/if}
{#if notice}<button class="notice" on:click={()=>notice=''}>{notice}</button>{/if}
</main>

<style>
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
  .workspace :global(.stage) { grid-area: stage; min-height: 0 }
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
  .dimensions { margin-top: 12px }
  .align-actions { display: grid; grid-template-columns: repeat(auto-fit,minmax(38px,1fr)); }
  .align-actions .icon { width: 100% }
  .brand-heading { padding-right: 4px }
  .ai-panel { display: grid; gap: 8px }
  .ai-panel p, .ai-panel h2 { margin: 0 }
  .ai-panel button { min-height: 36px }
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
.motion-tool{display:grid;gap:8px}.motion-tool p{margin:0;color:var(--tk-muted);font-size:11px;line-height:1.45}.motion-tool textarea,.motion-tool input,.motion-tool select{width:100%;padding:8px;background:var(--tk-bg);color:var(--tk-text);border:1px solid var(--tk-border);border-radius:var(--tk-radius-md)}.motion-tool label{display:grid;gap:4px;font-size:10px;color:var(--tk-muted)}.motion-tool button{min-height:34px;border:1px solid var(--tk-border);border-radius:var(--tk-radius-md);background:var(--tk-bg);color:var(--tk-text)}.motion-preview{width:100%;max-height:180px;object-fit:contain;border-radius:var(--tk-radius-md);background:#000}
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

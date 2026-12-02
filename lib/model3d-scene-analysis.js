import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { resolveGlbPublication } from '../../3d-maker/lib/composition.js'
import { readVerifiedGlb } from './model-glb.js'
// Query suffix intentionally isolates this analyzer from a renderer instance already cached by the host process.
import { renderModel3dScene } from './model3d-scene-render.js?sceneAnalysis=v4'

const sha256 = value => createHash('sha256').update(value).digest('hex')
const norm = value => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '')
const lerp = (a,b,t) => a.map((v,i)=>v+(b[i]-v)*t)
const qInverse = q => [-q[0],-q[1],-q[2],q[3]]
const qMultiply = (a,b) => [a[3]*b[0]+a[0]*b[3]+a[1]*b[2]-a[2]*b[1],a[3]*b[1]-a[0]*b[2]+a[1]*b[3]+a[2]*b[0],a[3]*b[2]+a[0]*b[1]-a[1]*b[0]+a[2]*b[3],a[3]*b[3]-a[0]*b[0]-a[1]*b[1]-a[2]*b[2]]
function trajectoryAt(scene, seconds) {
  const trajectory=scene.trajectory
  if(!trajectory) return null
  const frames=trajectory.keyframes
  if(!frames?.length) return null
  const right=frames.findIndex(frame=>frame.time>=seconds),a=right<=0?frames[0]:frames[right-1],b=right<0?frames.at(-1):frames[right]
  const t=a===b?0:Math.max(0,Math.min(1,(seconds-a.time)/(b.time-a.time)))
  return {position:lerp(a.position,b.position,t),rotation:lerp(a.rotation,b.rotation,t),assetId:trajectory.assetId,relativeTo:trajectory.relativeTo}
}
export function boxGap(a,b) {
  if(!a||!b) return null
  const axes=[0,1,2].map(i=>Math.max(0,a.min[i]-b.max[i],b.min[i]-a.max[i]))
  return {value:Math.hypot(...axes),method:'distância entre AABBs mundiais',axes,precision:'Aproximação: caixas alinhadas aos eixos, inclui transforms dos roots, não calcula distância entre triângulos.'}
}
export function summarizeGlb(bytes) {
  if(bytes.readUInt32LE(0)!==0x46546c67) throw Error('Publicação não é um GLB válido')
  const jsonLength=bytes.readUInt32LE(12),json=JSON.parse(bytes.toString('utf8',20,20+jsonLength).trim())
  const nodeNames=(json.nodes||[]).map(node=>node.name||''), children=new Set((json.nodes||[]).flatMap(node=>node.children||[]))
  const hierarchy=(json.nodes||[]).map((node,index)=>({index,name:node.name||'',mesh:node.mesh!=null?(json.meshes?.[node.mesh]?.name||node.name||'mesh'):null,skin:node.skin!=null?(json.skins?.[node.skin]?.name||`skin-${node.skin}`):null,children:(node.children||[]).map(child=>({index:child,name:json.nodes?.[child]?.name||''}))})).filter(node=>!children.has(node.index))
  return {nodes:nodeNames,hierarchy,skins:(json.skins||[]).map(skin=>({name:skin.name||'',joints:skin.joints?.length||0,skeleton:json.nodes?.[skin.skeleton]?.name||null})),meshes:(json.meshes||[]).map(mesh=>({name:mesh.name||'',morphTargets:mesh.primitives?.reduce((n,p)=>n+(p.targets?.length||0),0)||0})),clips:(json.animations||[]).map(animation=>({id:animation.name||'',duration:Math.max(0,...(animation.samplers||[]).map(sampler=>json.accessors?.[sampler.input]?.max?.[0]||0)),channels:(animation.channels||[]).map(channel=>({node:json.nodes?.[channel.target?.node]?.name||'',path:channel.target?.path||''})),samplers:(animation.samplers||[]).length}))}
}

/** First-pass, read-only scene analysis. Geometry distances are conservative AABB estimates. */
export async function analyzeModel3dScene({ projectId, revision, spec, exportModel, variant = null, comparisonReportId = null, label = 'Apollo atual' }) {
  const layer=spec?.layers?.find(item=>item.type==='model3d-scene')
  if(!layer) throw Error('O documento não contém uma camada model3d-scene')
  const scene=structuredClone(layer.model3dScene), declared=scene.assets||[], findings=[], inventory=[]
  for(const asset of declared){
    const publication={...(asset.clip||{}),...(scene.clip?.assetId===asset.id?{clipId:scene.clip.id,clips:asset.clip?.clips||[]}: {})}
    const resolved=await resolveGlbPublication({projectId:asset.projectId,sourceId:asset.sourceId,revision:asset.revision,exportModel})
    if(resolved.sha256!==asset.assetSha256||resolved.bytes.length!==asset.bytes) throw Error(`Publicação armazenada diverge da referência ${asset.id}`)
    const bytes=await readVerifiedGlb({glbAssetId:asset.glbAssetId,assetSha256:asset.assetSha256,bytes:asset.bytes})
    const glb=summarizeGlb(bytes), declaredClip=publication.clips?.find(item=>item.id===publication.clipId)||null
    inventory.push({id:asset.id,projectId:asset.projectId,sourceId:asset.sourceId,revision:asset.revision,assetSha256:asset.assetSha256,bytes:asset.bytes,identity:'declarada na CreativeSpec e validada pela publicação 3d-maker, revisão e hash local',declared:{capabilities:resolved.manifest.capabilities||[],clips:resolved.manifest.clips||[],morphTargets:{publicationMetric:resolved.manifest.metrics?.morphTargets??null},skins:'não declarados pelo manifesto 3DP',hierarchy:'árvore de nós não declarada pelo manifesto 3DP'},found:{hierarchy:glb.hierarchy,skins:glb.skins,morphTargets:glb.meshes,clips:glb.clips},hierarchy:glb.hierarchy,nodeNames:glb.nodes,skins:glb.skins,morphTargets:glb.meshes,clips:glb.clips,declaredPublicationClips:resolved.manifest.clips||[],testedClip:publication.clipId?{id:publication.clipId,declared:(resolved.manifest.clips||[]).find(item=>item.id===publication.clipId)||null,found:glb.clips.some(clip=>clip.id===publication.clipId),tested:false}:null})
    if(publication.clipId&&!glb.clips.some(clip=>clip.id===publication.clipId)) findings.push({severity:'error',code:'clip_missing',assetId:asset.id,detail:`Clipe ${publication.clipId} declarado, mas não encontrado no GLB.`})
  }
  const refs=['eagle.ladder','eagle.ladder-rung-4','astronaut.boot_left']
  for(const reference of refs){const [assetId,...parts]=reference.split('.'),asset=inventory.find(item=>item.id===assetId),needle=norm(parts.join('.')),hits=(asset?.nodeNames||[]).filter(name=>norm(name)===needle||norm(name).endsWith(needle));findings.push({severity:hits.length===1?'info':'warning',code:hits.length===0?'reference_missing':hits.length>1?'reference_ambiguous':'reference_resolved',reference,space:'mundo da cena GLTF, hierarquia do asset nomeado',matches:hits,manualSubstitution:null})}
  if(variant?.assetId){const target=scene.assets.find(item=>item.id===variant.assetId);if(!target)throw Error(`Asset da variante ausente: ${variant.assetId}`);target.transform={...target.transform,...(variant.transform||{})};findings.push({severity:'info',code:'manual_variant',assetId:variant.assetId,origin:variant.origin||'experimento de análise solicitado',transform:target.transform})}
  const timeline=[],id=randomUUID()
  for(const t of [0,(spec.document.duration||0)/2,spec.document.duration||0]){
    const frameLayer=structuredClone(layer);frameLayer.model3dScene=scene
    const rendered=await renderModel3dScene(frameLayer,t,Math.min(960,spec.document.width,spec.document.height))
    const states=rendered.state.assets||{},ids=Object.keys(states),gaps=[]
    if(ids.length>1) for(let i=0;i<ids.length;i++)for(let j=i+1;j<ids.length;j++)gaps.push({between:[ids[i],ids[j]],...boxGap(states[ids[i]].bounds,states[ids[j]].bounds)})
    const trajectory=trajectoryAt(scene,t),actor=scene.trajectory&&states[scene.trajectory.assetId],anchor=scene.trajectory&&states[scene.trajectory.relativeTo]
    const pointA=states.eagle?.nodeBounds?.['ladder-rung-4'],pointB=states.astronaut?.nodeBounds?.boot_left
    if(pointA&&pointB) gaps.push({between:['eagle.ladder-rung-4','astronaut.boot_left'],...boxGap(pointA,pointB),precision:'Gap entre AABBs mundiais após avaliar o clipe e morph targets pelo Three.js; não mede distância ponto-a-triângulo.'})
    const worldDelta=actor&&anchor?actor.position.map((v,i)=>v-anchor.position[i]):null
    const relativeOrientation=actor&&anchor?qMultiply(qInverse(anchor.quaternion),actor.quaternion):null
    const report={time:t,seconds:true,preview:`${id}-${label.toLowerCase().replace(/[^a-z0-9]+/g,'-')}-${String(t).replace('.','_')}s.png`,assets:Object.fromEntries(ids.map(id=>[id,{position:states[id].position,quaternion:states[id].quaternion,screen:states[id].screen,visibleInCameraFrustum:states[id].visible,worldBounds:states[id].bounds,nodeBounds:states[id].nodeBounds}])),relative:actor&&anchor?{assetId:scene.trajectory.assetId,relativeTo:scene.trajectory.relativeTo,worldPosition:[...actor.position],worldPositionDelta:worldDelta,relativeOrientationQuaternion:relativeOrientation}:null,trajectoryKeyframeEstimate:trajectory,distances:gaps,clip:rendered.state.clip,precision:'Poses e AABBs são medidos pelo Three.js após transforms e clipe. Distância é gap entre AABBs; câmera visível é interseção de esfera delimitadora com frustum, não teste de pixels/oclusão.'}
    timeline.push(report)
    const dir=join(process.cwd(),'uploads','creative-canvas','scene-analysis')
    await mkdir(dir,{recursive:true})
    await writeFile(join(dir,report.preview),rendered.png,{mode:0o600})
  }
  for(const item of inventory) if(item.testedClip) item.testedClip.tested=timeline.length>0&&timeline.every(sample=>sample.clip===item.testedClip.id)
  let comparison=null
  if(comparisonReportId){const base=JSON.parse(await readFile(join(process.cwd(),'uploads','creative-canvas','scene-analysis',`${comparisonReportId}.json`),'utf8'));if(base.protocol!=='thinkiac.creative-canvas.scene-analysis/v1')throw Error('Relatório de comparação incompatível');comparison={reportId:comparisonReportId,projectId:base.projectId,changes:timeline.map(sample=>{const previous=base.timeline.find(item=>Math.abs(item.time-sample.time)<1e-6);return{time:sample.time,assets:Object.fromEntries(Object.keys(sample.assets).map(assetId=>{const before=previous?.assets?.[assetId],after=sample.assets[assetId];return[assetId,{positionDelta:before?after.position.map((value,index)=>value-before.position[index]):null,screenDelta:before?{x:after.screen.x-before.screen.x,y:after.screen.y-before.screen.y}:null,visibilityChanged:before?before.visibleInCameraFrustum!==after.visibleInCameraFrustum:null}]} ) )}})};findings.push({severity:'warning',code:'comparison_difference',reference:`Apollo report ${comparisonReportId}`,detail:`Cópia comparada com ${base.projectId}; deltas de posição e enquadramento registrados em cada tempo.`})}
  const report={protocol:'thinkiac.creative-canvas.scene-analysis/v1',createdAt:new Date().toISOString(),label,projectId,revision,documentHash:sha256(JSON.stringify(spec)),layerId:layer.id,inventory,findings,timeline,comparison,summary:{assetCount:inventory.length,missingOrAmbiguousReferences:findings.filter(item=>['reference_missing','reference_ambiguous'].includes(item.code)).map(item=>item.reference),clipStatus:inventory.map(item=>({assetId:item.id,...item.testedClip})),limits:['Visibilidade geométrica não determina oclusão entre assets nem legibilidade perceptual.','Referências por nome são resolvidas somente na hierarquia do asset correspondente; não há substituição silenciosa.','Medições de distância usam caixas AABB em unidades de cena, não colisão de malhas.']}}
  const dir=join(process.cwd(),'uploads','creative-canvas','scene-analysis'),jsonPath=join(dir,`${id}.json`),mdPath=join(dir,`${id}.md`)
  const markdown=`# Análise de cena: ${label}\n\nProjeto \`${projectId}\`, revisão ${revision}. Documento SHA-256: \`${report.documentHash}\`.\n\n## Inventário\n\n${inventory.map(item=>`- **${item.id}**: revisão ${item.revision}, SHA-256 \`${item.assetSha256}\`, ${item.bytes} bytes. Manifesto declara capabilities [${item.declared.capabilities.join(', ')||'nenhuma'}], morph-target metric ${item.declared.morphTargets.publicationMetric}, skins ${item.declared.skins}; GLB encontrado: ${item.nodeNames.length} nós, ${item.skins.length} skins e ${item.morphTargets.reduce((n,m)=>n+m.morphTargets,0)} morph targets. Clipes declarados: ${item.declaredPublicationClips.map(c=>`${c.id} (${c.duration}s)`).join(', ')||'nenhum'}; encontrados: ${item.clips.map(c=>`${c.id} (${c.duration}s; ${c.channels.length} canais: ${c.channels.map(x=>x.path).join(', ')})`).join('; ')||'nenhum'}; clipe selecionado exercitado nos três tempos: ${item.testedClip?.tested?'sim':'não/não aplicável'}. Raízes da hierarquia GLB (${item.hierarchy.length}): ${item.hierarchy.map(node=>node.name).join(', ')}.`).join('\n')}\n\n## Referências e problemas\n\n${findings.map(item=>`- **${item.severity} ${item.code}** ${item.reference||item.assetId||''}: ${item.detail||item.matches?.join(', ')||item.origin||''}`).join('\n')}\n\n## Linha do tempo\n\n${timeline.map(item=>`- **${item.time}s**: prévia \`${item.preview}\`; ${Object.entries(item.assets).map(([assetId,a])=>`${assetId} posição ${a.position.map(v=>v.toFixed(4)).join(', ')}, visível no frustum=${a.visibleInCameraFrustum}`).join('; ')}; distâncias: ${item.distances.map(d=>`${d.between.join(' ↔ ')} ${d.value.toFixed(4)} (${d.method})`).join('; ')||'sem par'}.`).join('\n')}\n\n## Comparação\n\n${comparison?JSON.stringify(comparison,null,2):'Não aplicável.'}\n\n## Limites e próximos ajustes\n\n${report.summary.limits.map(item=>`- ${item}`).join('\n')}\n- Ajustes sugeridos: resolver anchors ausentes com referência explícita e origem registrada; revisar visualmente enquadramento/oclusão nas prévias; medir contato por malha antes de alegar contato físico. Nenhuma correção automática foi aplicada.\n`
  await writeFile(jsonPath,JSON.stringify(report,null,2)+'\n',{mode:0o600});await writeFile(mdPath,markdown,{mode:0o600})
  return {success:true,reportId:id,report,markdown,files:{json:jsonPath,markdown:mdPath,previews:timeline.map(item=>join(dir,item.preview))}}
}

import { createHash } from 'node:crypto'
import { evaluateDocument } from '../../3d-maker/lib/geometry.js'
import { renderViews } from '../../3d-maker/lib/render.js'
import { validateDocument } from '../../3d-maker/lib/protocol.js'
import { modelPoseAt } from './model3d.js'
import { layerAtTime } from './time.js'
import { decodePublishedClip, readVerifiedGlb } from './model-glb.js'
const cache = new Map()
export function renderModel3d(layer, time = 0, size = 384, clip = null) {
  const document = layer.model3d.document
  const check = validateDocument(document)
  if (!check.valid) throw new Error(`Modelo 3D inválido: ${check.errors.join('; ')}`)
  const hash = createHash('sha256').update(JSON.stringify(document)).digest('hex')
  let evaluated = cache.get(hash)
  if (!evaluated) { evaluated = evaluateDocument(document); if(cache.size >= 8) cache.delete(cache.keys().next().value); cache.set(hash,evaluated) }
  const pose = modelPoseAt(layer,time), center = evaluated.bounds.min.map((v,i)=>(v+evaluated.bounds.max[i])/2)
  const radius = Math.hypot(...evaluated.bounds.max.map((v,i)=>v-evaluated.bounds.min[i]))/2 || 1
  const meshes = evaluated.meshes.map(mesh=>({...mesh,vertices:mesh.vertices.map(vertex=>{
    let p = vertex.map((v,i)=>(v-center[i])*pose.scale)
    for(const [axis,key] of [[0,'rx'],[1,'ry'],[2,'rz']]) { const a=pose[key]*Math.PI/180,c=Math.cos(a),s=Math.sin(a),i=(axis+1)%3,j=(axis+2)%3; const u=p[i],v=p[j]; p[i]=u*c-v*s;p[j]=u*s+v*c }
    return p.map((v,i)=>v+center[i]+pose[['x','y','z'][i]]*radius)
  })}))
  const result = renderViews(document,{...evaluated,meshes},{size:Math.max(64,Math.min(768,Math.round(size))),transparent:true,view:'perspective',...(clip ? {clipId:clip.id,time:Math.max(0,Math.min((time-(layer.timing?.start||0))*(layer.playbackRate||1)+(layer.timing?.offset||0),clip.duration))} : {})})
  return `data:image/png;base64,${result.views[0].base64}`
}
export async function resolveModel3dLayers(spec,time=0,{evaluated=false}={}) {
  return Promise.all(spec.layers.map(async original=>{
    if(original.type !== 'model3d') return original
    const layer = evaluated ? original : layerAtTime(original,time,spec.document.duration)
    if(layer.visible === false) return layer
    let source = original, clip = null
    const publication = original.model3d.publication
    if (publication?.clipId) {
      const declared = publication.clips.find(item => item.id === publication.clipId)
      if (!declared) throw new Error(`Clipe glTF inexistente: ${publication.clipId}`)
      const bytes = await readVerifiedGlb(publication)
      clip = decodePublishedClip(bytes, original.model3d.document, publication.clipId)
      if (Math.abs(clip.duration - declared.duration) > .002) throw new Error('Duração do clipe diverge do manifesto da publicação')
      source = {...original,model3d:{...original.model3d,document:{...original.model3d.document,scene:{...original.model3d.document.scene,animations:[...(original.model3d.document.scene.animations||[]).filter(item=>item.id!==clip.id),clip]}}}}
    }
    return {...layer,type:'image',src:renderModel3d(source,time,Math.min(512,spec.document.width,spec.document.height),clip),width:null,height:null}
  }))
}

import { readVerifiedGlb } from './model-glb.js'
import { chromium } from 'playwright'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { resolve, sep, extname } from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const threeRoot = resolve(require.resolve('three'), '..', '..')

const pageHtml = (scene, width, height, time) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>html,body{margin:0;width:100%;height:100%;overflow:hidden;background:#111}canvas{display:block}</style><script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script><script type="module">
window.__sceneError=null;window.addEventListener('error',event=>{window.__sceneError=event.error?.stack||event.message;document.documentElement.dataset.error=window.__sceneError});window.addEventListener('unhandledrejection',event=>{window.__sceneError=event.reason?.stack||String(event.reason);document.documentElement.dataset.error=window.__sceneError});
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
const data=${JSON.stringify(scene)}, at=${Number(time)||0}, W=${width}, H=${height};
const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});renderer.setSize(W,H);renderer.setPixelRatio(1);renderer.outputColorSpace=T.SRGBColorSpace;document.body.appendChild(renderer.domElement);
const world=new T.Scene();world.background=new T.Color(0x111820);world.add(new T.HemisphereLight(0xddeeff,0x5b5144,2));const key=new T.DirectionalLight(0xffffff,2.5);key.position.set(5,9,7);world.add(key);
const camera=new T.PerspectiveCamera(data.camera.fov,W/H,.01,2000);camera.position.fromArray(data.camera.position);camera.up.fromArray(data.camera.up);camera.lookAt(...data.camera.target);
const loader=new GLTFLoader(),loaded={};for(const asset of data.assets){const raw=Uint8Array.from(atob(asset.base64),c=>c.charCodeAt(0));const gltf=await new Promise((ok,no)=>loader.parse(raw.buffer,'',ok,no));const root=gltf.scene;root.position.fromArray(asset.transform.position);root.rotation.set(...asset.transform.rotation.map(v=>v*Math.PI/180));root.scale.setScalar(asset.transform.scale);world.add(root);loaded[asset.id]={root,gltf,asset};}
const motion=data.trajectory;let actor=null,parent=null;if(motion){actor=loaded[motion.assetId];parent=loaded[motion.relativeTo];if(!actor||!parent)throw Error('Trajetória referencia asset ausente');const frames=motion.keyframes,local=Math.max(0,at),hi=frames.findIndex(f=>f.time>=local),a=hi<=0?frames[0]:frames[hi-1],b=hi<0?frames.at(-1):frames[hi],u=a===b?0:Math.max(0,Math.min(1,(local-a.time)/(b.time-a.time)));const p=a.position.map((v,i)=>v+(b.position[i]-v)*u),r=a.rotation.map((v,i)=>v+(b.rotation[i]-v)*u);const rel=new T.Vector3(...p).applyQuaternion(parent.root.quaternion).multiplyScalar(parent.root.scale.x);actor.root.position.copy(parent.root.position).add(rel);const localRotation=new T.Quaternion().setFromEuler(new T.Euler(...r.map(v=>v*Math.PI/180)));actor.root.quaternion.copy(parent.root.quaternion).multiply(localRotation);actor.root.scale.setScalar(actor.asset.transform.scale);}
let mixer=null;const clipInfo=data.clip;if(clipInfo.id){const item=loaded[clipInfo.assetId],clip=item?.gltf.animations.find(c=>c.name===clipInfo.id);if(!clip)throw Error('Clipe publicado não encontrado: '+clipInfo.id);mixer=new T.AnimationMixer(item.root);const action=mixer.clipAction(clip);action.setLoop(T.LoopOnce,1);action.clampWhenFinished=true;action.play();mixer.setTime(Math.max(0,Math.min(clip.duration,at-clipInfo.start)));}
world.updateMatrixWorld(true);renderer.render(world,camera);const frustum=new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));const assetState=Object.fromEntries(Object.entries(loaded).map(([id,item])=>{const bounds=new T.Box3().setFromObject(item.root,true),sphere=bounds.getBoundingSphere(new T.Sphere()),projected=sphere.center.clone().project(camera),nodes=[],nodeBounds={};item.root.traverse(node=>{nodes.push({name:node.name||'',type:node.type,mesh:Boolean(node.isMesh),skinned:Boolean(node.isSkinnedMesh),morphTargets:node.morphTargetDictionary?Object.keys(node.morphTargetDictionary):[]});if(node.isMesh&&node.name){const box=new T.Box3().setFromObject(node,true);if(!box.isEmpty())nodeBounds[node.name]={min:box.min.toArray(),max:box.max.toArray()}}});const clips=item.gltf.animations.map(clip=>({name:clip.name,duration:clip.duration,channels:clip.tracks.map(track=>({name:track.name,path:track.name.split('.').at(-1)}))}));return[id,{position:item.root.getWorldPosition(new T.Vector3()).toArray(),quaternion:item.root.getWorldQuaternion(new T.Quaternion()).toArray(),bounds:{min:bounds.min.toArray(),max:bounds.max.toArray()},nodeBounds,visible:frustum.intersectsSphere(sphere),screen:{x:(projected.x+1)*W/2,y:(1-projected.y)*H/2,depth:projected.z},inventory:{nodes,skins:item.gltf.scene.children.length?item.gltf.parser.json.skins?.length||0:0,clips}}]}));window.__state={assets:assetState,actor:actor?.root.position.toArray()||null,actorQuaternion:actor?.root.quaternion.toArray()||null,parent:parent?.root.position.toArray()||null,parentQuaternion:parent?.root.quaternion.toArray()||null,clip:mixer?clipInfo.id:null};document.documentElement.dataset.ready='yes';
</script>`

export async function renderModel3dScene(layer,time=0,size=720,options={}){
  const scene=layer.model3dScene;if(!scene)throw new Error('Cena 3D ausente ou inválida')
  const started=Date.now(), log=(stage,extra={})=>{const event={stage,elapsedMs:Date.now()-started,...extra};if(options.onLog)options.onLog(event);else console.log('[creative-canvas:model3d-scene]',JSON.stringify(event))}
  log('verified-glb-read:start',{count:scene.assets.length})
  const assets=await Promise.all(scene.assets.map(async asset=>({...asset,base64:(await readVerifiedGlb(asset)).toString('base64')})))
  log('verified-glb-read:complete',{count:assets.length,bytes:assets.reduce((sum,item)=>sum+item.bytes,0)})
  const payload={...scene,assets},edge=Math.max(64,Math.min(2048,Math.round(size)))
  const server=createServer(async(req,res)=>{try{const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);if(pathname==='/scene'){res.writeHead(200,{'content-type':'text/html'});res.end(pageHtml(payload,edge,edge,Math.max(0,Number(time)||0)));return}const path=resolve(threeRoot,'.'+pathname.replace(/^\/three/,''));if(path!==threeRoot&&!path.startsWith(threeRoot+sep))throw Error('invalid asset path');const bytes=await readFile(path);res.writeHead(200,{'content-type':extname(path)==='.js'?'text/javascript':'application/octet-stream','access-control-allow-origin':'*'});res.end(bytes)}catch{res.writeHead(404);res.end('not found')}})
  await new Promise((ok,no)=>{server.once('error',no);server.listen(0,'127.0.0.1',ok)})
  let browser
  let page
  try{
    log('browser-launch:start');browser=await chromium.launch({headless:true,args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-webgl']});log('browser-launch:complete')
    log('page-create:start');page=await browser.newPage({viewport:{width:edge,height:edge},deviceScaleFactor:1});log('page-create:complete')
    const errors=[];page.on('pageerror',e=>{errors.push(e.message);log('pageerror',{message:e.message})});page.on('console',m=>{if(m.type()==='error'){errors.push(m.text());log('console-error',{message:m.text()})}});page.on('requestfailed',r=>{const message=`${r.url()}: ${r.failure()?.errorText}`;errors.push(message);log('request-failed',{message})})
    page.on('request',r=>log('request',{url:r.url()}));page.on('response',r=>{if(r.status()>=400)log('http-error',{status:r.status(),url:r.url()})})
    log('page-load:start');await page.goto(`http://127.0.0.1:${server.address().port}/scene`,{waitUntil:'domcontentloaded',timeout:options.timeoutMs||30000});log('page-load:complete')
    log('scene-ready:wait');try{await page.waitForFunction(()=>document.documentElement.dataset.ready==='yes'||document.documentElement.dataset.error,{timeout:options.timeoutMs||30000})}catch(error){const state=await page.evaluate(()=>({ready:document.documentElement.dataset.ready,error:document.documentElement.dataset.error,body:document.body.innerText})).catch(()=>null);throw new Error(`Cena não terminou em ${options.timeoutMs||30000} ms: ${error.message}; estado=${JSON.stringify(state)}; eventos=${errors.join('; ')}`)}
    const state=await page.evaluate(()=>({state:window.__state,error:document.documentElement.dataset.error}));if(state.error)throw new Error(state.error);if(errors.length)throw new Error(errors.join('; '));log('scene-evaluated',{state:state.state})
    log('capture:start');const png=await page.locator('canvas').screenshot({type:'png',timeout:options.timeoutMs||30000});log('capture:complete',{bytes:png.length});return{png,state:state.state}
  }catch(error){log('render:error',{message:error.message});throw error}
  finally{if(page)await page.close().catch(()=>{});if(browser)await browser.close();await new Promise(ok=>server.close(ok))}
}

export async function resolveModel3dSceneLayers(spec,time=0){return Promise.all(spec.layers.map(async layer=>{if(layer.type!=='model3d-scene'||layer.visible===false)return layer;const{png}=await renderModel3dScene(layer,Math.max(0,time-(layer.timing?.start||0))*(layer.playbackRate||1)+(layer.timing?.offset||0),Math.min(spec.document.width,spec.document.height,1024));return{...layer,type:'image',src:`data:image/png;base64,${png.toString('base64')}`,width:1,height:1}}))}

import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { createDocument } from '../../3d-maker/lib/protocol.js'
import { parseSpec } from '../lib/protocol.js'
import { modelPoseAt } from '../lib/model3d.js'
import { renderModel3d } from '../lib/model3d-render.js'
import { renderCompositionSvg } from '../lib/render.js'
import { renderFrame } from '../lib/video-render.js'
import { layerToFabricOptions, fabricObjectToLayer } from '../lib/canvas-adapter.js'
const document = createDocument({name:'Test'})
document.scene.nodes=[{id:'body',type:'box',size:[10,20,40],position:[0,0,0],rotation:[0,0,0],scale:[1,1,1]}]
const spec=()=>parseSpec({protocol:'thinkiac.creative-spec',version:'2.1',document:{width:128,height:128,duration:4},canvas:{background:{type:'transparent'}},layers:[{id:'model',type:'model3d',model3d:{projectId:'source',revision:3,document,pose:{}},timing:{start:1,duration:3},keyframes:[{time:0,x:.5,y:.8,scale:.5,opacity:1,pose:{rz:0}},{time:2,x:.5,y:.3,scale:.5,opacity:1,pose:{rz:720,z:.2}}]}]})
test('3D protocol preserves revision, multi-turn degrees and rejects missing payload',()=>{const s=spec();assert.equal(parseSpec(s).layers[0].model3d.revision,3);assert.equal(s.layers[0].keyframes[1].pose.rz,720);assert.throws(()=>parseSpec({...s,layers:[{type:'model3d'}],pages:undefined}),/Modelo/)} )
test('3D seeking is stateless, local-time based and holds end pose',()=>{const l=spec().layers[0];assert.equal(modelPoseAt(l,2).rz,360);assert.equal(modelPoseAt(l,0).rz,0);assert.equal(modelPoseAt(l,9).rz,720);assert.equal(modelPoseAt(l,2).rz,360)})
test('3D renderer preserves alpha and renders identical pixels after reverse seek',async()=>{const l=spec().layers[0],a=renderModel3d(l,1,64);renderModel3d(l,2,64);assert.equal(renderModel3d(l,1,64),a);const {data}=await sharp(Buffer.from(a.split(',')[1],'base64')).raw().toBuffer({resolveWithObject:true});assert.ok(data.some((v,i)=>i%4===3&&v===0));assert.ok(data.some((v,i)=>i%4===3&&v===255))})
test('preview and exported still share the same rendered pose',async()=>{const s=spec(),svg=await renderCompositionSvg(s,2);assert.match(svg,/<image/);const expected=await sharp(Buffer.from(svg)).png().toBuffer();const actual=await renderFrame(s,2,128);const a=await sharp(expected).raw().toBuffer(),b=await sharp(actual).raw().toBuffer();assert.deepEqual(a,b)})
test('Fabric preview roundtrip retains model and keyframes',()=>{const layer=spec().layers[0];const options=layerToFabricOptions(layer,128,128);const actual=fabricObjectToLayer({...options,scaleX:1,scaleY:1,data:{...options.data,compositionPreview:true,compositionLayer:layer},left:64,top:64},128,128);assert.deepEqual(actual.model3d,layer.model3d);assert.deepEqual(actual.keyframes,layer.keyframes)})

test('continuous 3D motions survive normalization and compose with keyframes',()=>{
  const s=spec(),layer=s.layers[0]
  layer.model3d.motion={type:'spin',axis:'x',period:2,intensity:1}
  const normalized=parseSpec(s).layers[0]
  assert.equal(modelPoseAt(normalized,2).rx,180)
  assert.equal(modelPoseAt(normalized,2).rz,360)
  assert.equal(modelPoseAt(normalized,0).rx,0)
  assert.deepEqual(modelPoseAt(normalized,2),modelPoseAt(normalized,2))
})
test('3D continuous effects are periodic and deterministic on reverse seeks',()=>{
  for(const type of ['float','swing','orbit']){
    const layer=spec().layers[0];layer.keyframes=[]
    layer.model3d.motion={type,period:4,intensity:1}
    const before=modelPoseAt(layer,2)
    assert.notDeepEqual(before,modelPoseAt(layer,1))
    for(const [key,value] of Object.entries(before)) assert.ok(Math.abs(modelPoseAt(layer,6)[key]-value)<1e-10)
    modelPoseAt(layer,3)
    assert.deepEqual(modelPoseAt(layer,2),before)
  }
})

test('shared 3D scene CreativeSpec preserves verified publication references and separate clip/trajectory',()=>{
  const s=parseSpec({protocol:'thinkiac.creative-spec',version:'2.1',document:{name:'Apollo shared',width:320,height:320,duration:2.4,fps:30},layers:[{id:'scene',type:'model3d-scene',model3dScene:{protocol:'thinkiac.model3d-scene/v1',assets:[{id:'eagle',projectId:'eagle-project',sourceId:'eagle-source',revision:2,assetSha256:'a'.repeat(64),bytes:97,glbAssetId:'92640ab4-5b35-446c-8429-f13ac486f2d7',transform:{position:[5,0,0],rotation:[0,30,0],scale:1}},{id:'astronaut',projectId:'a7l-project',sourceId:'a7l-source',revision:1,assetSha256:'b'.repeat(64),bytes:838,glbAssetId:'44fc611d-5ced-4a6c-bd32-f57b56e3740e',jointMap:{head:'head-joint',torso:'torso-joint',rightArm:'arm-r'},transform:{position:[0,0,0],rotation:[0,0,0],scale:1}}],camera:{position:[7,4,9],target:[0,1,2],fov:42,up:[0,1,0]},trajectory:{assetId:'astronaut',relativeTo:'eagle',keyframes:[{time:0,position:[0,2,3],rotation:[0,180,0]},{time:1.2,position:[0,1,4],rotation:[0,180,0]}]},clip:{assetId:'astronaut',id:'descer_escada',start:0,duration:2.4}}}]})
  const layer=s.layers[0],again=parseSpec(JSON.parse(JSON.stringify(s))).layers[0]
  assert.equal(layer.type,'model3d-scene');assert.equal(again.model3dScene.assets[0].assetSha256,'a'.repeat(64));assert.deepEqual(again.model3dScene.assets[0].transform.rotation,[0,30,0]);assert.deepEqual(again.model3dScene.assets[1].jointMap,{head:'head-joint',torso:'torso-joint',rightArm:'arm-r'});assert.equal(again.model3dScene.clip.id,'descer_escada');assert.equal(again.model3dScene.trajectory.keyframes.length,2)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { boxGap, summarizeGlb } from '../lib/model3d-scene-analysis.js'

test('scene analysis measures minimum AABB gap in common world coordinates',()=>{
  const result=boxGap({min:[0,0,0],max:[1,1,1]},{min:[4,5,1],max:[5,6,2]})
  assert.deepEqual(result.axes,[3,4,0]);assert.equal(result.value,5);assert.match(result.precision,/não calcula distância entre triângulos/)
})

test('GLB inventory reports hierarchy, skins, morph targets, clips and channels found in binary metadata',()=>{
  const json={asset:{version:'2.0'},nodes:[{name:'ladder'},{name:'astronaut',mesh:0}],meshes:[{name:'A7L',primitives:[{targets:[{},{}]}]}],skins:[{name:'body',joints:[0,1],skeleton:1}],animations:[{name:'descer_escada',channels:[{target:{node:1,path:'translation'}},{target:{node:1,path:'weights'}}],samplers:[{},{}]}]}
  const body=Buffer.from(JSON.stringify(json)),pad=Buffer.alloc((4-body.length%4)%4,0x20),chunk=Buffer.concat([body,pad]),header=Buffer.alloc(20)
  header.writeUInt32LE(0x46546c67,0);header.writeUInt32LE(2,4);header.writeUInt32LE(20+chunk.length,8);header.writeUInt32LE(chunk.length,12);header.writeUInt32LE(0x4e4f534a,16)
  const result=summarizeGlb(Buffer.concat([header,chunk]))
  assert.deepEqual(result.nodes,['ladder','astronaut']);assert.equal(result.skins[0].joints,2);assert.equal(result.meshes[0].morphTargets,2);assert.deepEqual(result.clips[0].channels.map(channel=>channel.path),['translation','weights'])
})

import test from 'node:test'
import assert from 'node:assert/strict'
import * as fabric from 'fabric'
import { releaseActiveSelection, restoreActiveSelection } from '../lib/active-selection.js'

test('timeline pose updates preserve scene positions in a multiple selection', () => {
  const objects=[new fabric.Rect({left:100,top:80,width:20,height:30,originX:'center',originY:'center',data:{id:'a'}}),new fabric.Rect({left:220,top:160,width:40,height:30,originX:'center',originY:'center',data:{id:'b'}})]
  let active = new fabric.ActiveSelection(objects)
  const canvas={fire(){},getActiveObject:()=>active,getActiveObjects:()=>active.getObjects(),getObjects:()=>objects,discardActiveObject(){active.removeAll();active=null},setActiveObject(value){active=value}}
  const ids=releaseActiveSelection(canvas)
  assert.deepEqual(objects.map(o=>[o.left,o.top]),[[100,80],[220,160]])
  objects[0].set({left:120,top:90})
  restoreActiveSelection(canvas,fabric,ids)
  assert.equal(active.type,'activeselection')
  assert.deepEqual(objects.map(o=>{const p=o.getCenterPoint();return [p.x,p.y]}),[[120,90],[220,160]])
  releaseActiveSelection(canvas)
  assert.deepEqual(objects.map(o=>[o.left,o.top]),[[120,90],[220,160]])
})

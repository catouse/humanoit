import test from 'node:test'
import assert from 'node:assert/strict'
import {scanMasks} from '../../../src/conform/custom/regions.js'
import {importScanFace,writeScanFace} from '../../../src/state/scan-face.js'
import {applyDefinition,loadAthleticBody} from '../../../src/epic/definition.js'

test('the active surface drives muscle relief without a blend donor',async()=>{
  const body={definitionField:Float32Array.of(0,.002,-.001),triangles:Uint32Array.of(0,1,2)}
  assert.equal(await loadAthleticBody(body),null)
  const p=Float32Array.of(0,0,0,1,0,0,0,1,0)
  applyDefinition(body,p,{muscleDefinition:50})
  assert.deepEqual(p,Float32Array.of(0,0,0,1,0,.001,0,1,-.0005))
})

test('scan masks follow the surface regions and pass ordering',()=>{
  const b={vertexCount:4,regions:{hand:[0,0,1,0],foot:[0,0,0,.5]}}
  const names=['body_only','toes_fingers','toes_fingers_invert','full_refinement','hands_feet','body_only_no_finger_toes']
  const masks=new Float32Array(scanMasks(b,1,names).buffer)
  assert.deepEqual([...masks],[0,1,1,1,0,0,1,.25,1,1,0,.75,1,1,1,1,0,0,1,.5,0,1,0,.75])
  assert.throws(()=>scanMasks(b,1,['unknown']),/Invalid scan region/)
})

test('fitted neutral survives an attachment round trip and rejects damaged data',async()=>{
  const input={}
  for(const [part,n] of Object.entries({joints:870,head:24049,teeth:4246,eyeLeft:770,eyeRight:770}))
    input[part]=Float32Array.from({length:3*n},(_,i)=>Math.sin(n+i))
  const bytes=writeScanFace(input)
  let count=0
  const root={head:{registerNeutral(id,snapshot){
    count++
    assert.deepEqual(snapshot,input)
    return id
  }}}
  const result=await importScanFace(root,bytes)
  assert.match(result.id,/^dna:[a-f0-9]{64}$/)
  assert.equal(result.head.preset,result.id)
  await assert.rejects(importScanFace(root,bytes.slice(1)),/attachment/)
  await assert.rejects(importScanFace(root,bytes,{id:'wrong'}),/digest/)
  bytes.fill(255,-4)
  await assert.rejects(importScanFace(root,bytes),/coordinates/)
  assert.equal(count,1)
})

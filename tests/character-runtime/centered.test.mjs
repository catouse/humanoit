import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,writeFile,rm,realpath} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {readArray} from '../../src/character/arrays.js'
import {bindStudent,predictSurface,predict} from '../../src/character/student.js'
import {exportSurface} from '../../src/character/export-surface.js'
import {detailPredictor} from '../../src/character/detail.js'
import {triangulate} from '../../src/character/surface.js'
import {fitConnections,observeHelpers} from '../../scripts/character-runtime/student/center.mjs'
import {loadIsolated} from '../../scripts/character-runtime/isolated.mjs'

const blocks=[
  {group:'surface0',cols:1,rows:3,rank:1,float:true,offset:0,vertices:[0],channels:[0]},
  {group:'joints',cols:1,rows:3,rank:1,float:true,offset:16},
  {group:'globals',cols:1,rows:1,rank:1,float:true,offset:32}]
const weights=Buffer.from(Float32Array.of(1,2,3,4, 1,1,0,0, 1,1).buffer)
function make(overrides={}){
  const m={rawNames:['size'],vertexCount:1,globalCount:1,shapeCount:0,jointNames:['root'],
    originRaw:Float32Array.of(2),originMesh:Float32Array.of(1,2,3),originJoints:Float32Array.of(0,1,0),
    unfitMesh:Float64Array.of(2,3,4),unfitJoints:Float64Array.of(3,2,1),...overrides}
  bindStudent('body',m,weights,blocks,readArray)
  return m
}
test('one fitted origin drives the entire control space including the zero pose',()=>{
  const body=make(),out=new Float64Array(3)
  assert.deepEqual([...body.base],[98,197,296])
  assert.deepEqual([...body.jointBase],[1,102,1])
  assert.deepEqual([...body.basis],[2,3,4])
  assert.deepEqual([...body.jointBasis],[1,0,0])
  body.base.fill(NaN)
  assert.deepEqual([...predictSurface(body,[2],out)],[102,203,304])
  assert.deepEqual([...predictSurface(body,[3],out)],[104,206,308])
  assert.deepEqual([...predict(body.jointPredictor,[3],out)],[4,102,1])
  assert.deepEqual([...predictSurface(body,[0],out)],[98,197,296])
  const changed=make({originMesh:Float32Array.of(2,2,3)})
  assert.deepEqual([...predictSurface(changed,[3],out)],[204,206,308])
})
test('a second geometry source and invalid origin values are rejected',()=>{
  for(const data of [{starterMesh:[]},{base:[]},{basisIds:[]},{originMesh:Float32Array.of(1,2,NaN)},
    {unfitMesh:new Float64Array(2)}])assert.throws(()=>make(data),/origin/)
})
test('the exported surface preserves both diagonals and rejects mismatched triangles',()=>{
  const t=Uint32Array.of(0,1,2,0,2,3, 3,2,5,2,4,5)
  const mesh=exportSurface(t,6,4)
  assert.equal(mesh.headEnd,6)
  assert.deepEqual(triangulate(mesh.quads,mesh.diagonal),t)
  t[3]=2
  assert.throws(()=>exportSurface(t,6,4),/quad/)
})
test('skin and pose response discovery removes silent channels',()=>{
  const result=fitConnections({rows:3,rank:2,decoder:[2,0,1,3,0,5]},2,2,(x,w,y)=>{
    y[0]=x[0]*w[0]+x[1]*w[1]
    y[1]=x[0]*w[2]
  })
  assert.deepEqual([...result.output],[0,1])
  assert.deepEqual([...result.input],[0,0])
  assert.deepEqual([...result.decoder],[2,1,3,5])
})
test('landmark followers are distinguished from moving joints',()=>{
  const links=observeHelpers(3,3,(p,j)=>{
    for(let i=0;i<3;i++)j[3+i]=j[i]*.75+j[3+i]*.25
    j.set(p.subarray(3,6),6)
  })
  assert.deepEqual(links,{surface:[[1,2]],dependent:[[1,[[0,.75],[1,.25]]]]})
})
test('detail outputs use the selected coefficients and reject invalid choices',()=>{
  const d=detailPredictor(Float32Array.of(3,4),Int16Array.of(1,-1),Float32Array.of(.5,-1))
  assert.deepEqual([...d.evaluate(1)],[2,5])
  assert.deepEqual([...d.evaluate(0)],[3.5,3.5])
  assert.throws(()=>d.evaluate(2),/option/)
})
test('an incomplete or mixed model inventory cannot consult any other installation',async t=>{
  const home=await mkdtemp(join(await realpath(tmpdir()),'character-'))
  t.after(()=>rm(home,{recursive:true,force:true}))
  const root=join(home,'PrivateAssets/CharacterRuntime')
  await mkdir(root,{recursive:true})
  await assert.rejects(loadIsolated(home),/inventory/)
  for(const name of ['body.student','pose.student','skinning.student','detail.student','face.student',
    'model.json','calibration.bin','sha256.json'])await writeFile(join(root,name),'{}')
  await assert.rejects(loadIsolated(home),/digest/)
  await writeFile(join(root,'body.hcs'),'{}')
  await assert.rejects(loadIsolated(home),/inventory/)
})

import test from 'node:test'
import assert from 'node:assert/strict'
import {unwrap} from '../../scripts/character-runtime/layout/unwrap.mjs'
import {combine} from '../../scripts/character-runtime/layout/combine.mjs'
import {auditLayout} from '../../scripts/character-runtime/layout/audit.mjs'
import {pack} from '../../scripts/character-runtime/layout/pack.mjs'
import {applyLayout} from '../../src/character/surface.js'
import {createPatch} from '../../src/dynamics/refine.js'
import {refineExportSurface} from '../../src/clothing/export.js'
import {contactSurface} from '../../src/studio/contact-surface.js'
import {BufferGeometry,BufferAttribute} from 'three'

const pos=Float32Array.of(0,0,0, 1,0,0, 0,1,0, 0,0,1)
const faces=Uint32Array.of(0,1,2, 0,3,1, 0,2,3, 1,3,2)
const uv=Float32Array.of(0,0, 2,0, 1,1, 0,1)
const welded=Uint32Array.of(0,1,2,3)

test('a new unwrap is independent of triangle order and cyclic starting corners',()=>{
  const a=unwrap(pos,faces),b=unwrap(pos,Uint32Array.of(3,2,1, 2,3,0, 3,1,0, 2,0,1))
  assert.deepEqual(a.uv,b.uv)
  assert.equal(a.stats.charts,4)
  assert.ok(a.stats.coverage>0&&a.stats.coverage<1)
  const ids=new Map()
  for(const [k,id] of a.indices.entries())ids.set(id,faces[k])
  assert.deepEqual(Array.from(b.indices,i=>ids.get(i)),[3,2,1,2,3,0,3,1,0,2,0,1])
  assert.throws(()=>unwrap(pos,Uint32Array.of(0,0,1)),/Invalid neutral/)
})

test('UV audit allows touching edges and rejects overlaps, flips and out-of-bounds values',()=>{
  const square=[0,0,1,0,1,1,0,1]
  assert.equal(auditLayout(square,[0,1,2,2,3,0]).coverage,1)
  assert.throws(()=>auditLayout(square,[0,1,2,1,2,3]),/overlap/)
  assert.throws(()=>auditLayout(square,[0,2,1]),/clockwise/)
  assert.throws(()=>auditLayout([0,0,2,0,1,1],[0,1,2]),/outside/)
  assert.throws(()=>pack([{w:1,h:2}],4,3),/gutter/)
})

function fixture(){
  const layout=unwrap(pos,faces)
  const {indices,source,uv:native}=combine(welded.length,faces,layout)
  const bytes=Buffer.concat([indices,source,native].map(a=>Buffer.from(a.buffer)))
  const data={baseIndex:welded,indices:faces,uv,triangles:faces,anchor:pos}
  return {data,bytes}
}

test('joined layout retains all source corners and rejects corrupt correspondence',()=>{
  const {data,bytes}=fixture()
  assert.throws(()=>applyLayout(data,bytes.subarray(1)))
  const bad=Buffer.from(bytes)
  bad.writeUInt32LE(999,0)
  assert.throws(()=>applyLayout(data,bad),/correspondence/)
  applyLayout(data,bytes)
  assert.equal(data.baseIndex.length,12)
  for(const [k,id] of data.indices.entries()){
    assert.equal(data.baseIndex[id],faces[k])
    assert.equal(data.tileUV[2*id],uv[2*faces[k]]*.5)
    assert.equal(data.tileUV[2*id+1],uv[2*faces[k]+1])
  }
})

test('pressure refinement preserves both channels on the live and exported mesh',()=>{
  const {data,bytes}=fixture()
  applyLayout(data,bytes)
  const patch=createPatch(data,2)(Uint8Array.of(1,1,1,0))
  patch.positions.set(pos)
  const g=new BufferGeometry()
  g.setIndex(new BufferAttribute(data.indices,1))
  for(const key of ['position','normal'])g.setAttribute(key,new BufferAttribute(new Float32Array(3*data.baseIndex.length),3))
  g.setAttribute('uv',new BufferAttribute(data.uv,2))
  g.setAttribute('tileUV',new BufferAttribute(data.tileUV,2))
  g.userData.toWelded=data.baseIndex
  g.computeBoundingBox();g.computeBoundingSphere()
  const contact=contactSurface()
  const live=contact.update(g,patch)
  const out=g.clone()
  out.setAttribute('uv1',g.attributes.uv)
  out.setAttribute('uv',g.attributes.tileUV)
  refineExportSurface(out,patch)
  for(const [visible,stored] of [['tileUV','uv'],['uv','uv1']]){
    const a=out.attributes[stored]
    assert.equal(a.count,patch.uvLayout().weld.length)
    assert.deepEqual(live.attributes[visible].array.slice(0,a.count*2),a.array)
  }
  contact.dispose()
  g.dispose();out.dispose()
})

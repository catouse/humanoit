import test from 'node:test'
import assert from 'node:assert/strict'
import {Float32BufferAttribute,Group,Mesh,PlaneGeometry,SkinnedMesh,Uint16BufferAttribute} from 'three'
import {optimizeGameScene,simplifyGeometry} from '../../src/rig/optimize.js'

function skinnedGrid(segments=12){
  const geometry=new PlaneGeometry(1,1,segments,segments)
  const count=geometry.attributes.position.count
  const skinIndex=new Uint16Array(count*4)
  const skinWeight=new Float32Array(count*4)
  const morph=new Float32Array(count*3)
  for(let i=0;i<count;i++){
    const u=geometry.attributes.uv.getX(i)
    skinIndex[i*4]=0
    skinIndex[i*4+1]=1
    skinWeight[i*4]=1-u
    skinWeight[i*4+1]=u
    morph[i*3+2]=0.05
  }
  geometry.setAttribute('skinIndex',new Uint16BufferAttribute(skinIndex,4))
  geometry.setAttribute('skinWeight',new Float32BufferAttribute(skinWeight,4))
  geometry.morphAttributes.position=[new Float32BufferAttribute(morph,3)]
  geometry.morphTargetsRelative=true
  return geometry
}

test('simplifyGeometry reduces triangles and compacts skinning and morph attributes',async()=>{
  const geometry=skinnedGrid(12)
  const result=await simplifyGeometry(geometry,{ratio:0.4,error:0.05})
  assert.equal(result.simplified,true)
  assert.equal(result.trianglesBefore,288)
  assert.ok(result.trianglesAfter<result.trianglesBefore)
  assert.ok(result.verticesAfter<result.verticesBefore)
  const count=geometry.attributes.position.count
  assert.equal(count,result.verticesAfter)
  assert.equal(geometry.attributes.uv.count,count)
  assert.equal(geometry.attributes.normal.count,count)
  assert.equal(geometry.attributes.skinIndex.count,count)
  assert.equal(geometry.attributes.skinWeight.count,count)
  assert.equal(geometry.morphAttributes.position[0].count,count)
  assert.ok(geometry.attributes.skinIndex.array instanceof Uint16Array)
  for(let i=0;i<count;i++){
    const sum=geometry.attributes.skinWeight.getX(i)+geometry.attributes.skinWeight.getY(i)+
      geometry.attributes.skinWeight.getZ(i)+geometry.attributes.skinWeight.getW(i)
    assert.ok(Math.abs(sum-1)<1e-5,'skin weights stayed normalized')
    assert.ok(Math.abs(geometry.morphAttributes.position[0].getZ(i)-0.05)<1e-6,'morph delta preserved')
  }
  for(let i=0;i<geometry.index.count;i++)assert.ok(geometry.index.getX(i)<count)
})

test('simplifyGeometry skips multi-material grouped meshes and rejects invalid options',async()=>{
  const grouped=skinnedGrid(8)
  grouped.addGroup(0,grouped.index.count/2,0)
  grouped.addGroup(grouped.index.count/2,grouped.index.count/2,1)
  const skipped=await simplifyGeometry(grouped,{ratio:0.5})
  assert.equal(skipped.simplified,false)
  assert.equal(skipped.trianglesAfter,skipped.trianglesBefore)
  await assert.rejects(simplifyGeometry(skinnedGrid(4),{ratio:0}),/ratio/)
  await assert.rejects(simplifyGeometry(skinnedGrid(4),{ratio:1.5}),/ratio/)
  await assert.rejects(simplifyGeometry(skinnedGrid(4),{error:-1}),/error/)
})

test('optimizeGameScene deduplicates shared geometries and records LOD metadata',async()=>{
  const shared=skinnedGrid(10)
  const out=new Group()
  out.userData.ultrahuman={preset:'game'}
  out.add(new SkinnedMesh(shared),new Mesh(shared))
  const stats=await optimizeGameScene(out,{ratio:0.5,error:0.05})
  assert.equal(stats.meshes,1)
  assert.equal(stats.trianglesBefore,200)
  assert.ok(stats.trianglesAfter<200)
  assert.equal(out.userData.ultrahuman.lod.trianglesAfter,stats.trianglesAfter)
})

test('game LOD keeps localized expression deltas on their original vertices',async()=>{
  const geometry=skinnedGrid(12)
  const blink=geometry.morphAttributes.position[0]
  blink.name='eyeBlinkLeft'
  blink.array.fill(0)
  const position=geometry.attributes.position
  const active=[41,42,54]
  const original=active.map((i,k)=>{
    blink.setZ(i,(k+1)*.01)
    return [position.getX(i),position.getY(i),blink.getZ(i)]
  })
  const result=await simplifyGeometry(geometry)
  assert.ok(result.simplified)
  const target=geometry.morphAttributes.position[0],p=geometry.attributes.position
  const kept=[]
  for(let i=0;i<target.count;i++)if(target.getZ(i))kept.push([p.getX(i),p.getY(i),target.getZ(i)])
  assert.deepEqual(new Set(kept),new Set(original))
  assert.equal(target.name,blink.name)
})

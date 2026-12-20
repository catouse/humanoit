import test from 'node:test'
import assert from 'node:assert/strict'
import {lidSurface} from '../../src/portrait/lid-surface.js'
import {characterRegions} from '../../src/character/regions.js'

test('joint ownership ignores inherited movement and mask weights sum to one',()=>{
  const {table,weights,ids}=characterRegions({
    rawNames:['local_pelvis_01','local_lowerarm_l_01','local_joint_pelvis_01','local_joint_lowerarm_l_01'],
    shapeCount:2,vertexCount:3,base:[0,0,0,1,1,1,2,2,2],
    basisOffsets:[0,1,3,4],basisIds:[0,0,1,1],basis:[1,0,0,3,0,0,0,4,0,0,0,1],
    parents:[-1,0,1],jointNames:['root','lowerarm_l','child'],
    jointBasis:[10,0,0,0,0,0,10,1,0,0,0,0,10,1,0,0,0,0]
  })
  assert.deepEqual(table.pelvis.joints,[0])
  assert.deepEqual(table.forearm_l.joints,[1])
  const sums=[0,0,0]
  ids.forEach((id,i)=>sums[id]+=weights[i])
  assert.ok(sums.every(x=>Math.abs(x-1)<1e-6))
  assert.ok(Math.abs(weights[1]-3/7)<1e-6)
})
test('eye surfaces follow both lids through closure without invalid corners',()=>{
  const curves=[]
  for(const side of ['left','right'])for(const lid of ['upper','lower']){
    const mid=lid==='upper'?1:2
    curves.push({name:'crv_outer_eyelid_edge_'+side+'_'+lid,indices:[0,mid,3]},
      {name:'crv_eyelid_'+lid+'_'+side[0],indices:[4,4+mid,7]})
  }
  const fit=lidSurface(curves)
  const eye=[0,0,0]
  for(const gap of [1,.2,0]){
    const anchor=[-2,0,1,0,gap,2,0,-gap,2,2,0,1,-2,0,.9,0,gap,1.9,0,-gap,1.9,2,0,.9]
    const result=fit.fit(anchor,eye,eye)
    for(const key of ['shell','tear']){
      assert.ok(result[key].every(Number.isFinite))
      assert.ok(fit[key].triangles.every(i=>i*3+2<result[key].length))
    }
    assert.equal(result.shell[4],Math.fround(gap))
    assert.equal(result.shell[3*(3*11-2)+1],Math.fround(0-gap))
  }
  assert.throws(()=>lidSurface(curves.slice(1)),/Incomplete/)
})

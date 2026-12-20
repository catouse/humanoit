import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3,Quaternion} from 'three'
import {createPalmContact} from '../../src/dynamics/palm.js'
import {profile} from '../../src/dynamics/engine.js'

// An open palm and a strip of opposing skin. The centre sample lies on
// the diagonal between two faces. No character package required.
function fixture(side='l',scale=1){
  const sign=side==='l'?1:-1,other=side==='l'?'r':'l'
  const ids={side:Array(5).fill(side).concat(other,other,other,other,side)}
  const names=['hand','index_01','pinky_01'].map((name,i)=>{
    const key=name+'_'+side
    ids[key]=i
    return key
  })
  const mm=scale*.001
  const points=rows=>Float32Array.from(rows.flat(),n=>n*mm)
  const joints=points([[0,0,0],[30*sign,80,0],[-30*sign,80,0]])
  const positions=points([[-20,20,-16],[-20,60,-16],[20,60,-16],[20,20,-16],
    [0,40,-18],[0,40,-13],[0,40,-20],[25,40,-13],[0,40,14],[0,40,-13]])
  const body={jointNames:names,triangles:[0,1,2,0,2,3]}
  const skin={offsets:[0,1,2,3,4],jointIds:[0,0,0,0,0]}
  const regions={arms:[5,6,7,8,9],hands:[0,1,2,3,4]}
  const apply=createPalmContact(body,{restPositions:positions,restJoints:joints,skin},ids,regions)
  const frame={positions:positions.slice(),joints:joints.slice()}
  return {apply,frame,pressure:new Float32Array(10),mm}
}

test('palm is opt-in and ignores a gap, back of hand, outside edge and same arm',()=>{
  assert.equal(profile({}).palm,false)
  assert.equal(profile({palm:true}).palm,true)
  for(const side of ['l','r'])for(const scale of [.8,1.2]){
    const {apply,frame,pressure,mm}=fixture(side,scale)
    const original=frame.positions.slice()
    apply(frame,0,pressure)
    assert.deepEqual(frame.positions,original)
    apply(frame,1,pressure)
    assert.ok(Math.abs(frame.positions[17]+16*mm)<1e-7)
    assert.ok(Math.abs(pressure[5]-.75*scale)<1e-5)
    original[17]=frame.positions[17]
    assert.deepEqual(frame.positions,original)
    assert.equal(pressure.filter(Boolean).length,1)
  }
})

test('posed triangles move with the hand; release leaves no history',()=>{
  const {frame,apply,pressure}=fixture()
  const q=new Quaternion().setFromAxisAngle(new Vector3(1,2,3).normalize(),1.3)
  for(const a of [frame.positions,frame.joints])for(let k=0;k<a.length;k+=3){
    new Vector3().fromArray(a,k).applyQuaternion(q).addScalar(.4).toArray(a,k)
  }
  const start=frame.positions.slice(),axis=new Vector3(0,0,1).applyQuaternion(q)
  for(const dz of [0,-.002,-.010]){
    frame.positions.set(start);pressure.fill(0)
    for(const i of [0,1,2,3]){
      new Vector3().fromArray(start,i*3).addScaledVector(axis,dz).toArray(frame.positions,i*3)
    }
    apply(frame,1,pressure)
    assert.ok(Math.abs(pressure[5]-(dz===-.010?0:Math.min(1,(.003-dz)/.004)))<1e-4)
  }
  frame.positions.set(start)
  new Vector3().fromArray(start,15).addScaledVector(axis,-.009).toArray(frame.positions,15)
  pressure.fill(0)
  apply(frame,1,pressure)
  assert.equal(pressure[5],0)
})

test('overlapping finger pressure counts toward the response, not twice',()=>{
  const {frame,apply,pressure}=fixture()
  pressure[5]=.5
  const z=frame.positions[17]
  apply(frame,1,pressure)
  assert.ok(Math.abs(z-frame.positions[17]-.001)<1e-7)
})

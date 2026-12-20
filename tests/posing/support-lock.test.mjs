import {test} from 'node:test'
import assert from 'node:assert/strict'
import {bindSupport,solveSupports,supportError} from '../../src/posing/support-lock.js'

const body={jointNames:['root','upperarm_l','lowerarm_l','hand_l','index_01_l','hand_r','indextoe_01_l']}
function sample(s){
  const joints=new Float64Array([0,0,0,0,1,0,.2,.9,0,.4,1,0,0,0,0,0,0,0])
  const rotations=Float64Array.from({length:24},(_,i)=>+(i%4===3))
  const positions=[.4,.98,0,.45,.96,0,.5,.12,0,.43,.002,0]
  return {skin:{offsets:[0,1,2,3,4],jointIds:[3,4,5,6]},joints,restJoints:joints,
    rotations,poseEuler:new Float64Array(18),positions,restPositions:positions}
}
test('support binds the chosen side and uses the current skin, not the wrist centre',()=>{
  const m=sample(),lock=bindSupport(body,m,'hand_l','-y')
  assert.equal(lock.level,.96)
  assert.equal(supportError(m,lock),0)
  m.positions[4]+=.08
  assert.ok(Math.abs(supportError(m,lock)-.02)<1e-8)
  assert.equal(bindSupport(body,m,'hand_l','+x',0).level,0)
  assert.equal(bindSupport(body,m,'hand_r','-y').level,.12)
})
test('no improvement keeps the original pose; a reached support does not iterate',()=>{
  const state={engine:'epic',angles:{},translations:{}}
  let calls=0
  const run=level=>solveSupports(body,state,[bindSupport(body,sample(),'hand_l','-y',level)],s=>{calls++;return sample(s)})
  assert.equal(run(.96).residual,0)
  assert.equal(calls,1)
  assert.equal(run(.91).state,state)
  assert.equal(calls,3)
  assert.deepEqual(state.angles,{})
})
